import { useEffect, useState } from "react";
import { browser } from "wxt/browser";
import { request } from "../../lib/api";
import { hubHostPattern, hubOrigin } from "../../lib/hub-origin";
import type { Memory } from "@paperbridge/contracts";
import type { SyncConflict, SyncStatus } from "../../lib/sync-types";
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
  return (
    <section>
      <h3>Memory Hub</h3>
      <p aria-live="polite">{statusLabel(sync)}</p>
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
          {connection ? "Pair again or change Hub" : "Pair with a Hub"}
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
            busy || !origin || !name.trim() || !/^[A-Za-z0-9_-]{43}$/.test(code)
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
        <section aria-label="Connection help">
          <h4>Connection help</h4>
          {diagnostics.map((item) => (
            <div key={item.kind}>
              <h5>{item.title}</h5>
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

export function HubConflict({ conflict }: { conflict: SyncConflict }) {
  return (
    <details>
      <summary>Sync needs review</summary>
      <p>
        {conflictLabels[conflict.reason]} This memory is excluded from automatic
        filling.
      </p>
      {conflict.candidate && (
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
        <HubConflict key={conflict.connectionId} conflict={conflict} />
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
