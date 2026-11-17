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
import { FormKnowledge } from "./FormKnowledge";
import "./style.css";

declare const __PB008_HUB_ORIGIN__: string;

export function App() {
  const [view, setView] = useState("Task");
  const [notes, setNotes] = useState<Memory[]>([]);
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
    } finally {
      modelOperation.current = null;
      setModelRunning(false);
    }
  }
  async function refresh() {
    const state = await request<{ notes: Memory[]; task?: Task }>("state");
    setNotes(state.notes);
    setTask(state.task);
  }
  useEffect(() => {
    void request("recover")
      .then(refresh)
      .catch(() => setMessage("Extension unavailable. Reload the side panel."));
    return () => modelOperation.current?.abort();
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
      const result = await request<{ task: Task; snapshot: Snapshot }>("scan");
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
        <button onClick={() => modelOperation.current?.abort()}>
          Stop waiting for local AI
        </button>
      )}
      {view === "Task" && (
        <>
          <h2>Work on this page</h2>
          <p>
            Read only the current form after you start. No Hub or profile setup
            required.
          </p>
          <button className="primary" disabled={busy} onClick={scan}>
            Scan current page
          </button>
          <p className="muted">
            Scan starts a new task. To keep the current task, navigate manually
            in the same tab and website, then continue below.
          </p>
          {task && task.status !== "cancelled" && (
            <button disabled={busy} onClick={continueTask}>
              Continue on current page
            </button>
          )}
          <p className="muted">
            {hasConfig()
              ? "Local AI configured · availability checked on request"
              : "Firebase 尚未配置 · Local AI unavailable. Deterministic matching is available."}
          </p>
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
              {task.progress && (
                <section aria-label="Task progress">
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
          <FormKnowledge notes={notes} />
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
                  <label>
                    Edit value
                    <input
                      aria-label={`Edit ${f.key}`}
                      defaultValue={f.value}
                      onBlur={(e) => {
                        if (e.target.value !== f.value)
                          void run(async () => {
                            await request("save", {
                              note: {
                                ...n,
                                facts: n.facts.map((x) =>
                                  x.id === f.id
                                    ? { ...x, value: e.target.value }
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
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await request("forget", { id: n.id, revision: n.revision });
                    await refresh();
                    setConsent(false);
                    setMessage(
                      "Deleted locally. Any offline copies on other devices are unaffected.",
                    );
                  })
                }
              >
                Forget this note
              </button>
            </article>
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
            Memory is stored in this extension’s IndexedDB, not Chrome Sync. Hub
            synchronization is not connected.
          </p>
          <p>
            Clear removes local memory and tasks. It cannot erase copies on
            offline devices or information already disclosed to websites.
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
