import { useEffect, useRef, useState } from "react";
import { request } from "../../lib/api";
import type { FindingsScan } from "../../lib/manual-findings";

const utcDay = () => new Date().toISOString().slice(0, 10);
const skippedLabels: Record<string, string> = {
  temporary: "Task-only memories",
  deleted: "Deleted memories",
  "sync-linked": "Hub-linked memories",
  conflict: "Conflict-held memories",
  "invalid-date": "Invalid dates",
  "source-metadata-mismatch": "Inconsistent source metadata",
  ineligible: "Inputs outside this review",
  "no-findings": "Memories without findings",
};

export function ManualFindings({ revisionKey }: { revisionKey: string }) {
  const [day, setDay] = useState(utcDay);
  const [scan, setScan] = useState<{ key: string; result: FindingsScan }>();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const key = JSON.stringify([revisionKey, day]);
  const currentKey = useRef(key);
  currentKey.current = key;
  const sequence = useRef(0);
  const previousKey = useRef(key);
  const current =
    scan?.key === key && scan.result.evaluatedOn === utcDay()
      ? scan.result
      : undefined;
  useEffect(() => {
    sequence.current++;
    setScan(undefined);
    setHidden(new Set());
    setBusy(false);
    if (previousKey.current !== key)
      setMessage(
        "Inputs changed. Scan again to review current dates and sources.",
      );
    previousKey.current = key;
  }, [key]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      setDay(utcDay());
      const now = new Date();
      const midnight = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
      );
      timer = setTimeout(refresh, Math.max(1, midnight - now.getTime() + 50));
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      sequence.current++;
    };
  }, []);

  async function run(work: (active: () => boolean) => Promise<void>) {
    if (busy) return;
    const captured = key;
    const id = ++sequence.current;
    const active = () =>
      id === sequence.current &&
      captured === currentKey.current &&
      day === utcDay();
    setBusy(true);
    setMessage("");
    try {
      await work(active);
    } catch {
      if (active()) {
        setScan(undefined);
        setHidden(new Set());
        setMessage(
          "Review is unavailable or no longer current. Scan again before hiding or showing findings.",
        );
      }
    } finally {
      if (id === sequence.current) setBusy(false);
    }
  }

  return (
    <section aria-label="Date and source review">
      <details>
        <summary>Review dates and sources</summary>
        <p>
          Read-only checks of durable local memories. Task-only, Hub-linked and
          conflict-held memories are excluded. Nothing is merged, deleted or
          confirmed. Shared sources do not establish identity, correctness or
          equivalence.
        </p>
        <p>
          Only explicit valid expiry dates before today (UTC) are reported as
          past their recorded date. Hiding a finding only changes this panel; it
          does not fix or change the original fact.
        </p>
        <button
          disabled={busy}
          onClick={() =>
            void run(async (active) => {
              setScan(undefined);
              setHidden(new Set());
              const result = await request<FindingsScan>("findings-scan");
              if (!active()) return;
              if (result.evaluatedOn !== utcDay()) throw new Error("STALE");
              setScan({ key, result });
            })
          }
        >
          Scan dates and sources
        </button>
        {busy && <p role="status">Checking local review…</p>}
        {message && <p role="status">{message}</p>}
        {current?.limited && (
          <p role="alert">
            Review limit exceeded. No complete results are shown. Limits: 100
            memories, 1,000 facts, 2 million characters and 1,000 findings.
          </p>
        )}
        {current && !current.limited && (
          <>
            <p>
              Checked on {current.evaluatedOn} (UTC). {current.findings.length}{" "}
              findings.
            </p>
            <p>
              Source groups require identical subject, purpose, validity and
              source metadata. “Other” does not identify a person and is
              excluded from grouping. Invalid dates and inconsistent source
              metadata are not inferred.
            </p>
            {current.skipped.length > 0 && (
              <details>
                <summary>What was skipped</summary>
                <ul>
                  {current.skipped.map((item, i) => (
                    <li key={i}>
                      {Object.hasOwn(skippedLabels, item.reason)
                        ? skippedLabels[item.reason]
                        : "Other excluded inputs"}
                      : {item.count}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {current.findings.map((finding) => (
              <article key={finding.id}>
                <h4>
                  {finding.kind === "explicit-expiry"
                    ? "Past recorded expiry date"
                    : "Shared source reference"}
                </h4>
                {hidden.has(finding.id) ? (
                  <p>
                    Finding temporarily hidden. Original facts are unchanged.
                  </p>
                ) : (
                  <>
                    {finding.kind === "explicit-expiry" && (
                      <p>
                        Recorded valid-until date: {finding.validUntil}. This
                        does not infer a new expiry date or alter the fact.
                      </p>
                    )}
                    {finding.refs.map((ref) => (
                      <div key={JSON.stringify([ref.noteId, ref.factId])}>
                        <p>
                          {ref.fact.key}: {ref.fact.value} ·{" "}
                          {ref.fact.confirmed ? "Confirmed" : "Unconfirmed"}
                          {ref.fact.conflict ? " · Marked conflicting" : ""}
                          {ref.fact.sensitive ? " · Marked sensitive" : ""}
                        </p>
                        <p>
                          Memory {ref.noteId}, revision {ref.noteRevision} ·
                          Fact {ref.factId}
                        </p>
                        <p>
                          Subject: {ref.fact.subject} · Purpose:{" "}
                          {ref.fact.context || "(empty)"} · Valid until:{" "}
                          {ref.fact.validUntil || "No expiry recorded"}
                        </p>
                        <p>
                          Source: {ref.fact.source.label} · ID{" "}
                          {ref.fact.source.id}, revision{" "}
                          {ref.fact.source.revision} ·{" "}
                          {ref.fact.source.available
                            ? "Available"
                            : "Unavailable"}
                        </p>
                      </div>
                    ))}
                  </>
                )}
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async (active) => {
                      const nextHidden = !hidden.has(finding.id);
                      await request("findings-review", {
                        scanId: current.scanId,
                        findingId: finding.id,
                        hidden: nextHidden,
                      });
                      if (!active()) return;
                      setHidden((previous) => {
                        const next = new Set(previous);
                        if (nextHidden) next.add(finding.id);
                        else next.delete(finding.id);
                        return next;
                      });
                    })
                  }
                >
                  {hidden.has(finding.id)
                    ? "Show this finding"
                    : "Hide this finding"}
                </button>
              </article>
            ))}
          </>
        )}
      </details>
    </section>
  );
}
