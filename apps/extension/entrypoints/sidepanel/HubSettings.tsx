import { useEffect, useState } from "react";
import { browser } from "wxt/browser";
import { request } from "../../lib/api";
import { hubHostPattern, hubOrigin } from "../../lib/hub-origin";
import type { Fact, Memory } from "@paperbridge/contracts";
import type {
  ReviewDecision,
  SyncConflict,
  SyncReview,
  SyncStatus,
} from "../../lib/sync-types";
import {
  hubActionDiagnostic,
  hubDiagnostics,
  type HubDiagnostic,
} from "../../lib/hub-diagnostics";

function statusLabel(sync?: SyncStatus) {
  const connection = sync?.connection;
  if (!sync || !connection) return "No Hub connected.";
  switch (connection.status) {
    case "disabled":
      return "Paired. Memory sync is off.";
    case "paused":
      return "Sync paused.";
    case "permission":
      return "Hub access removed. Authorize the host to resume.";
    case "authentication":
      return "Device authentication was not accepted; it may be expired or revoked. Pair again.";
    case "forbidden":
      return "The Hub denied access for this device.";
    case "epoch":
      return "The Hub vault changed. Old operations are kept for review.";
    case "protocol":
      return "The Hub returned an unsupported response. Sync stopped.";
  }
  if (sync.running) return "Syncing with the Hub…";
  if (connection.retryAt > Date.now()) {
    if (connection.retryReason === "rate")
      return "The Hub is rate limiting requests. Waiting to retry.";
    if (connection.retryReason === "local")
      return "Could not save the sync result locally. Waiting to retry.";
    return "Waiting for the Hub. Check the network and trusted certificate.";
  }
  if (!connection.initialized) return "Initial Hub download pending.";
  if (sync.conflicts.length)
    return "Sync needs review. Conflicted memories are held locally.";
  if (sync.pending || connection.hasMore) return "Sync work pending.";
  return "Caught up with the last Hub check.";
}

export function HubSettings({
  sync,
  onRefresh,
}: {
  sync?: SyncStatus;
  onRefresh: () => Promise<void>;
}) {
  const connection = sync?.connection;
  const [origin, setOrigin] = useState(connection?.origin ?? "");
  const [name, setName] = useState(connection?.displayName ?? "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<HubDiagnostic>();
  const [receive, setReceive] = useState(false);
  const [clearScope, setClearScope] = useState("");
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const diagnostics = hubDiagnostics(sync, online);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (error) {
      setError(hubActionDiagnostic(error));
    } finally {
      setBusy(false);
      await onRefresh().catch(() => {});
    }
  }

  async function permit(address: string) {
    if (
      !(await browser.permissions.request({
        origins: [hubHostPattern(address)],
      }))
    )
      throw new Error("Access to the selected Hub host was declined.");
  }

  const canEnable =
    connection &&
    ["disabled", "paused", "permission"].includes(connection.status);
  const epochReview = sync?.epochReview;
  const scopeKey = epochReview ? JSON.stringify(epochReview) : "";
  return (
    <section>
      {connection && <p aria-live="polite">{statusLabel(sync)}</p>}
      {sync && connection && (
        <>
          <p>
            {connection.displayName} · {connection.origin}
          </p>
          <p>
            Device ID {connection.deviceId} · Credential expires{" "}
            {new Date(connection.tokenExpiresAt).toLocaleString()}
          </p>
          <p>
            {sync.pending} queued · {sync.conflicts.length} conflicts
          </p>
        </>
      )}
      {!!sync?.previousPending && (
        <p>
          {sync.previousPending} local or previous-connection operations held
          for review.
        </p>
      )}
      {epochReview && (
        <section>
          <p>
            Hub generation {epochReview.vaultEpoch} changed to{" "}
            {epochReview.observedEpoch}. Accepting removes{" "}
            {epochReview.scope.length} associated memories and the old sync
            queue. This device can download the new library after you enable
            sync again.
          </p>
          <label>
            <input
              type="checkbox"
              checked={clearScope === scopeKey}
              onChange={(event) =>
                setClearScope(event.target.checked ? scopeKey : "")
              }
            />
            Confirm removal of the old synchronized copies
          </label>
          <button
            disabled={busy || clearScope !== scopeKey}
            onClick={() =>
              void run(() => request("hub-accept-epoch", epochReview))
            }
          >
            Accept new generation and clear old copies
          </button>
        </section>
      )}
      {connection?.status === "active" && (
        <div className="actions">
          <button
            disabled={busy}
            onClick={() =>
              void run(() =>
                request("hub-pause", { connectionId: connection.connectionId }),
              )
            }
          >
            Pause sync
          </button>
          <button
            disabled={busy}
            onClick={() =>
              void run(() =>
                request("hub-retry", { connectionId: connection.connectionId }),
              )
            }
          >
            Sync now
          </button>
        </div>
      )}
      {canEnable && (
        <>
          <label>
            <input
              type="checkbox"
              checked={receive}
              onChange={(event) => setReceive(event.target.checked)}
            />
            Download this Hub’s memory library. Later edits and deletions of
            downloaded or approved memories also sync to this Hub.
          </label>
          <button
            disabled={!receive || busy}
            onClick={() =>
              void run(async () => {
                await permit(connection.origin);
                await request("hub-enable", {
                  connectionId: connection.connectionId,
                });
                setReceive(false);
              })
            }
          >
            Enable Hub sync
          </button>
        </>
      )}
      <details open={!connection || undefined}>
        <summary>
          {connection ? "Change sync connection" : "Connect a sync service"}
        </summary>
        <label>
          Hub HTTPS address
          <input
            placeholder="https://localhost:8443"
            value={origin}
            onChange={(event) => setOrigin(event.target.value)}
          />
        </label>
        <label>
          Device name
          <input
            maxLength={128}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          One-time pairing code
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
        <button
          disabled={
            busy ||
            !!epochReview ||
            !origin ||
            !name.trim() ||
            !/^[A-Za-z0-9_-]{43}$/.test(code)
          }
          onClick={() =>
            void run(async () => {
              const address = hubOrigin(origin);
              setOrigin(address);
              await permit(address);
              setCode("");
              await request("hub-pair", {
                origin: address,
                displayName: name,
                code,
              });
            })
          }
        >
          Authorize host and pair
        </button>
      </details>
      {error && (
        <div role="alert">
          <h4>{error.title}</h4>
          <ol>
            {error.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      )}
      {diagnostics.length > 0 && (
        <details open={!!connection || undefined}>
          <summary>Connection help</summary>
          <section aria-label="Connection help">
            {diagnostics.map((item) => (
              <div key={item.kind}>
                <h3>{item.title}</h3>
                <ol>
                  {item.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                {item.retryAt && (
                  <p>
                    Scheduled retry (UTC):{" "}
                    <time dateTime={item.retryAt}>{item.retryAt}</time>. This is
                    not a guarantee of connection.
                  </p>
                )}
              </div>
            ))}
          </section>
        </details>
      )}
    </section>
  );
}

const conflictLabels: Record<SyncConflict["reason"], string> = {
  collision: "A local memory and a Hub memory have the same ID.",
  "remote-edit": "A Hub edit arrived while this memory had local changes.",
  "server-conflict": "The Hub already has a different version.",
  stale: "The Hub no longer has the version this edit used.",
  invalid: "The operation does not meet the Hub’s format or size limits.",
};

export function HubConflict({
  conflict,
  canReview,
  tombstone = false,
}: {
  conflict: SyncConflict;
  canReview: boolean;
  tombstone?: boolean;
}) {
  const [review, setReview] = useState<SyncReview>();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [takeRemote, setTakeRemote] = useState<Record<string, boolean>>({});
  const [takeLocal, setTakeLocal] = useState<Record<string, boolean>>({});
  const [merge, setMerge] = useState(false);
  const [approve, setApprove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [replacement, setReplacement] = useState({
    key: "name" as Fact["key"],
    value: "",
  });
  useEffect(() => {
    if (canReview) return;
    setReview(undefined);
    setEdits({});
    setTakeRemote({});
    setTakeLocal({});
    setMerge(false);
    setApprove(false);
    setReplacement({ key: "name", value: "" });
  }, [canReview]);
  const originals = new Map<string, { local?: Fact; remote?: Fact }>();
  for (const fact of review?.local?.facts ?? [])
    originals.set(fact.id, { local: fact });
  for (const fact of review?.remote.memory.facts ?? [])
    originals.set(fact.id, { ...originals.get(fact.id), remote: fact });
  const merged = [...originals].flatMap(([id, pair]) => {
    if (takeLocal[id] === false) return [];
    const fact =
      (takeRemote[id] ? pair.remote : pair.local) ?? pair.remote ?? pair.local!;
    const value = edits[id] ?? fact.value;
    return [
      { ...fact, value, confirmed: value === fact.value && fact.confirmed },
    ];
  });
  async function load() {
    setBusy(true);
    setMessage("");
    try {
      setReview(
        await request<SyncReview>("hub-review", {
          connectionId: conflict.connectionId,
          noteId: conflict.noteId,
        }),
      );
      setApprove(false);
    } catch (error) {
      setReview(undefined);
      setMessage(
        error instanceof Error ? error.message : "Comparison unavailable.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function resolve(choice: ReviewDecision["choice"]) {
    if (!review) return;
    setBusy(true);
    try {
      await request("hub-resolve", {
        key: review.key,
        choice,
        approve,
        ...(choice === "merge" ||
        (choice === "restore" && merge && !review.local?.deleted)
          ? { facts: merged }
          : {}),
        ...(choice === "restore" && review.local?.deleted
          ? { replacement }
          : {}),
      });
      setMessage(
        choice === "adopt"
          ? "Hub version adopted."
          : "Decision saved. Waiting for Hub confirmation.",
      );
      setReview(undefined);
      setEdits({});
      setTakeRemote({});
      setTakeLocal({});
      setMerge(false);
      setApprove(false);
      setReplacement({ key: "name", value: "" });
    } catch (error) {
      setReview(undefined);
      setMessage(
        error instanceof Error
          ? error.message
          : "Decision is still pending review.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>
        {tombstone ? "Review deleted memory" : "Sync needs review"}
      </summary>
      <p>
        {tombstone
          ? "Deleted on this device."
          : `${conflictLabels[conflict.reason]} This memory is excluded from automatic filling.`}
      </p>
      {tombstone && <p>Memory ID {conflict.noteId}</p>}
      {canReview && !review && conflict.candidate && (
        <div>
          <p>
            Hub revision {conflict.candidate.revision} · Last updating device{" "}
            {conflict.updatedBy ?? "unknown"}
          </p>
          {conflict.candidate.deleted ? (
            <p>Deleted on Hub.</p>
          ) : (
            <pre className="hub-preview">{conflict.candidate.markdown}</pre>
          )}
        </div>
      )}
      {!conflict.candidate && conflict.currentRevision !== undefined && (
        <p>Reported Hub revision {conflict.currentRevision}.</p>
      )}
      {!!conflict.resolutionOpId && (
        <p>Decision queued or waiting for a receipt.</p>
      )}
      {canReview && (
        <button disabled={busy} onClick={() => void load()}>
          {review ? "Refresh comparison" : "Review current Hub version"}
        </button>
      )}
      {canReview && review && (
        <>
          <p>Local revision {review.key.localRevision}</p>
          <pre className="hub-preview">
            {review.local?.deleted
              ? "Deleted on this device."
              : (review.local?.markdown ?? "No local copy.")}
          </pre>
          <p>
            Hub revision {review.key.hubRevision} · Last updating device{" "}
            {review.remote.updatedBy}
          </p>
          <pre className="hub-preview">
            {review.remote.memory.deleted
              ? "Deleted on Hub."
              : review.remote.memory.markdown}
          </pre>
          <button disabled={busy} onClick={() => void resolve("adopt")}>
            {review.local?.deleted && !review.key.deleted
              ? "Undo local deletion and adopt Hub"
              : "Adopt Hub version"}
          </button>
          {!review.approved && (
            <label>
              <input
                type="checkbox"
                checked={approve}
                onChange={(event) => setApprove(event.target.checked)}
              />
              Approve the reviewed content and future edits or deletion for this
              Hub
            </label>
          )}
          {!review.key.deleted && (
            <button
              disabled={busy || !(review.approved || approve)}
              onClick={() => void resolve("delete")}
            >
              Continue deletion on Hub
            </button>
          )}
          {!review.key.deleted && review.local && !review.local.deleted && (
            <button
              disabled={busy || !(review.approved || approve)}
              onClick={() => void resolve("publish")}
            >
              Publish local version shown above
            </button>
          )}
          {!!originals.size && (
            <label>
              <input
                type="checkbox"
                checked={merge}
                onChange={(event) => setMerge(event.target.checked)}
              />
              Edit reviewed facts before sending
            </label>
          )}
          {merge && (
            <>
              {[...originals].map(([id, pair]) => {
                const fact =
                  (takeRemote[id] ? pair.remote : pair.local) ??
                  pair.remote ??
                  pair.local!;
                return (
                  <div key={id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={takeLocal[id] !== false}
                        onChange={(event) =>
                          setTakeLocal({
                            ...takeLocal,
                            [id]: event.target.checked,
                          })
                        }
                      />
                      Include {fact.key} · Source {fact.source.label}, revision{" "}
                      {fact.source.revision}
                    </label>
                    {pair.local && pair.remote && (
                      <label>
                        <input
                          type="checkbox"
                          checked={takeRemote[id] ?? false}
                          onChange={(event) =>
                            setTakeRemote({
                              ...takeRemote,
                              [id]: event.target.checked,
                            })
                          }
                        />
                        Use Hub source
                      </label>
                    )}
                    <input
                      aria-label={`Merged ${fact.key}`}
                      value={edits[id] ?? fact.value}
                      onChange={(event) =>
                        setEdits({ ...edits, [id]: event.target.value })
                      }
                    />
                  </div>
                );
              })}
              <pre className="hub-preview">
                {JSON.stringify(merged, null, 2)}
              </pre>
              {!review.key.deleted && (
                <button
                  disabled={busy || !(review.approved || approve)}
                  onClick={() => void resolve("merge")}
                >
                  Publish reviewed merge
                </button>
              )}
            </>
          )}
          {review.key.deleted && review.local && !review.local.deleted && (
            <button
              disabled={busy || !(review.approved || approve)}
              onClick={() => void resolve("restore")}
            >
              Confirm restoration on Hub
            </button>
          )}
          {review.key.deleted && review.local?.deleted && (
            <>
              <p>Enter and confirm new content to restore this memory.</p>
              <label>
                Replacement field
                <select
                  value={replacement.key}
                  onChange={(event) =>
                    setReplacement({
                      ...replacement,
                      key: event.target.value as Fact["key"],
                    })
                  }
                >
                  {[
                    "name",
                    "email",
                    "school",
                    "major",
                    "enrollmentDate",
                    "status",
                  ].map((key) => (
                    <option key={key}>{key}</option>
                  ))}
                </select>
              </label>
              <label>
                Replacement value
                <input
                  value={replacement.value}
                  maxLength={2000}
                  onChange={(event) =>
                    setReplacement({
                      ...replacement,
                      value: event.target.value,
                    })
                  }
                />
              </label>
              <button
                disabled={
                  busy ||
                  !replacement.value.trim() ||
                  !(review.approved || approve)
                }
                onClick={() => void resolve("restore")}
              >
                Confirm and restore new content on Hub
              </button>
            </>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  );
}

export function HubMemory({
  note,
  sync,
  onApprove,
  busy,
}: {
  note: Memory;
  sync: SyncStatus;
  onApprove: (connectionId: string) => void;
  busy: boolean;
}) {
  const conflicts = sync.conflicts.filter(
    (conflict) => conflict.noteId === note.id,
  );
  const state = Object.hasOwn(sync.notes, note.id)
    ? sync.notes[note.id]
    : undefined;
  const connection = sync.connection;
  return (
    <>
      {conflicts.map((conflict) => (
        <HubConflict
          key={conflict.connectionId}
          conflict={conflict}
          canReview={
            connection?.connectionId === conflict.connectionId &&
            connection.status === "active"
          }
        />
      ))}
      {state?.approved && (
        <p>
          {state.downloaded
            ? "Downloaded from Hub. Original source device unknown."
            : "Approved for this Hub."}{" "}
          Last updating device{" "}
          {state.updatedBy === connection?.deviceId && state.updatedBy
            ? "this device"
            : (state.updatedBy ?? "unknown")}
          .
        </p>
      )}
      {connection && !conflicts.length && !state?.approved && (
        <details>
          <summary>Review for Hub sync</summary>
          <p>
            Send this memory to {connection.origin}. Later edits and deletion of
            this memory also sync.
          </p>
          <ul>
            {note.facts.map((fact) => (
              <li key={fact.id}>
                {fact.key} — {fact.value} · Source {fact.source.label} (ID{" "}
                {fact.source.id}, revision {fact.source.revision})
              </li>
            ))}
          </ul>
          <pre className="hub-preview">{note.markdown}</pre>
          <button
            disabled={busy}
            onClick={() => onApprove(connection.connectionId)}
          >
            Approve this memory for Hub sync
          </button>
        </details>
      )}
    </>
  );
}
