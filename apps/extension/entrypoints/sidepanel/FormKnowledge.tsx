import { useEffect, useRef, useState } from "react";
import type { Memory } from "@paperbridge/contracts";
import {
  evaluateFormKnowledge,
  formKnowledgeInputsWithinLimit,
  type RuleEvaluation,
} from "@paperbridge/core";
import { syntheticFormKnowledge } from "@paperbridge/test-fixtures";

const utcToday = () => new Date().toISOString().slice(0, 10);
const statusLabels = {
  matched: "Matched",
  "not-matched": "Not matched",
  unknown: "Unknown",
};

/** Local read-only comparison. Never authorizes a task or stores a derived fact. */
export function FormKnowledge({
  notes,
  fromTask = false,
}: {
  notes: Memory[];
  fromTask?: boolean;
}) {
  const [selected, setSelected] = useState(
    fromTask ? syntheticFormKnowledge.id : "",
  );
  const [today, setToday] = useState(utcToday);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [comparison, setComparison] = useState<{
    input: string;
    result: RuleEvaluation;
  }>();
  const sequence = useRef(0);
  const rule =
    selected === syntheticFormKnowledge.id ? syntheticFormKnowledge : undefined;
  // Display invalidation is synchronous: no stale answer while an async digest runs.
  // This key lives only in component memory and is never persisted or transmitted.
  const withinLimit = !!rule && formKnowledgeInputsWithinLimit(rule, notes);
  const input = withinLimit ? JSON.stringify([rule, notes, today]) : "";
  const current =
    withinLimit && comparison?.input === input ? comparison.result : undefined;
  useEffect(() => {
    const refresh = () => setToday(utcToday());
    const timer = setInterval(refresh, 1000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      sequence.current++;
    };
  }, []);

  async function compare() {
    if (!rule || busy || !formKnowledgeInputsWithinLimit(rule, notes)) return;
    const run = ++sequence.current;
    const day = utcToday();
    setToday(day);
    const snapshotInput = JSON.stringify([rule, notes, day]);
    setBusy(true);
    setError("");
    setComparison(undefined);
    try {
      const result = await evaluateFormKnowledge(rule, notes, day);
      if (run === sequence.current)
        setComparison({ input: snapshotInput, result });
    } catch {
      if (run === sequence.current)
        setError(
          "Comparison unavailable. Review the local inputs and try again.",
        );
    } finally {
      if (run === sequence.current) setBusy(false);
    }
  }

  return (
    <section aria-label="Synthetic rule comparison">
      <h2>Compare practice rules</h2>
      <p className="lede">
        Use this comparison with the sample form. Check official requirements
        for a real application.
      </p>
      {!fromTask && (
        <label>
          Rule set
          <select
            value={selected}
            onChange={(event) => {
              sequence.current++;
              setBusy(false);
              setSelected(event.target.value);
              setError("");
              setComparison((previous) =>
                previous ? { ...previous, input: "" } : undefined,
              );
            }}
          >
            <option value="">Choose a rule set…</option>
            <option value={syntheticFormKnowledge.id}>
              {syntheticFormKnowledge.title}
            </option>
          </select>
        </label>
      )}
      <button
        className="primary"
        disabled={!withinLimit || busy}
        onClick={() => void compare()}
      >
        {busy ? "Comparing locally…" : "Compare local facts"}
      </button>
      {rule && (
        <details>
          <summary>Rule details</summary>
          <p>
            Version {rule.version} · Valid from {rule.validFrom} through{" "}
            {rule.validUntil}
          </p>
          <p>
            {rule.source.title} · {rule.source.author} · Revision{" "}
            {rule.source.revision}
          </p>
          <p>{rule.source.provenance}</p>
          <p>
            Comparison date (UTC) · <time dateTime={today}>{today}</time>
          </p>
        </details>
      )}
      {rule && !withinLimit && (
        <p className="warning">
          The saved information could not be compared with these rules.
        </p>
      )}
      {!!comparison && !current && (
        <p className="warning" aria-live="polite">
          Previous results are hidden because the information, rules, or date
          changed. Compare again.
        </p>
      )}
      {error && <p className="warning">{error}</p>}
      {current && (
        <section aria-label="Local comparison results">
          {current.status !== "ready" && <p>{current.reason}</p>}
          {current.status === "ready" && (
            <ul className="plain-list">
              {current.criteria.map((criterion) => (
                <li key={criterion.criterionId}>
                  <h3>{criterion.label}</h3>
                  <p>
                    <strong>{statusLabels[criterion.status]}</strong> ·{" "}
                    {criterion.reason}
                  </p>
                  <details>
                    <summary>Evidence</summary>
                    <p>Expected · {criterion.expected}</p>
                    {criterion.evidence && (
                      <p>
                        {criterion.evidence.value} ·{" "}
                        {criterion.evidence.sourceLabel} · Source revision{" "}
                        {criterion.evidence.sourceRevision} · Entry revision{" "}
                        {criterion.evidence.noteRevision}
                      </p>
                    )}
                  </details>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </section>
  );
}
