export const MEASUREMENT_SANDBOX = "allow-same-origin";
export const SUGGESTIONS_SANDBOX =
  "allow-popups allow-popups-to-escape-sandbox";
const tags = new Set(["style", "div", "span", "a", "svg", "path"]);
const svgNamespace = "http://www.w3.org/2000/svg";
const circleGeometry = new Set(["cx", "cy", "r"]);
const svgNumber = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const groundingRedirect =
  /^https:\/\/vertexaisearch\.cloud\.google\.com\/grounding-api-redirect\/[A-Za-z0-9_-]+={0,2}$/;
const attributes = new Set([
  "class",
  "id",
  "style",
  "role",
  "aria-label",
  "aria-hidden",
  "tabindex",
  "href",
  "target",
  "rel",
  "xmlns",
  "viewbox",
  "width",
  "height",
  "d",
  "fill",
  "fill-rule",
  "clip-rule",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "focusable",
]);

/** Preserve provider markup verbatim, or refuse it. Never sanitize into a different UI. */
export function suggestionDocument(html: unknown): string | undefined {
  if (typeof html !== "string" || !html.trim() || html.length > 100_000) return;
  const template = document.createElement("template");
  template.innerHTML = html;
  // Layout must remain stable after the one-time same-width measurement.
  const css =
    [...template.content.querySelectorAll("style")]
      .map((node) => node.textContent ?? "")
      .join("\n") +
    [...template.content.querySelectorAll("[style]")]
      .map((node) => node.getAttribute("style"))
      .join("\n");
  if (/animation|transition|keyframes|@import|url\s*\(|\\|\/\*/i.test(css))
    return;
  if (
    [...template.content.querySelectorAll("*")].some((element) => {
      const circle =
        element.namespaceURI === svgNamespace && element.localName === "circle";
      if (!circle && !tags.has(element.localName)) return true;
      return [...element.attributes].some(({ name, value }) => {
        if (circle && circleGeometry.has(name)) {
          const number = Number(value);
          return (
            !svgNumber.test(value) ||
            !Number.isFinite(number) ||
            (name === "r" && number < 0)
          );
        }
        return (
          !attributes.has(name.toLowerCase()) ||
          (["href", "target", "rel"].includes(name) && element.localName !== "a")
        );
      });
    })
  )
    return;
  const links = [...template.content.querySelectorAll("a")];
  if (
    !links.length ||
    links.some((link) => {
      const url = URL.parse(link.getAttribute("href") ?? "");
      if (!url) return true;
      const directSearch =
        ["www.google.com", "google.com"].includes(url.hostname) &&
        url.pathname === "/search" &&
        !!url.searchParams.get("q")?.trim();
      return (
        url.protocol !== "https:" ||
        !!url.username ||
        !!url.password ||
        url.port !== "" ||
        (!directSearch && !groundingRedirect.test(url.href)) ||
        link.rel
          .split(/\s+/)
          .some((token) => token.toLowerCase() === "opener") ||
        (link.target !== "" && link.target !== "_blank") ||
        !link.textContent?.trim()
      );
    })
  )
    return;
  // Chrome applies extension typography to the measuring frame only. Match the
  // display frame's default while letting authored styles take precedence.
  const typography = "<style>html{font:16px serif}body{font:inherit}</style>";
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; object-src 'none'; frame-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><base target="_blank">${typography}${html}`;
}

/** Runs only against the inert, script-disabled measurement document. */
export function measureSuggestions(
  frame: HTMLIFrameElement,
  width: number,
): number | undefined {
  const doc = frame.contentDocument;
  const view = frame.contentWindow;
  if (!doc?.body || !view || width < 120) return;
  if (
    [...doc.querySelectorAll("*")].some((element) => {
      const style = view.getComputedStyle(element);
      return (
        style.animationName.split(",").some((name) => name.trim() !== "none") ||
        style.transitionDuration
          .split(",")
          .some((duration) => Number.parseFloat(duration) !== 0)
      );
    })
  )
    return;
  const height = Math.ceil(
    Math.max(
      doc.body.scrollHeight + doc.body.offsetTop,
      doc.documentElement.scrollHeight,
    ),
  );
  if (
    height < 20 ||
    height > 4096 ||
    doc.documentElement.scrollWidth > width + 1 ||
    doc.body.scrollWidth > width + 1
  )
    return;
  const links = [...doc.querySelectorAll("a")];
  if (
    !links.length ||
    links.some((link) => {
      const rect = link.getBoundingClientRect();
      if (
        rect.width <= 0 ||
        rect.height <= 0 ||
        rect.left < 0 ||
        rect.top < 0 ||
        rect.right > width + 1 ||
        rect.bottom > height
      )
        return true;
      for (let node: Element | null = link; node; node = node.parentElement) {
        const style = view.getComputedStyle(node);
        if (
          style.visibility !== "visible" ||
          Number(style.opacity) < 0.1 ||
          style.display === "none"
        )
          return true;
        if (
          node !== link &&
          [style.overflowX, style.overflowY].some((value) =>
            ["hidden", "clip"].includes(value),
          )
        ) {
          const bounds = node.getBoundingClientRect();
          if (
            rect.left < bounds.left ||
            rect.right > bounds.right + 1 ||
            rect.top < bounds.top ||
            rect.bottom > bounds.bottom + 1
          )
            return true;
        }
      }
      return false;
    })
  )
    return;
  return height;
}
