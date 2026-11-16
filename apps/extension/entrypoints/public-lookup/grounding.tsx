import type { GroundingMetadata } from "firebase/ai";

function httpsUrl(value?: string) {
  const url = value ? URL.parse(value) : null;
  return url?.protocol === "https:" && !url.username && !url.password
    ? url
    : null;
}

function suggestionDocument(html?: string) {
  if (!html) return;
  const template = document.createElement("template");
  template.innerHTML = html;
  const links = [...template.content.querySelectorAll("a")];
  if (
    !links.length ||
    links.some((link) => {
      const url = httpsUrl(link.getAttribute("href") ?? undefined);
      return (
        !url ||
        !["www.google.com", "google.com"].includes(url.hostname) ||
        (link.target !== "" && link.target !== "_blank")
      );
    })
  )
    return;
  const tags = new Set(["style", "div", "span", "a", "svg", "path"]);
  if (
    [...template.content.querySelectorAll("*")].some(
      (element) =>
        !tags.has(element.localName) ||
        [...element.attributes].some(
          ({ name }) =>
            /^on/i.test(name) ||
            ["ping", "download", "xlink:href"].includes(name),
        ),
    )
  )
    return;
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><base target="_blank">${html}`;
}

export function GroundedAnswer({
  text,
  grounding,
}: {
  text: string;
  grounding?: GroundingMetadata;
}) {
  const sources =
    grounding?.groundingChunks?.flatMap((chunk, index) => {
      const url = httpsUrl(chunk.web?.uri);
      return url
        ? [
            {
              index,
              href: chunk.web!.uri,
              title: chunk.web!.title || url.hostname,
            },
          ]
        : [];
    }) ?? [];
  if (!sources.length)
    return <p>No verifiable sources returned. Grounding is unverified.</p>;
  const suggestions = suggestionDocument(
    grounding?.searchEntryPoint?.renderedContent,
  );
  if (grounding?.searchEntryPoint && !suggestions)
    return (
      <p>
        Grounded answer withheld: Google Search Suggestions cannot be displayed
        safely.
      </p>
    );
  return (
    <>
      <p className="answer">{text}</p>
      {suggestions && (
        <iframe
          title="Google Search Suggestions"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          srcDoc={suggestions}
        />
      )}
      <h3>Sources</h3>
      <ul>
        {sources.map(({ index, href, title }) => (
          <li key={index}>
            <a href={href} target="_blank" rel="noreferrer">
              {title}
            </a>
            {grounding?.groundingSupports
              ?.filter(
                (support) =>
                  support.groundingChunkIndices?.includes(index) &&
                  support.segment?.text,
              )
              .map((support, i) => (
                <blockquote key={i}>{support.segment?.text}</blockquote>
              ))}
          </li>
        ))}
      </ul>
    </>
  );
}
