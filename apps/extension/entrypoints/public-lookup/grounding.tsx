import { Fragment, useEffect, useRef, useState } from "react";
import {
  normalizePublicResult,
  type PublicResult,
} from "../../lib/public-result";
import {
  suggestionDocument,
  measureSuggestions,
  MEASUREMENT_SANDBOX,
  SUGGESTIONS_SANDBOX,
} from "../../lib/public-suggestions";

type Grounded = Extract<PublicResult, { kind: "grounded" }>;
const withheld =
  "Grounded answer withheld: Google Search Suggestions cannot be displayed safely and completely.";

function Answer({ result }: { result: Grounded }) {
  const ends = [...new Set(result.citations.map((citation) => citation.end))];
  let previous = 0;
  return (
    <>
      <p className="answer">
        {ends.map((end) => {
          const text = result.text.slice(previous, end);
          previous = end;
          const indices = [
            ...new Set(
              result.citations
                .filter((citation) => citation.end === end)
                .flatMap((citation) => citation.sourceIndices),
            ),
          ];
          return (
            <Fragment key={end}>
              {text}
              <sup>
                {indices.map((index) => {
                  const source = result.sources.find(
                    (item) => item.index === index,
                  )!;
                  return (
                    <a
                      key={index}
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Source ${index + 1}: ${source.title}`}
                    >
                      [{index + 1}]
                    </a>
                  );
                })}
              </sup>
            </Fragment>
          );
        })}
        {result.text.slice(previous)}
      </p>
      <h3>Sources</h3>
      <ul>
        {result.sources.map((source) => (
          <li key={source.index}>
            <a href={source.url} target="_blank" rel="noopener noreferrer">
              [{source.index + 1}] {source.title}
            </a>
          </li>
        ))}
      </ul>
      <p>
        Source-backed public information, not an eligibility decision. Verify
        requirements on the official website. This result is not saved to your
        memory or task rules.
      </p>
    </>
  );
}

function WithSuggestions({ result }: { result: Grounded }) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(window.innerHeight);
  const active = useRef({ key: "", expired: false });
  const [measurement, setMeasurement] = useState<{
    key: string;
    height?: number;
    stage: "measured" | "ready" | "failed";
  }>();
  const doc = suggestionDocument(result.suggestionsHtml);
  const key = `${width}:${viewportHeight}:${doc ?? "invalid"}`;
  const state = measurement?.key === key ? measurement : undefined;
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const observer = new ResizeObserver(() =>
      setWidth(Math.floor(node.getBoundingClientRect().width)),
    );
    observer.observe(node);
    const resize = () => setViewportHeight(window.innerHeight);
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);
  useEffect(() => {
    if (active.current.key !== key) active.current = { key, expired: false };
    if (!doc || !width || state?.stage === "ready" || state?.stage === "failed")
      return;
    const timer = setTimeout(() => {
      active.current.expired = true;
      setMeasurement({ key, stage: "failed" });
    }, 4000);
    return () => clearTimeout(timer);
  }, [doc, width, key, state?.stage]);

  async function measure(frame: HTMLIFrameElement) {
    const valid = () =>
      frame.isConnected &&
      active.current.key === key &&
      !active.current.expired;
    try {
      const measurementDocument = frame.contentDocument;
      if (!measurementDocument) return;
      // Chrome applies extension-specific body fonts to the same-origin
      // measurement frame. The opaque display frame inherits the root font.
      // Match that inheritance only in the hidden frame; provider CSS wins.
      const defaults = measurementDocument.createElement("style");
      defaults.textContent =
        "body { font-family: inherit; font-size: inherit; }";
      measurementDocument.head.prepend(defaults);
      await measurementDocument.fonts.ready;
      for (let attempt = 0; attempt < 4; attempt++) {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
        if (!valid()) return;
        const height = measureSuggestions(frame, width);
        if (!height || height > Math.min(4096, viewportHeight - 64)) break;
        if (Math.abs(frame.getBoundingClientRect().height - height) < 1) {
          setMeasurement({ key, stage: "measured", height });
          return;
        }
        frame.style.height = `${height}px`;
      }
      if (valid()) {
        active.current.expired = true;
        setMeasurement({ key, stage: "failed" });
      }
    } catch {
      if (valid()) {
        active.current.expired = true;
        setMeasurement({ key, stage: "failed" });
      }
    }
  }
  const failed = !doc || state?.stage === "failed";
  return (
    <div ref={container} className="grounded-container">
      {failed ? (
        <p>{withheld}</p>
      ) : (
        <>
          {state?.stage !== "ready" && (
            <p>
              Checking that Google Search Suggestions can be displayed
              completely…
            </p>
          )}
          {width > 0 && !state && (
            <iframe
              key={`measure:${key}`}
              title="Measuring Google Search Suggestions"
              className="suggestions-measure"
              aria-hidden="true"
              inert
              tabIndex={-1}
              sandbox={MEASUREMENT_SANDBOX}
              srcDoc={doc}
              style={{ width, height: 1 }}
              onLoad={(event) => void measure(event.currentTarget)}
            />
          )}
          {state?.height && (
            <iframe
              key={`visible:${key}`}
              title="Google Search Suggestions"
              className="suggestions-visible"
              sandbox={SUGGESTIONS_SANDBOX}
              srcDoc={doc}
              style={{
                width,
                height: state.height,
                visibility: state.stage === "ready" ? "visible" : "hidden",
              }}
              onLoad={(event) => {
                if (
                  event.currentTarget.isConnected &&
                  active.current.key === key &&
                  !active.current.expired
                )
                  setMeasurement({ key, height: state.height, stage: "ready" });
              }}
              onErrorCapture={(event) => {
                if (
                  event.currentTarget.isConnected &&
                  active.current.key === key
                ) {
                  active.current.expired = true;
                  setMeasurement({ key, stage: "failed" });
                }
              }}
            />
          )}
          {state?.stage === "ready" && <Answer result={result} />}
        </>
      )}
    </div>
  );
}

export function GroundedAnswer({
  text,
  grounding,
  parts,
  searchRequested = false,
}: {
  text: unknown;
  grounding?: unknown;
  parts?: unknown;
  searchRequested?: boolean;
}) {
  const result = normalizePublicResult(text, grounding, parts);
  if (result.kind === "withheld") return <p>{result.reason}</p>;
  if (result.kind === "empty")
    return (
      <p>
        No usable answer with verifiable citations was returned. Nothing has
        been saved.
      </p>
    );
  if (result.kind === "unverified")
    return searchRequested ? (
      <p>
        No verifiable sources returned. Grounding is unverified; the answer is
        withheld.
      </p>
    ) : (
      <>
        <p>
          Cloud response only. Google Search was not requested; the answer is
          unverified.
        </p>
        <p className="answer">{result.text}</p>
      </>
    );
  return result.suggestionsHtml ? (
    <WithSuggestions result={result} />
  ) : (
    <p>{withheld}</p>
  );
}
