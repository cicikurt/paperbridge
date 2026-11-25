import { useEffect, useRef, useState } from "react";
import { request } from "../../lib/api";
import type {
  ReviewProposal,
  ReviewScan,
  ReviewSkipReason,
} from "../../lib/manual-review";

const skippedLabels: Record<ReviewSkipReason, string> = {
  temporary: "Task-only memories",
  deleted: "Deleted memories",
  "sync-linked": "Memories linked to Hub synchronization",
  conflict: "Memories held for conflict or vault review",
  ineligible:
    "Facts outside this review’s school/major, confirmation or validity limits",
  "no-duplicates": "Memories without eligible exact duplicates",
};

export function ManualReview({
  onRefresh,
}: {
  onRefresh: () => Promise<void>;
}) {
  const [scan, setScan] = useState<ReviewScan>();
  const [selected, setSelected] = useState<string>();
  const [undoId, setUndoId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );

  async function run(work: (active: () => boolean) => Promise<void>) {
    if (busy) return;
    const runId = ++generation.current;
    const active = () => generation.current === runId;
    setBusy(true);
    setMessage("");
    try {
      await work(active);
    } catch {
      if (active()) {
        setScan(undefined);
        setSelected(undefined);
        setMessage(
          "Review could not be applied or is no longer current. Scan again; no stale suggestion can overwrite newer information.",
        );
      }
    } finally {
      if (active()) setBusy(false);
    }
  }

  async function apply(proposal: ReviewProposal) {
    await run(async (active) => {
      const result = await request<{ undoId?: string }>("review-apply", {
        proposal,
      });
      if (!active()) return;
      setUndoId(result.undoId);
      setScan(undefined);
      setSelected(undefined);
      setMessage(
        result.undoId
          ? "Duplicate entries removed."
          : "Duplicate entries removed. Undo is unavailable because the review session changed.",
      );
      await onRefresh().catch(() => {
        if (active())
          setMessage(
            result.undoId
              ? "Cleanup applied. Reopen Memory to refresh the displayed list. Undo is still available here while the revision is current."
              : "Cleanup applied; undo is unavailable because the review session changed. Reopen Memory to refresh the displayed list.",
          );
      });
    });
  }

  return (
    <section aria-label="Manual memory review">
      <h2>Review exact duplicates</h2>
      {!scan && !undoId && (
        <p className="lede">Find identical school or major entries.</p>
      )}
      <button
        className="primary"
        disabled={busy}
        onClick={() =>
          void run(async (active) => {
            setScan(undefined);
            setSelected(undefined);
            const result = await request<ReviewScan>("review-scan");
            if (active()) setScan(result);
          })
        }
      >
        Scan for exact duplicates
      </button>
      {busy && <p role="status">Checking for duplicates…</p>}
      {message && <p role="status">{message}</p>}
      {scan?.limited && (
        <p role="alert">
          There is too much saved information to check at once. No cleanup is
          available.
        </p>
      )}
      {scan && !scan.limited && (
        <>
          <p role="status">
            {scan.proposals.length
              ? `${scan.proposals.length} ${scan.proposals.length === 1 ? "match" : "matches"} to review.`
              : "No exact duplicates found."}
          </p>
          {scan.skipped.length > 0 && (
            <details>
              <summary>What was skipped</summary>
              <ul>
                {scan.skipped.map((item, index) => (
                  <li key={index}>
                    {Object.hasOwn(skippedLabels, item.reason)
                      ? skippedLabels[item.reason]
                      : "Other excluded inputs"}
                    : {item.count}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {scan.proposals.map((proposal) => {
            const key = JSON.stringify([
              proposal.noteId,
              proposal.revision,
              proposal.keepId,
            ]);
            const fact = proposal.fact;
            return (
              <article key={key}>
                <h3>{fact.value}</h3>
                <p className="origin">{fact.source.label}</p>
                <p>Keep 1 · Remove {proposal.removeIds.length}</p>
                <details>
                  <summary>Duplicate details</summary>
                  <p>
                    {fact.key} · {fact.subject} · {fact.context || "General"} ·{" "}
                    {fact.validUntil || "No expiry recorded"}
                  </p>
                  <p>
                    Source {fact.source.id} (revision {fact.source.revision}).
                  </p>
                  <p>
                    Entry {proposal.noteId} (revision {proposal.revision}). Keep
                    field {proposal.keepId}.
                  </p>
                  <ul>
                    {proposal.removeIds.map((id) => (
                      <li key={id}>{id}</li>
                    ))}
                  </ul>
                </details>
                <label className="consent">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={selected === key}
                    onChange={(event) =>
                      setSelected(event.target.checked ? key : undefined)
                    }
                  />
                  Confirm removal of these duplicates
                </label>
                <button
                  disabled={busy || selected !== key}
                  onClick={() => void apply(proposal)}
                >
                  Apply selected cleanup
                </button>
              </article>
            );
          })}
        </>
      )}
      {undoId && (
        <div>
          <p className="muted">
            Undo is available for up to 10 minutes in this panel.
          </p>
          <button
            disabled={busy}
            onClick={() =>
              void run(async (active) => {
                try {
                  await request("review-undo", { undoId });
                } catch {
                  if (active()) setUndoId(undefined);
                  throw new Error("UNDO_UNAVAILABLE");
                }
                if (!active()) return;
                setUndoId(undefined);
                setScan(undefined);
                setSelected(undefined);
                setMessage(
                  "Cleanup undone. Original fact entries restored as a new memory revision.",
                );
                await onRefresh().catch(() => {
                  if (active())
                    setMessage(
                      "Cleanup undone. Reopen Memory to refresh the displayed list.",
                    );
                });
              })
            }
          >
            Undo last cleanup
          </button>
        </div>
      )}
    </section>
  );
}
