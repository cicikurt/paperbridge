import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  checkPublicApp,
  publicBackendLabel,
  publicCloudError,
  publicCloudNotice,
  publicModel,
  sendPublicQuery,
} from "../../lib/public-cloud";
import { preparePublicQuery, publicCatalog } from "../../lib/public-query";
import { GroundedAnswer } from "./grounding";
import "./style.css";

function PublicLookup() {
  const [status, setStatus] = useState(publicCloudNotice ?? "");
  const [busy, setBusy] = useState(false);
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
    setStatus(publicCloudNotice ?? "");
  }

  async function run(send: boolean) {
    if (busy || publicCloudNotice || !prepared) return;
    setBusy(true);
    setResult(undefined);
    setStatus(send ? "Sending the public question…" : "Checking App Check…");
    try {
      if (send) {
        setResult(await sendPublicQuery(prepared.query, search));
        setStatus("Public answer received");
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
      <fieldset disabled={busy}>
        <legend>Question</legend>
        <p>
          <label>
            Public question catalog{" "}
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
        </p>
        <p>
          <label>
            Question language{" "}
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
        </p>
      </fieldset>
      <h2>Exact text to send</h2>
      {prepared ? (
        <blockquote aria-label="Exact public prompt">
          {prepared.prompt}
        </blockquote>
      ) : (
        <p>
          {selection
            ? "Unsupported question. Nothing will be sent."
            : "Choose a catalog question to preview its exact text."}
        </p>
      )}
      {entry && "reference" in entry && (
        <p>
          <a href={entry.reference} target="_blank" rel="noreferrer">
            IRS Form W-9 instructions
          </a>
        </p>
      )}
      <p className="privacy-note">
        The provider can see the question shown here. Your saved information and
        browsing activity stay private.
      </p>
      {search && (
        <p className="privacy-note">Google Search will be included.</p>
      )}
      <button
        className="primary"
        disabled={busy || !!publicCloudNotice || !prepared}
        onClick={() => void run(true)}
      >
        Send public question
      </button>
      {status && (
        <p className="notice" role="status">
          {status}
        </p>
      )}
      <details>
        <summary>Service details</summary>
        <p>Firebase AI Logic · {publicBackendLabel}</p>
        <p>
          Model <code>{publicModel}</code>
        </p>
        {entry && prepared && (
          <p>
            Catalog version {entry.version} · Reviewed {entry.reviewedAt}
          </p>
        )}
        <fieldset disabled={busy || !!publicCloudNotice || !prepared}>
          <legend>Search and diagnostics</legend>
          <label className="check-option">
            <input
              type="checkbox"
              checked={search}
              onChange={(event) => {
                setSearch(event.target.checked);
                clearAnswer();
              }}
            />
            Include Google Search. Check billing and quota first.
          </label>
          <button onClick={() => void run(false)}>Check App Check</button>
        </fieldset>
      </details>
      {result && (
        <section aria-labelledby="answer">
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
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<PublicLookup />);
