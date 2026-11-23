import { useEffect, useRef, useState } from "react";
import { browser } from "wxt/browser";
import type { Fact, Memory, Snapshot, Task } from "@paperbridge/contracts";
import { demoMemory } from "@paperbridge/test-fixtures";
import { request } from "../../lib/api";
import {
  hasConfig,
  infer,
  prepareLocalModel,
  type LocalModelStatus,
} from "../../lib/local-ai";
import { localDebugBuild, requireLocalApp } from "../../lib/local-app";
import { HubDiagnostic } from "./HubDiagnostic";
import { DocumentImport } from "./DocumentImport";
import { ManualReview } from "./ManualReview";
import { ManualFindings } from "./ManualFindings";
import { FormKnowledge } from "./FormKnowledge";
import { FillablePdf } from "./FillablePdf";
import { HubConflict, HubMemory, HubSettings } from "./HubSettings";
import type { SyncStatus } from "../../lib/sync-types";
import { publicCatalog } from "../../lib/public-query";
import { admissionsStatus } from "@paperbridge/core";
import "./style.css";

declare const __PB008_HUB_ORIGIN__: string;

export function App() {
  const [view, setView] = useState("Task");
  const [notes, setNotes] = useState<Memory[]>([]);
  const [usableNotes, setUsableNotes] = useState<Memory[]>([]);
  const [temporaryIds, setTemporaryIds] = useState<string[]>([]);
  const [sync, setSync] = useState<SyncStatus>();
  const hubBuild = browser.runtime.getManifest().optional_host_permissions?.includes("https://*/*");
  const [task, setTask] = useState<Task>();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [message, setMessage] = useState("Start on a form when you are ready.");
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [search, setSearch] = useState("");
  const [key, setKey] = useState<Fact["key"]>("name");
  const [value, setValue] = useState("");
  const [subject, setSubject] = useState<Fact["subject"]>("self");
  const [temporary, setTemporary] = useState(false);
  const quickFactInput = useRef<HTMLInputElement>(null);
  const stop = useRef(false);
  const modelOperation = useRef<AbortController | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [modelRunning, setModelRunning] = useState(false);
  function showModelStatus(status: LocalModelStatus) {
    if (status.phase === "preparing") setModelReady(false);
    if (status.phase === "ready") setModelReady(true);
    setMessage(
      status.phase === "downloading"
        ? `Downloading local model: ${Math.round((status.progress ?? 0) * 100)}%. First download may take several minutes.`
        : status.phase === "ready"
          ? "Local model initialized. Actual ON_DEVICE inference still needs verification."
          : status.phase === "generating"
            ? "Generating on-device suggestions. No cloud fallback."
            : "Preparing the local model. No form values are sent during preparation.",
    );
  }
  async function withModel<T>(
    operation: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    modelOperation.current = controller;
    setModelRunning(true);
    try {
      return await operation(controller.signal);
    } catch (error) {
      if (controller.signal.aborted)
        throw new Error(
          "Stopped waiting for local AI. Return to Task to review existing suggestions or add information and recheck. Chrome may continue model work in the background; no cloud fallback is used.",
          { cause: error },
        );
      throw error;
    } finally {
      modelOperation.current = null;
      setModelRunning(false);
    }
  }
  async function refresh() {
    const state = await request<{
      notes: Memory[]; usableNotes: Memory[]; temporaryIds: string[]; sync: SyncStatus; task?: Task;
    }>("state");
    setNotes(state.notes);
    setUsableNotes(state.usableNotes);
    setTemporaryIds(state.temporaryIds);
    setSync(state.sync);
    setTask(state.task);
  }
  useEffect(() => {
    void request("recover")
      .then(refresh)
      .catch(() => setMessage("Extension unavailable. Reload the side panel."));
    const receiveUpdate: Parameters<typeof browser.runtime.onMessage.addListener>[0] = (update, sender) => {
      if (sender.id !== browser.runtime.id || sender.tab || update?.channel !== "paperbridge-sync-update") return;
      if (update.memoryChanged === true) {
        stop.current = true;
        setConsent(false);
        modelOperation.current?.abort();
      }
      void refresh().catch(() => {});
    };
    browser.runtime.onMessage.addListener(receiveUpdate);
    return () => {
      modelOperation.current?.abort();
      browser.runtime.onMessage.removeListener(receiveUpdate);
    };
  }, []);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Operation failed.");
    } finally {
      setBusy(false);
    }
  }
  async function scan() {
    modelOperation.current?.abort();
    stop.current = true;
    setConsent(false);
    setSnapshot(undefined);
    await run(async () => {
      const result = await request<{ task: Task; snapshot: Snapshot }>(
        "scan",
      ).catch((error) => {
        if (error instanceof Error && /unavailable/i.test(error.message))
          throw new Error(
            "Page access unavailable. Open the form tab and click the PaperBridge toolbar icon (or Ctrl+Shift+Y), then scan again. Page access is separate from local AI availability.",
            { cause: error },
          );
        throw error;
      });
      setTask(result.task);
      setSnapshot(result.snapshot);
      setMessage(
        `Inspected ${result.snapshot.fields.length} fields on this page only. Later steps have not been checked.`,
      );
    });
  }
  async function continueTask() {
    if (!task || task.status === "cancelled") return;
    const original = task;
    modelOperation.current?.abort();
    stop.current = true;
    setConsent(false);
    setSnapshot(undefined);
    await run(async () => {
      const result = await request<{ task: Task; snapshot: Snapshot }>(
        "continue",
        { taskId: original.id, epoch: original.epoch },
      );
      setTask(result.task);
      setSnapshot(result.snapshot);
      setMessage(
        `Continued this task on page ${result.task.progress?.pageNumber ?? 1}. Rechecked ${result.snapshot.fields.length} fields. Review new suggestions and authorize this page separately. Later pages remain uninspected.`,
      );
    });
    // Continue revokes the old epoch before permission/origin checks, including
    // failures. Keep the UI synchronized so returning to the original tab can retry.
    await refresh().catch(() => undefined);
  }
  async function apply() {
    if (!task || !consent) return;
    const original = task;
    stop.current = false;
    await run(async () => {
      const authorized = await request<Task>("authorize", {
        taskId: original.id,
        epoch: original.epoch,
      });
      setTask(authorized);
      let count = 0;
      for (const p of authorized.proposals) {
        if (stop.current) break;
        await request("apply", {
          taskId: authorized.id,
          epoch: authorized.epoch,
          fieldId: p.fieldId,
        });
        count++;
      }
      if (!stop.current) {
        setTask(
          await request<Task>("finish", {
            taskId: authorized.id,
            epoch: authorized.epoch,
          }),
        );
        setMessage(
          `${count} fields filled and read back. Review the website yourself before submitting.`,
        );
      }
    });
    await refresh().catch(() => undefined);
    setConsent(false);
  }
  async function pause() {
    modelOperation.current?.abort();
    stop.current = true;
    setConsent(false);
    await request<Task>("pause")
      .then(setTask)
      .then(() =>
        setMessage(
          "Paused. Use Continue on current page to rescan this task; old suggestions are invalid.",
        ),
      )
      .catch(() => setMessage("No active task."));
  }
  async function saveFact() {
    if (!value.trim()) return;
    await run(async () => {
      const id = crypto.randomUUID();
      const fact: Fact = {
        id,
        key,
        value: value.trim(),
        subject,
        confirmed: true,
        conflict: false,
        sensitive: false,
        context: "general",
        validUntil: "",
        source: {
          id,
          label: "Entered and confirmed by you",
          revision: 1,
          available: true,
        },
      };
      const note: Memory = {
        schemaVersion: 1,
        id,
        revision: 0,
        markdown: "",
        facts: [fact],
        deleted: false,
        updatedAt: new Date().toISOString(),
      };
      await request("save", { note, expected: 0, temporary });
      await refresh();
      setMessage(
        temporary
          ? "Kept only for this task. Use Continue on current page to use it. Closing the panel or worker clears it."
          : "Saved locally. Rescan before filling.",
      );
      setValue("");
      setConsent(false);
    });
  }
  const filtered = notes.filter((n) =>
    n.facts.some((f) =>
      `${f.key} ${f.value} ${f.source.label}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    ),
  );
  const canPreview =
    task?.status === "preview" &&
    snapshot?.pageId === task.pageId &&
    (task.progress?.current.inspected ?? true);
  const progress = task?.progress;
  const readiness = progress ? [
    ...progress.history.map((page) => ({ ...page, current: false })),
    { pageNumber: progress.pageNumber, readiness: progress.current.readiness, current: progress.current.inspected },
  ].sort((a, b) => a.pageNumber - b.pageNumber) : [];
  const [statusQuestion] = publicCatalog;
  const statusLookup = `${browser.runtime.getURL("/public-lookup.html")}?question=${encodeURIComponent(statusQuestion.id)}`;
  return (
    <main>
      <header>
        <span className="mark">P</span>
        <div>
          <h1>PaperBridge</h1>
          <p>Personal facts. Your control.</p>
        </div>
        <span className="badge">LOCAL</span>
      </header>
      <nav aria-label="Workspace">
        {["Task", "Memory", "Settings"].map((v) => (
          <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>
            {v}
          </button>
        ))}
      </nav>
      <a
        href={browser.runtime.getURL("/public-lookup.html")}
        target="_blank"
        rel="noreferrer"
      >
        Public lookup
      </a>
      {__PB008_HUB_ORIGIN__ && <HubDiagnostic origin={__PB008_HUB_ORIGIN__} />}
      <p className="notice" role="status" aria-live="polite">
        {message}
      </p>
      {modelRunning && (
        <div className="next-step">
          <p>
            AI is optional. Stop waiting to return to the basic path: review
            existing matches, add missing information, and fill after your
            approval.
          </p>
          <button
            onClick={() => {
              setConsent(false);
              modelOperation.current?.abort();
            }}
          >
            Stop waiting for local AI
          </button>
        </div>
      )}
      {view === "Task" && (
        <>
          <h2>Work on this page</h2>
          <ol className="workflow" aria-label="Steps to finish your form">
            <li>Scan the current form.</li>
            <li>Add any missing information.</li>
            <li>Review, approve and fill.</li>
          </ol>
          {!notes.length && (
            <p className="next-step">
              No facts saved yet. Scan to see what is needed, or add
              information.
            </p>
          )}
          <button onClick={() => setView("Memory")}>Add information</button>
          <button onClick={() => setView("PDF")}>Fill a PDF</button>
          <button
            className={
              !task || task.status === "cancelled" ? "primary" : undefined
            }
            disabled={busy}
            onClick={scan}
          >
            Scan current page
          </button>
          <p className="muted">
            Scan starts a new task and clears task-only information and previous
            progress. Continue keeps this task.
          </p>
          {task && task.status !== "cancelled" && (
            <button className="primary" disabled={busy} onClick={continueTask}>
              Continue on current page
            </button>
          )}
          <p className="muted">
            {hasConfig()
              ? "AI is optional. Basic matching and approved filling work without it."
              : "AI is unavailable here. You can still add information, review matches and fill."}
          </p>
          <details>
            <summary>Page access and finishing your form</summary>
            <p>
              Open the form tab and click the PaperBridge toolbar icon (or
              Ctrl+Shift+Y) to grant access to that page. This does not require
              AI, Hub or profile setup.
            </p>
            <p>
              For another step, navigate manually in the same tab and website,
              then use Continue on current page. Check the website and submit
              there yourself. Undo last fill restores unchanged fields where
              safe.
            </p>
          </details>
          {task && (
            <>
              <div className="summary">
                <strong>
                  {task.progress?.current.pendingCount ?? task.proposals.length}{" "}
                  suggestions
                </strong>
                <span>
                  {task.status === "done" ? "Page fill finished" : task.status}
                </span>
              </div>
              <p className="origin">Target: {new URL(task.url).origin}</p>
              {canPreview && !task.proposals.length && (
                <p className="next-step">
                  No ready-to-fill suggestions yet. Add the missing information,
                  then use Continue on current page to recheck. You can also
                  complete unmatched fields yourself on the website.
                </p>
              )}
              {task.progress && (
                <section aria-label="Task progress">
                  <h3>Application readiness</h3>
                  <ul>
                    {readiness.map((page) => (
                      <li key={page.pageNumber}>
                        <strong>Page {page.pageNumber}</strong> {page.current ? "· Current inspection" : "· Last recorded inspection"}
                        {page.readiness ? (
                          <>
                            <div>已填 {page.readiness.filled} · 待补 {page.readiness.missing} · 待查 {page.readiness.lookup}</div>
                            {page.readiness.lookup > 0 && (
                              <a href={statusLookup} target="_blank" rel="noreferrer">Look up current student status</a>
                            )}
                          </>
                        ) : <div>Rescan this page to see its readiness.</div>}
                      </li>
                    ))}
                  </ul>
                  {readiness.some((page) => (page.readiness?.lookup ?? 0) > 0) && (
                    <FormKnowledge notes={usableNotes} fromTask />
                  )}
                  <h3>Page {task.progress.pageNumber}: last inspection</h3>
                  {!task.progress.current.inspected && (
                    <p className="warning">
                      This page needs a fresh scan. Continue on current page
                      before approving anything.
                    </p>
                  )}
                  <ul>
                    <li>
                      Filled in this pass and read back:{" "}
                      {task.progress.current.appliedFieldIds.length}
                    </li>
                    <li>
                      Needs confirmation: {task.progress.current.pendingCount}
                    </li>
                    <li>
                      Missing information: {task.progress.current.missingCount}
                    </li>
                    <li>
                      Preserved existing or user-edited fields:{" "}
                      {task.progress.current.preservedCount}
                    </li>
                    <li>
                      Not inspected: later pages and any newly revealed fields
                    </li>
                  </ul>
                  <p>
                    Rechecking starts a new pass: existing values are counted as
                    preserved. Your last fill can still be undone where safe.
                  </p>
                  {!!task.progress.history.length && (
                    <details>
                      <summary>
                        Earlier page inspections ({task.progress.history.length}
                        )
                      </summary>
                      <p>
                        Historical readback only. Returning to a page requires a
                        new scan; these counts do not prove its current values.
                      </p>
                      <ol>
                        {task.progress.history.map((page) => (
                          <li key={page.pageNumber}>
                            Page {page.pageNumber}: {page.filledCount} filled
                            and read back; {page.pendingCount} awaiting
                            confirmation; {page.missingCount} missing;{" "}
                            {page.preservedCount} preserved.
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                  <p>
                    This page's progress does not mean the whole application is
                    complete. Navigate and submit on the website yourself.
                  </p>
                </section>
              )}
              {snapshot?.warnings.map((w) => (
                <p className="warning" key={w}>
                  {w}
                </p>
              ))}
              <ol className="suggestions">
                {task.proposals.map((p) => {
                  const fact = notes
                    .find((n) => n.id === p.noteId)
                    ?.facts.find((f) => f.id === p.factId);
                  return (
                    <li key={p.fieldId}>
                      <strong>
                        {snapshot?.fields.find((f) => f.id === p.fieldId)
                          ?.label ?? fact?.key}
                      </strong>
                      <div>{p.value}</div>
                      <small>
                        Source: {fact?.source.label ?? "Unavailable"}
                      </small>
                    </li>
                  );
                })}
              </ol>
              {task.missing.length > 0 && (
                <details open>
                  <summary>
                    Needs your attention ({task.missing.length})
                  </summary>
                  <ul>
                    {task.missing.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </details>
              )}
              <button
                disabled={busy || !hasConfig() || !canPreview}
                onClick={() =>
                  run(async () => {
                    const input = await request<{
                      task: Task;
                      snapshot: Snapshot;
                      notes: Memory[];
                    }>("model-input");
                    const mappings = await withModel((signal) =>
                      infer(
                        input.snapshot,
                        input.notes,
                        showModelStatus,
                        signal,
                      ),
                    );
                    setTask(
                      await request("model-plan", {
                        taskId: input.task.id,
                        epoch: input.task.epoch,
                        mappings,
                        snapshotToken: JSON.stringify(input.snapshot),
                      }),
                    );
                    setConsent(false);
                    setMessage("On-device suggestions ready for review.");
                  })
                }
              >
                Resolve ambiguous fields with local AI
              </button>
              <label className="consent">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={busy || !canPreview}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                I authorize these values to be shared with this website. It may
                read them immediately, before Submit.
              </label>
              <button
                className="primary"
                disabled={
                  busy || !consent || !task.proposals.length || !canPreview
                }
                onClick={apply}
              >
                Fill approved fields
              </button>
              <div className="actions">
                <button onClick={pause}>Pause</button>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const r = await request<{
                        restored: number;
                        skipped: number;
                        error?: string;
                      }>("undo");
                      if (r.error)
                        throw new Error("Page changed. Undo unavailable.");
                      await refresh();
                      setConsent(false);
                      setMessage(
                        `Restored ${r.restored}; skipped ${r.skipped} changed fields. This cannot retract data already read by the website.`,
                      );
                    })
                  }
                >
                  Undo last fill
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      setTask(await request<Task>("cancel"));
                      setConsent(false);
                      setMessage("Cancelled.");
                    })
                  }
                >
                  Cancel
                </button>
              </div>
            </>
          )}
        </>
      )}
      {view === "Memory" && (
        <>
          <h2>Your local memory</h2>
          <ManualFindings revisionKey={JSON.stringify({ notes, temporaryIds, linked: sync?.notes, conflicts: sync?.conflicts })} />
          <ManualReview onRefresh={async () => { setConsent(false); await refresh(); }} />
          <div className="actions">
            <button onClick={() => setView("PDF")}>Fill a PDF</button>
            <button
              onClick={() => {
                quickFactInput.current?.scrollIntoView({ block: "center" });
                quickFactInput.current?.focus({ preventScroll: true });
              }}
            >
              Add a fact
            </button>
            <button onClick={() => setView("Task")}>Back to task</button>
          </div>
          <p>
            Enter one fact quickly, or import below. After saving, return to
            Task and recheck before filling.
          </p>
          <DocumentImport
            notes={notes}
            onSaved={async () => {
              await refresh();
              setConsent(false);
            }}
            canUseTemporary={
              !!task && !["cancelled", "done"].includes(task.status)
            }
          />
          <FormKnowledge notes={usableNotes} />
          <p>
            Only confirmed, current, non-sensitive facts about you are eligible.
            Conflicting facts require review.
          </p>
          <label>
            Search facts or sources
            <input value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          {filtered.map((n) => (
            <article key={n.id}>
              {n.facts.map((f) => (
                <div key={f.id}>
                  <strong>{f.key}</strong>
                  <p>{f.value}</p>
                  <small>
                    {f.subject} · {f.source.label}
                  </small>
                  {f.key === "status" && (f.context === admissionsStatus || f.validUntil) && (
                    <p>{f.context === admissionsStatus ? "Demo admissions application" : "General"}{f.validUntil && ` · Valid through ${f.validUntil}`}</p>
                  )}
                  <label>
                    Edit value
                    <input
                      aria-label={`Edit ${f.key}`}
                      key={n.revision}
                      defaultValue={f.value}
                      onBlur={(e) => {
                        if (e.target.value !== f.value)
                          void run(async () => {
                            await request("save", {
                              note: {
                                ...n,
                                facts: n.facts.map((x) =>
                                  x.id === f.id
                                    ? { ...x, value: e.target.value, ...(x.key === "status" && {
                                      source: { ...x.source, revision: x.source.revision + 1 },
                                    }) }
                                    : x,
                                ),
                              },
                              expected: n.revision,
                            });
                            await refresh();
                            setConsent(false);
                            setMessage("Updated. Previous plans invalidated.");
                          });
                      }}
                    />
                  </label>
                </div>
              ))}
              {hubBuild && sync && !temporaryIds.includes(n.id) && (
                <HubMemory note={n} sync={sync} busy={busy} onApprove={(connectionId) => {
                  void run(async () => {
                    await request("hub-approve", { connectionId, noteId: n.id, revision: n.revision });
                    await refresh();
                  });
                }} />
              )}
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await request("forget", { id: n.id, revision: n.revision });
                    await refresh();
                    setConsent(false);
                    setMessage(
                      sync?.notes[n.id]?.approved
                        ? "Deleted locally. Hub deletion is queued."
                        : "Deleted locally.",
                    );
                  })
                }
              >
                Forget this note
              </button>
            </article>
          ))}
          {hubBuild && sync?.conflicts.filter((conflict) => !notes.some((note) => note.id === conflict.noteId)).map((conflict) =>
            <HubConflict key={JSON.stringify([conflict.connectionId, conflict.noteId])} conflict={conflict}
              canReview={sync?.connection?.connectionId === conflict.connectionId && sync.connection.status === "active"} />
          )}
          {hubBuild && sync?.tombstones?.map((entry) => (
            <HubConflict key={JSON.stringify([entry.connectionId, entry.noteId])}
              conflict={{ ...entry, reason: "remote-edit" }} canReview tombstone />
          ))}
          <h3>Add a confirmed fact</h3>
          <label>
            Field
            <select
              aria-label="Field"
              value={key}
              onChange={(e) => setKey(e.target.value as Fact["key"])}
            >
              {[
                "name",
                "email",
                "school",
                "major",
                "enrollmentDate",
                "status",
              ].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Value
            <input
              ref={quickFactInput}
              value={value}
              maxLength={2000}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <label>
            Whose information?
            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value as Fact["subject"])}
            >
              <option value="self">Me</option>
              <option value="other">Someone else</option>
              <option value="example">Example only</option>
            </select>
          </label>
          <label className="consent">
            <input
              type="checkbox"
              checked={temporary}
              onChange={(e) => setTemporary(e.target.checked)}
            />
            Only this task (scan first; cleared on restart or cancellation)
          </label>
          <button disabled={busy} onClick={saveFact}>
            {temporary ? "Confirm for this task" : "Confirm and remember"}
          </button>
          <details>
            <summary>Synthetic demonstration data</summary>
            <p>
              Fictional Alex Example. Use only on the local demo, never real
              application sites.
            </p>
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await request("save", {
                    note: demoMemory,
                    expected:
                      notes.find((n) => n.id === demoMemory.id)?.revision ?? 0,
                  });
                  await refresh();
                  setMessage(
                    "Synthetic demo facts saved. Current status is deliberately missing.",
                  );
                })
              }
            >
              Load synthetic demo facts
            </button>
          </details>
        </>
      )}
      {view === "PDF" && (
        <>
          <button onClick={() => setView("Task")}>Back to task</button>
          <FillablePdf notes={usableNotes} onRefresh={refresh} />
        </>
      )}
      {view === "Settings" && (
        <>
          <h2>Settings & boundaries</h2>
          <button
            disabled={busy || !hasConfig()}
            onClick={() =>
              run(async () => {
                setModelReady(false);
                await withModel((signal) =>
                  prepareLocalModel(showModelStatus, signal),
                );
              })
            }
          >
            Prepare local model
          </button>
          {localDebugBuild && (
            <>
              <p>
                Development App Check build. Keep this build and its debug token
                private.
              </p>
              <button
                disabled={busy || !hasConfig()}
                onClick={() =>
                  run(async () => {
                    await requireLocalApp();
                    setMessage(
                      "App Check token obtained. Local model inference is not yet verified.",
                    );
                  })
                }
              >
                Check M1 App Check
              </button>
            </>
          )}
          <p>
            Private inference: ONLY_ON_DEVICE. No cloud fallback. No automatic
            submission, payment, signature or file upload.
          </p>
          <p>
            Model:{" "}
            {hasConfig()
              ? modelReady
                ? "initialized this session; inference requires separate verification"
                : "configured, not yet verified"
              : "unavailable — Firebase / App Check configuration missing"}
          </p>
          <p>
            Memory is stored in this extension’s IndexedDB.
          </p>
          {hubBuild && <HubSettings sync={sync} onRefresh={refresh} />}
          <p>
            Clear removes local memory and tasks and turns off Hub sync. Copies
            already sent to the Hub, other devices or websites remain there.
          </p>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                await request("erase");
                await refresh();
                setConsent(false);
                setMessage("Local memory and tasks cleared.");
              })
            }
          >
            Clear all local memory
          </button>
        </>
      )}
      <footer>
        Review your answers. Submit on the original website yourself.
      </footer>
    </main>
  );
}
