import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  checkPublicApp,
  publicCloudError,
  publicCloudNotice,
  publicModel,
  sendPublicQuery,
} from "../../lib/public-cloud";
import { admissionsQuery, publicPrompt } from "../../lib/public-query";
import { GroundedAnswer } from "./grounding";
import "./style.css";

function PublicLookup() {
  const [status, setStatus] = useState(
    publicCloudNotice ?? "Review the public question before sending.",
  );
  const [busy, setBusy] = useState(false);
  const [result, setResult] =
    useState<Awaited<ReturnType<typeof sendPublicQuery>>>();
  const [search, setSearch] = useState(false);
  const prompt = publicPrompt(admissionsQuery);

  async function run(send: boolean) {
    if (busy || publicCloudNotice || !prompt) return;
    setBusy(true);
    setResult(undefined);
    setStatus(
      send
        ? "Checking App Check and waiting for the cloud response…"
        : "Checking App Check…",
    );
    try {
      if (send) {
        setResult(await sendPublicQuery(admissionsQuery, search));
        setStatus("Cloud response received · IN_CLOUD");
      } else {
        await checkPublicApp();
        setStatus("App Check token obtained. No public question sent.");
      }
    } catch (error) {
      setStatus(publicCloudError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>Public lookup</h1>
      <p>Provider: Firebase AI Logic · Gemini Developer API</p>
      <p>
        Model: <code>{publicModel}</code>
      </p>
      <h2>Exact text to send</h2>
      <blockquote>{prompt}</blockquote>
      <p>
        This diagnostic sends only this fixed question. Close this tab to cancel
        before sending.
      </p>
      <fieldset disabled={busy || !!publicCloudNotice || !prompt}>
        <legend>Public cloud diagnostic</legend>
        <label>
          <input
            type="checkbox"
            checked={search}
            onChange={(event) => {
              setSearch(event.target.checked);
              setResult(undefined);
            }}
          />{" "}
          Enable Google Search Grounding (verify project billing and quota
          first)
        </label>
        <div className="actions">
          <button onClick={() => void run(false)}>Check App Check</button>
          <button onClick={() => void run(true)}>Send public question</button>
        </div>
      </fieldset>
      <p role="status">{status}</p>
      {result && (
        <section aria-labelledby="answer">
          <h2 id="answer">Result</h2>
          <p>
            Received:{" "}
            <time dateTime={result.retrievedAt}>{result.retrievedAt}</time>
          </p>
          {search || result.grounding ? (
            <GroundedAnswer text={result.text} grounding={result.grounding} />
          ) : (
            <>
              <p>
                Cloud response only. Google Search was not requested; the answer
                is unverified.
              </p>
              <p className="answer">{result.text}</p>
            </>
          )}
        </section>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<PublicLookup />);
