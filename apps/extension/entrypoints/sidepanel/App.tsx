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

const factLabels: Record<Fact["key"], string> = {
  name: "Full name",
  email: "Email address",
  school: "School or university",
  major: "Field of study",
  enrollmentDate: "Enrollment date",
  status: "Enrollment status",
};

export function App() {
  const [view, setView] = useState("Task");
  const [notes, setNotes] = useState<Memory[]>([]);
  const [usableNotes, setUsableNotes] = useState<Memory[]>([]);
  const [temporaryIds, setTemporaryIds] = useState<string[]>([]);
  const [sync, setSync] = useState<SyncStatus>();
  const hubBuild = browser.runtime.getManifest().optional_host_permissions?.includes("https://*/*");
  const [task, setTask] = useState<Task>();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [selection, setSelection] = useState<{ taskId: string; epoch: number; skipped: string[] }>();
  const [search, setSearch] = useState("");
  const [key, setKey] = useState<Fact["key"]>("name");
  const [value, setValue] = useState("");
  const [subject, setSubject] = useState<Fact["subject"]>("self");
  const [temporary, setTemporary] = useState(false);
  const [edits, setEdits] = useState<Record<string, { value: string; revision: number }>>({});
  const [forgettingId, setForgettingId] = useState<string>();
  const [confirmErase, setConfirmErase] = useState(false);
  const focusQuickFact = useRef(false);
  const focusTaskHeading = useRef(false);
  const quickFactInput = useRef<HTMLInputElement>(null);
  const taskHeading = useRef<HTMLHeadingElement>(null);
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
  function addInformation() {
    focusQuickFact.current = true;
    setView("Memory");
  }
  function returnToTask() {
    focusTaskHeading.current = true;
    setView("Task");
  }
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
      if (result.task.proposals.length) focusTaskHeading.current = true;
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
      if (result.task.proposals.length) focusTaskHeading.current = true;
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
    if (!task || !consent || !selectedFieldIds.length) return;
    const original = task;
    stop.current = false;
    await run(async () => {
      const authorized = await request<Task>("authorize", {
        taskId: original.id,
        epoch: original.epoch,
        fieldIds: selectedFieldIds,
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
          `${count} ${count === 1 ? "field" : "fields"} filled and read back. Review the website yourself before submitting.`,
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
    if (!value.trim() || (temporary && !canUseTemporary)) return;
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
          : task && task.status !== "cancelled"
            ? "Saved on this device. Go back to your form and recheck it to use this detail."
            : "Saved on this device. Open a form and scan it to use this detail.",
      );
      setValue("");
      setConsent(false);
    });
  }
  function discardEdit(draftKey: string) {
    setEdits((current) => {
      const next = { ...current };
      delete next[draftKey];
      return next;
    });
  }
  async function saveEdit(note: Memory, fact: Fact) {
    const draftKey = JSON.stringify([note.id, fact.id]);
    const draft = edits[draftKey];
    if (!draft?.value.trim() || draft.value.trim() === fact.value) return;
    await run(async () => {
      if (draft.revision !== note.revision) {
        throw new Error("This detail changed since you started editing. Cancel this edit and start again from the saved value.");
      }
      await request("save", {
        note: {
          ...note,
          facts: note.facts.map((item) => item.id !== fact.id ? item : {
            ...item,
            value: draft.value.trim(),
            source: {
              id: crypto.randomUUID(),
              label: "Edited by you",
              revision: item.source.revision + 1,
              available: true,
            },
          }),
        },
        expected: draft.revision,
      });
      discardEdit(draftKey);
      setConsent(false);
      await refresh();
      setMessage("Updated on this device. Recheck the form before using this detail.");
    });
  }
  const filtered = notes.filter((n) =>
    n.facts.some((f) =>
      `${f.key} ${factLabels[f.key]} ${f.value} ${f.source.label}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    ),
  );
  const canPreview =
    task?.status === "preview" &&
    snapshot?.pageId === task.pageId &&
    (task.progress?.current.inspected ?? true);
  const canUseTemporary = !!task && !["cancelled", "done"].includes(task.status);
  const skippedFieldIds = selection && selection.taskId === task?.id && selection.epoch === task.epoch
    ? selection.skipped
    : [];
  const selectedFieldIds = task?.proposals.map((proposal) => proposal.fieldId)
    .filter((fieldId) => !skippedFieldIds.includes(fieldId)) ?? [];
  const progress = task?.progress;
  const readiness = progress ? [
    ...progress.history.map((page) => ({ ...page, current: false })),
    { pageNumber: progress.pageNumber, readiness: progress.current.readiness, current: progress.current.inspected },
  ].sort((a, b) => a.pageNumber - b.pageNumber) : [];
  const [statusQuestion] = publicCatalog;
  const statusLookup = `${browser.runtime.getURL("/public-lookup.html")}?question=${encodeURIComponent(statusQuestion.id)}`;
  const suggestionCount = progress?.current.pendingCount ?? task?.proposals.length ?? 0;
  const reviewing = canPreview && !!task?.proposals.length;
  useEffect(() => {
    if (view === "Memory" && focusQuickFact.current) {
      focusQuickFact.current = false;
      quickFactInput.current?.focus();
    }
    if (view === "Task" && focusTaskHeading.current) {
      focusTaskHeading.current = false;
      taskHeading.current?.focus();
    }
  }, [view, reviewing]);
  const taskActions = (
    <div className="task-actions">
          {task && task.status !== "cancelled" && (
            <button className={reviewing ? undefined : "primary"} disabled={busy} onClick={continueTask}>
              Continue on current page
            </button>
          )}
          <button
            className={
              !task || task.status === "cancelled" ? "primary" : undefined
            }
            disabled={busy}
            onClick={scan}
          >
            Scan current page
          </button>
          {task && task.status !== "cancelled" && (
            <p className="muted">A new scan clears this task’s progress and task-only details.</p>
          )}
          <div className="actions task-tools">
            <button onClick={addInformation}>Add information</button>
            <button onClick={() => setView("PDF")}>Fill a PDF</button>
            <a href={browser.runtime.getURL("/public-lookup.html")} target="_blank" rel="noreferrer">Public lookup</a>
          </div>
          {!notes.length && <p className="muted">No facts saved yet. Add details by typing or importing a document in Memory.</p>}
    </div>
  );
  return (
    <main>
      <header>
        <span className="mark">P</span>
        <div>
          <h1>PaperBridge</h1>
          <p>Review and reuse your details on forms.</p>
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
          <h2 ref={taskHeading} tabIndex={-1}>{reviewing ? "Review suggested details" : "Work on this page"}</h2>
          {!task && (
            <p>Scan a form to see what it needs. Review the suggestions and choose what goes into the form.</p>
          )}
          {!reviewing && taskActions}
          {task && (
            <>
              <div className="summary">
                <strong>
                  {suggestionCount} {suggestionCount === 1 ? "suggestion" : "suggestions"}
                </strong>
                <span>
                  {task.status === "done" ? "Page fill finished" : task.status === "preview" ? "Ready to review" : task.status}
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
              {snapshot?.warnings.map((w) => (
                <p className="warning" key={w}>
                  {w}
                </p>
              ))}
              {canPreview && !!task.proposals.length && (
                <p className="selection-summary" aria-live="polite">
                  {selectedFieldIds.length} of {task.proposals.length} fields selected. Uncheck any detail you want to skip.
                </p>
              )}
              <ol className="suggestions">
                {task.proposals.map((p) => {
                  const fact = usableNotes
                    .find((n) => n.id === p.noteId)
                    ?.facts.find((f) => f.id === p.factId);
                  const field = snapshot?.fields.find((item) => item.id === p.fieldId);
                  const label = field?.label ?? (fact ? factLabels[fact.key] : "Field");
                  const displayValue = field?.options.find((option) => option.value === p.value)?.label ?? p.value;
                  return (
                    <li key={p.fieldId}>
                      <label className="proposal-choice">
                        {canPreview && (
                          <input
                            type="checkbox"
                            aria-label={`Include ${label}`}
                            checked={!skippedFieldIds.includes(p.fieldId)}
                            disabled={busy}
                            onChange={(event) => {
                              const checked = event.target.checked;
                              setSelection({ taskId: task.id, epoch: task.epoch, skipped: checked
                                ? skippedFieldIds.filter((id) => id !== p.fieldId)
                                : [...skippedFieldIds, p.fieldId],
                              });
                              setConsent(false);
                            }}
                          />
                        )}
                        <span>
                          <strong>{label}</strong>
                          <span className="proposal-value">{displayValue}</span>
                          <small>Source: {fact?.source.label ?? "Unavailable"}</small>
                        </span>
                      </label>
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
                    const next = await request<Task>("model-plan", {
                        taskId: input.task.id,
                        epoch: input.task.epoch,
                        mappings,
                        snapshotToken: JSON.stringify(input.snapshot),
                      });
                    const added = next.proposals.filter((proposal) =>
                      !input.task.proposals.some((prior) => prior.fieldId === proposal.fieldId),
                    ).length;
                    setTask(next);
                    setConsent(false);
                    setMessage(added
                      ? `${added} new on-device ${added === 1 ? "suggestion is" : "suggestions are"} ready for review.`
                      : "Local AI added no new fields. Review the current suggestions or fill the remaining fields yourself.");
                  })
                }
              >
                Resolve ambiguous fields with local AI
              </button>
              <label className="consent">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={busy || !canPreview || !selectedFieldIds.length}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                I authorize these values to be shared with this website. It may
                read them immediately, before Submit.
              </label>
              <button
                className="primary"
                disabled={
                  busy || !consent || !selectedFieldIds.length || !canPreview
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
              {reviewing && taskActions}
              {task.progress && (
                <section aria-label="Task progress">
                  <h3>Application readiness</h3>
                  <ul>
                    {readiness.map((page) => (
                      <li key={page.pageNumber}>
                        <strong>Page {page.pageNumber}</strong> {page.current ? "· Current inspection" : "· Last recorded inspection"}
                        {page.readiness ? (
                          <>
                            <div>{page.readiness.filled} filled · {page.readiness.missing} still blank · {page.readiness.lookup} to look up</div>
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
            </>
          )}
          <details>
            <summary>Page access and finishing your form</summary>
            <p>
              {hasConfig()
                ? "AI is optional. Basic matching and approved filling work without it."
                : "AI is unavailable here. You can still add information, review matches and fill."}
            </p>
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
        </>
      )}
      {view === "Memory" && (
        <>
          <h2>Your local memory</h2>
          <p>Save details you can check and reuse. Add one by hand, or import a document and review its sources.</p>
          <div className="actions task-tools">
            <button onClick={() => setView("PDF")}>Fill a PDF</button>
            <button
              onClick={() => {
                quickFactInput.current?.scrollIntoView({ block: "center" });
                quickFactInput.current?.focus({ preventScroll: true });
              }}
            >
              Add a fact
            </button>
            <a href="#document-import-heading">Import a document</a>
            <button onClick={returnToTask}>Back to task</button>
          </div>
          <form className="fact-entry" onSubmit={(event) => {
            event.preventDefault();
            void saveFact();
          }}>
            <h3>Add a confirmed fact</h3>
            <label>
              Field
              <select aria-label="Field" name="fact-field" value={key} onChange={(event) => setKey(event.target.value as Fact["key"])}>
                {(Object.keys(factLabels) as Fact["key"][]).map((field) => (
                  <option key={field} value={field}>{factLabels[field]}</option>
                ))}
              </select>
            </label>
            <label>
              Value
              <input
                name="fact-value"
                ref={quickFactInput}
                autoComplete="off"
                spellCheck={key !== "email"}
                type={key === "email" ? "email" : key === "enrollmentDate" ? "date" : "text"}
                value={value}
                maxLength={2000}
                required
                onChange={(event) => setValue(event.target.value)}
              />
            </label>
            <label>
              Whose information?
              <select name="fact-subject" value={subject} onChange={(event) => setSubject(event.target.value as Fact["subject"])}>
                <option value="self">Me</option>
                <option value="other">Someone else</option>
                <option value="example">Example only</option>
              </select>
            </label>
            <label className="consent">
              <input
                type="checkbox"
                checked={temporary}
                disabled={!canUseTemporary && !temporary}
                onChange={(event) => setTemporary(event.target.checked)}
              />
              Only this task
            </label>
            {!canUseTemporary && <p className="muted">Scan a form first to keep details for one task only.</p>}
            <button type="submit" disabled={busy || !value.trim() || (temporary && !canUseTemporary)}>
              {temporary ? "Confirm for this task" : "Confirm and remember"}
            </button>
          </form>
          <DocumentImport
            notes={notes}
            onSaved={async () => {
              await refresh();
              setConsent(false);
            }}
            canUseTemporary={canUseTemporary}
          />
          <h3>Saved details</h3>
          <p>
            Only confirmed, current, non-sensitive facts about you are eligible.
            Conflicting facts require review.
          </p>
          <label>
            Search facts or sources
            <input type="search" name="facts-search" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          {!filtered.length && <p className="muted">{search ? "No details match this search." : "No details saved yet."}</p>}
          {filtered.map((n) => (
            <article key={n.id}>
              {n.facts.map((f) => {
                const draftKey = JSON.stringify([n.id, f.id]);
                const draft = edits[draftKey];
                return (
                <div key={f.id}>
                  <strong>{factLabels[f.key]}</strong>
                  <p>{f.value}</p>
                  <small>
                    {temporaryIds.includes(n.id) ? "This task only" : "Saved on this device"}
                    {f.subject !== "self" && (f.subject === "other" ? " · Someone else" : " · Example only")}
                  </small>
                  <p className="fact-source"><strong>Source</strong> {f.source.label}</p>
                  {f.key === "status" && (f.context === admissionsStatus || f.validUntil) && (
                    <p>{f.context === admissionsStatus ? "Demo admissions application" : "General"}{f.validUntil && ` · Valid through ${f.validUntil}`}</p>
                  )}
                  <label>
                    Edit {factLabels[f.key].toLowerCase()}
                    <input
                      aria-label={`Edit ${f.key}`}
                      name={`edit-${f.key}`}
                      maxLength={2000}
                      autoComplete="off"
                      value={draft?.value ?? f.value}
                      onChange={(e) => {
                        const next = e.target.value;
                        if (next === f.value) discardEdit(draftKey);
                        else setEdits((current) => ({
                          ...current,
                          [draftKey]: { value: next, revision: current[draftKey]?.revision ?? n.revision },
                        }));
                      }}
                    />
                  </label>
                  {draft && (
                    <div className="actions">
                      <button disabled={busy || !draft.value.trim() || draft.value.trim() === f.value}
                        aria-label={`Save changes to ${factLabels[f.key].toLowerCase()}`} onClick={() => void saveEdit(n, f)}>
                        Save changes
                      </button>
                      <button onClick={() => discardEdit(draftKey)}>Cancel edit</button>
                    </div>
                  )}
                </div>
                );
              })}
              {hubBuild && sync && !temporaryIds.includes(n.id) && (
                <HubMemory note={n} sync={sync} busy={busy} onApprove={(connectionId) => {
                  void run(async () => {
                    await request("hub-approve", { connectionId, noteId: n.id, revision: n.revision });
                    await refresh();
                  });
                }} />
              )}
              {forgettingId === n.id ? (
                <div className="next-step" role="group" aria-label="Confirm forgetting this note">
                  <p>Remove {n.facts.length === 1 ? "this detail" : `all ${n.facts.length} details in this note`} from Memory?{sync?.notes[n.id]?.approved ? " A deletion will also be queued for your Hub." : ""}</p>
                  <div className="actions">
                    <button disabled={busy} onClick={() => run(async () => {
                      await request("forget", { id: n.id, revision: n.revision });
                      setForgettingId(undefined);
                      n.facts.forEach((fact) => discardEdit(JSON.stringify([n.id, fact.id])));
                      setConsent(false);
                      await refresh();
                      setMessage(sync?.notes[n.id]?.approved ? "Deleted locally. Hub deletion is queued." : "Deleted locally.");
                    })}>Delete note</button>
                    <button onClick={() => setForgettingId(undefined)}>Keep note</button>
                  </div>
                </div>
              ) : <button disabled={busy} onClick={() => setForgettingId(n.id)}>Forget this note</button>}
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
          <ManualFindings revisionKey={JSON.stringify({ notes, temporaryIds, linked: sync?.notes, conflicts: sync?.conflicts })} />
          <ManualReview onRefresh={async () => { setConsent(false); await refresh(); }} />
          <FormKnowledge notes={usableNotes} />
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
          <button onClick={returnToTask}>Back to task</button>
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
          {confirmErase ? (
            <div className="next-step" role="group" aria-label="Confirm clearing local memory">
              <p>Clear all details and tasks from this device?</p>
              <div className="actions">
                <button disabled={busy} onClick={() => run(async () => {
                  await request("erase");
                  setConfirmErase(false);
                  setEdits({});
                  setForgettingId(undefined);
                  setConsent(false);
                  await refresh();
                  setMessage("Local memory and tasks cleared.");
                })}>Clear memory and tasks</button>
                <button onClick={() => setConfirmErase(false)}>Keep memory</button>
              </div>
            </div>
          ) : <button disabled={busy} onClick={() => setConfirmErase(true)}>Clear all local memory</button>}
        </>
      )}
      <footer>
        Review your answers. Submit on the original website yourself.
      </footer>
    </main>
  );
}
