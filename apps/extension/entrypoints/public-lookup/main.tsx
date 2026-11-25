import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  checkPublicApp,
  debugBuild,
  publicBackendLabel,
  publicCloudError,
  publicCloudNotice,
  publicModel,
  sendPublicQuery,
} from "../../lib/public-cloud";
import { preparePublicQuery, publicCatalog } from "../../lib/public-query";
import { GroundedAnswer } from "./grounding";
import "./style.css";
import "./layout.css";

function PublicLookup() {
  const [status, setStatus] = useState(
    publicCloudNotice ?? "Review the public question before sending.",
  );
  const [busy, setBusy] = useState(false);
  const [diagnosticStatus, setDiagnosticStatus] = useState("");
  const [result, setResult] =
    useState<Awaited<ReturnType<typeof sendPublicQuery>>>();
  const [search, setSearch] = useState(false);
  const [selection, setSelection] = useState(() => {
    const question = new URLSearchParams(location.search).get("question");
    return publicCatalog.find(({ id }) => id === question)?.id ?? "";
  });
  const [language, setLanguage] = useState("en");
  const entry = publicCatalog.find((item) => item.id === selection);
  const prepared = entry
    ? preparePublicQuery({
        schemaVersion: 1,
        formRef: entry.formRef,
        questionRef: entry.questionRef,
        language,
      })
    : undefined;

  function clearAnswer() {
    setResult(undefined);
    setStatus(
      publicCloudNotice ?? "Review the public question before sending.",
    );
  }

  async function checkApp() {
    if (busy || publicCloudNotice) return;
    setBusy(true);
    setDiagnosticStatus("Checking App Check…");
    try {
      await checkPublicApp();
      setDiagnosticStatus("App Check token obtained. No public question sent.");
    } catch (error) {
      setDiagnosticStatus(publicCloudError(error));
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (busy || publicCloudNotice || !prepared) return;
    setBusy(true);
    setResult(undefined);
    setStatus("Waiting for the cloud response…");
    try {
      setResult(await sendPublicQuery(prepared.query, search));
      setStatus("Cloud response received · IN_CLOUD");
    } catch (error) {
      setStatus(publicCloudError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="lookup">
      <header>
        <h1>Public lookup</h1>
        <p>Get general explanations for common form questions.</p>
      </header>
      <fieldset className="question-picker" disabled={busy}>
        <legend>Choose a public question</legend>
        <div className="question-fields">
          <label>
            Public question catalog
            <select
              value={selection}
              onChange={(event) => {
                setSelection(event.target.value);
                clearAnswer();
              }}
            >
              <option value="">Choose a question…</option>
              {publicCatalog.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
              <option value="unsupported">
                My question is not in this catalog
              </option>
            </select>
          </label>
          <label>
            Question language
            <select
              value={language}
              onChange={(event) => {
                setLanguage(event.target.value);
                clearAnswer();
              }}
            >
              <option value="en">English</option>
              <option value="zh">中文</option>
            </select>
          </label>
        </div>
      </fieldset>
      <section className="prompt-review" aria-labelledby="prompt-heading">
        <h2 id="prompt-heading">Exact text to send</h2>
        {prepared ? (
          <blockquote
            aria-label="Exact public prompt"
            lang={language === "zh" ? "zh" : "en"}
          >
            {prepared.prompt}
          </blockquote>
        ) : (
          <p>
            {selection
              ? "Unsupported question. Nothing will be sent."
              : "Choose a catalog question to preview its exact text."}
          </p>
        )}
        {entry && prepared && (
          <p className="catalog-detail">
            Catalog version {entry.version} · Reviewed{" "}
            <time dateTime={entry.reviewedAt}>{entry.reviewedAt}</time>
          </p>
        )}
        {entry && "reference" in entry && (
          <p>
            <a href={entry.reference} target="_blank" rel="noreferrer">
              IRS Form W-9 instructions
            </a>
          </p>
        )}
        <p id="cloud-disclosure">
          Only the catalog text above goes to Firebase AI Logic. This lookup
          leaves your saved information, form values, page address and browsing
          history on your device. Even a public question reveals your topic and
          intent to the cloud provider.
        </p>
      </section>
      <details>
        <summary>Google Search · {search ? "On" : "Off"}</summary>
        <label className="search-option">
          <input
            type="checkbox"
            checked={search}
            disabled={busy || !!publicCloudNotice}
            aria-describedby="search-description"
            onChange={(event) => {
              setSearch(event.target.checked);
              clearAnswer();
            }}
          />
          Enable Google Search Grounding
        </label>
        <p id="search-description">
          Search is optional. Confirm your Firebase billing and quota before
          enabling it.
        </p>
      </details>
      <button
        className="send"
        type="button"
        disabled={busy || !!publicCloudNotice || !prepared}
        aria-describedby="cloud-disclosure lookup-status"
        onClick={() => void send()}
      >
        Send public question
      </button>
      <p id="lookup-status" role="status">
        {status}
      </p>
      {result && (
        <section className="result" aria-labelledby="answer">
          <h2 id="answer">Result</h2>
          <p>
            Received:{" "}
            <time dateTime={result.retrievedAt}>{result.retrievedAt}</time>
          </p>
          <GroundedAnswer
            text={result.text}
            grounding={result.grounding}
            parts={result.parts}
            searchRequested={search}
          />
        </section>
      )}
      {debugBuild && (
        <details className="diagnostics">
          <summary>Developer diagnostics</summary>
          <p>Verify App Check without sending a public question.</p>
          <p>
            Firebase AI Logic · {publicBackendLabel} ·{" "}
            <code>{publicModel}</code>
          </p>
          <button
            type="button"
            disabled={busy || !!publicCloudNotice}
            onClick={() => void checkApp()}
          >
            Check App Check
          </button>
          <p role="status">{diagnosticStatus}</p>
        </details>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<PublicLookup />);
