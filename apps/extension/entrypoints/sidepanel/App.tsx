import type { ReactNode } from "react";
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

const workspaceTabs = [
  { id: "Task", label: "Fill" },
  { id: "Memory", label: "Saved info" },
] as const;

type Screen =
  | "Task"
  | "Memory"
  | "Settings"
  | "PDF"
  | "Source"
  | "Missing"
  | "Requirements"
  | "Progress"
  | "TaskActions"
  | "Add"
  | "AddEntry"
  | "Import"
  | "Entry"
  | "Manage"
  | "Dates"
  | "Duplicates"
  | "Rules"
  | "TaskRules"
  | "Demo"
  | "Sync"
  | "Automatic"
  | "Erase";

type Route = { screen: Screen; id?: string };
type PageCheck = { task: Task; snapshot: Snapshot; undoAvailable: boolean };

function PanelLink({
  children,
  detail,
  disabled,
  onClick,
  label,
}: {
  children: ReactNode;
  detail?: string;
  disabled?: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      className="panel-link"
      type="button"
      aria-label={label}
      aria-description={label ? detail : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <span>
        {children}
        {detail && <small>{detail}</small>}
      </span>
      <span className="chevron" aria-hidden="true" />
    </button>
  );
}

const factLabels: Record<Fact["key"], string> = {
  name: "Name",
  email: "Email",
  school: "School",
  major: "Major",
  enrollmentDate: "Enrollment date",
  status: "Current status",
};

export function App() {
  const [routes, setRoutes] = useState<Route[]>([{ screen: "Task" }]);
  const route = routes[routes.length - 1]!;
  const view = route.screen;
  const panel = useRef<HTMLElement>(null);
  const focusHeading = useRef(false);
  function open(screen: Screen, id?: string) {
    focusHeading.current = true;
    setRoutes((previous) => [...previous, { screen, id }]);
  }
  function goHome(screen: "Task" | "Memory" | "Settings", from?: Route) {
    focusHeading.current = true;
    setRoutes((previous) =>
      from && previous[previous.length - 1] !== from ? previous : [{ screen }],
    );
  }
  function back(from: Route) {
    focusHeading.current = true;
    setRoutes((previous) =>
      previous.length > 1 && previous[previous.length - 1] === from
        ? previous.slice(0, -1)
        : previous,
    );
  }
  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    window.scrollTo(0, 0);
    const heading = panel.current?.querySelector("h2");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }, [route]);
  const [notes, setNotes] = useState<Memory[]>([]);
  const [usableNotes, setUsableNotes] = useState<Memory[]>([]);
  const [temporaryIds, setTemporaryIds] = useState<string[]>([]);
  const [sync, setSync] = useState<SyncStatus>();
  const hubBuild = browser.runtime
    .getManifest()
    .optional_host_permissions?.includes("https://*/*");
  const [task, setTask] = useState<Task>();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [notice, setNotice] = useState<{ screen: Screen; text: string }>();
  const message = notice?.screen === view ? notice.text : "";
  function setMessage(text: string) {
    setNotice({ screen: view, text });
  }
  const [undoAvailable, setUndoAvailable] = useState(false);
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
      notes: Memory[];
      usableNotes: Memory[];
      temporaryIds: string[];
      sync: SyncStatus;
      task?: Task;
      undoAvailable: boolean;
    }>("state");
    setNotes(state.notes);
    setUsableNotes(state.usableNotes);
    setTemporaryIds(state.temporaryIds);
    setSync(state.sync);
    setTask(state.task);
    setUndoAvailable(state.undoAvailable);
  }
  useEffect(() => {
    void request("recover")
      .then(refresh)
      .catch(() => setMessage("Extension unavailable. Reload the side panel."));
    const receiveUpdate: Parameters<
      typeof browser.runtime.onMessage.addListener
    >[0] = (update, sender) => {
      if (
        sender.id !== browser.runtime.id ||
        sender.tab ||
        update?.channel !== "paperbridge-sync-update"
      )
        return;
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
    setMessage("Checking this page…");
    await run(async () => {
      const result = await request<PageCheck>("scan").catch((error) => {
        if (error instanceof Error && /unavailable/i.test(error.message))
          throw new Error(
            "Page access unavailable. Open the form, click the PaperBridge toolbar icon, then check again.",
            { cause: error },
          );
        throw error;
      });
      setTask(result.task);
      setSnapshot(result.snapshot);
      setUndoAvailable(result.undoAvailable);
      setMessage("");
      if (view !== "Task") goHome("Task", route);
    });
  }
  async function continueTask() {
    if (!task || task.status === "cancelled") return;
    const original = task;
    modelOperation.current?.abort();
    stop.current = true;
    setConsent(false);
    setSnapshot(undefined);
    setMessage("Checking this page…");
    await run(async () => {
      const result = await request<PageCheck>("continue", {
        taskId: original.id,
        epoch: original.epoch,
      });
      setTask(result.task);
      setSnapshot(result.snapshot);
      setUndoAvailable(result.undoAvailable);
      setMessage("");
    });
    // Continue revokes the old epoch before permission/origin checks, including
    // failures. Keep the UI synchronized so returning to the original tab can retry.
    await refresh().catch(() => undefined);
  }
  async function apply() {
    if (!task || !consent) return;
    const original = task;
    stop.current = false;
    setMessage("Filling approved values…");
    await run(async () => {
      const authorized = await request<Task>("authorize", {
        taskId: original.id,
        epoch: original.epoch,
      });
      setTask(authorized);
      for (const p of authorized.proposals) {
        if (stop.current) break;
        await request("apply", {
          taskId: authorized.id,
          epoch: authorized.epoch,
          fieldId: p.fieldId,
        });
      }
      if (!stop.current) {
        setTask(
          await request<Task>("finish", {
            taskId: authorized.id,
            epoch: authorized.epoch,
          }),
        );
        setMessage("");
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
      .then(() => {
        setNotice({
          screen: "Task",
          text: "Paused. Recheck the form to continue.",
        });
        goHome("Task", route);
      })
      .catch(() => setMessage("No active task."));
  }

  function undo() {
    void run(async () => {
      const result = await request<{
        restored: number;
        skipped: number;
        error?: string;
      }>("undo");
      if (result.error) {
        await refresh();
        throw new Error(
          "The page changed. Its last fill can no longer be undone.",
        );
      }
      await refresh();
      setConsent(false);
      setMessage(
        `Restored ${result.restored} ${result.restored === 1 ? "field" : "fields"}.` +
          (result.skipped
            ? ` Skipped ${result.skipped} changed ${result.skipped === 1 ? "field" : "fields"}.`
            : "") +
          " The website may already have read the filled values.",
      );
    });
  }

  function cancelTask() {
    void run(async () => {
      setTask(await request<Task>("cancel"));
      setConsent(false);
      setUndoAvailable(false);
      setNotice({ screen: "Task", text: "Task cancelled." });
      goHome("Task", route);
    });
  }

  function suggestWithModel() {
    void run(async () => {
      const input = await request<{
        task: Task;
        snapshot: Snapshot;
        notes: Memory[];
      }>("model-input");
      const mappings = await withModel((signal) =>
        infer(input.snapshot, input.notes, showModelStatus, signal),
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
      goHome("Task", route);
    });
  }

  async function saveFact() {
    if (
      !value.trim() ||
      (temporary && (!task || ["cancelled", "done"].includes(task.status)))
    )
      return;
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
      const taskOnly =
        temporary && !!task && !["cancelled", "done"].includes(task.status);
      await request("save", { note, expected: 0, temporary: taskOnly });
      await refresh();
      setMessage(
        taskOnly
          ? "Added to this task. Recheck the form to use it."
          : "Saved on this device.",
      );
      setValue("");
      setTemporary(false);
      setConsent(false);
    });
  }
  const query = search.trim().toLowerCase();
  const filtered = notes.flatMap((note) => {
    const matching = note.facts.find((fact) =>
      `${factLabels[fact.key]} ${fact.value} ${fact.source.label}`
        .toLowerCase()
        .includes(query),
    );
    return matching || !query ? [{ note, matching }] : [];
  });
  const canPreview =
    task?.status === "preview" &&
    snapshot?.pageId === task.pageId &&
    (task.progress?.current.inspected ?? true);
  const hasTask = task && task.status !== "cancelled";
  const readyToFill = !!(canPreview && task.proposals.length);
  const filledPage =
    task?.status === "done" && !!task.progress?.current.inspected;
  const progress = task?.progress;
  const current = progress?.current;
  const readiness = progress
    ? [
        ...progress.history.map((page) => ({ ...page, current: false })),
        {
          pageNumber: progress.pageNumber,
          readiness: progress.current.readiness,
          current: progress.current.inspected,
        },
      ].sort((a, b) => a.pageNumber - b.pageNumber)
    : [];
  const suggestions = (canPreview ? task.proposals : []).map((proposal) => {
    const fact = usableNotes
      .find((note) => note.id === proposal.noteId)
      ?.facts.find((item) => item.id === proposal.factId);
    const field = snapshot?.fields.find((item) => item.id === proposal.fieldId);
    return {
      id: proposal.fieldId,
      label: field?.label ?? (fact && factLabels[fact.key]) ?? "Form field",
      value:
        field?.options.find((option) => option.value === proposal.value)
          ?.label ?? proposal.value,
      fact,
      noteId: proposal.noteId,
    };
  });
  const selectedSource = suggestions.find(
    (suggestion) => suggestion.id === route.id,
  );
  const entry = notes.find((note) => note.id === route.id);
  const linked = routes.length > 1;
  const showRequirements = readiness.some(
    (page) => (page.readiness?.lookup ?? 0) > 0,
  );
  const [statusQuestion] = publicCatalog;
  const statusLookup = `${browser.runtime.getURL("/public-lookup.html")}?question=${encodeURIComponent(statusQuestion.id)}`;
  return (
    <main ref={panel} tabIndex={-1}>
      <header className="app-header">
        <span className="mark" aria-hidden="true">
          P
        </span>
        <h1>PaperBridge</h1>
        <button
          className="settings-button"
          type="button"
          aria-label="Settings"
          aria-current={routes[0]?.screen === "Settings" ? "page" : undefined}
          onClick={() => goHome("Settings")}
        >
          <svg
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
            <circle cx="8" cy="7" r="2" fill="var(--surface)" />
            <circle cx="15" cy="12" r="2" fill="var(--surface)" />
            <circle cx="10" cy="17" r="2" fill="var(--surface)" />
          </svg>
        </button>
      </header>
      {!linked ? (
        <nav className="app-nav" aria-label="Workspace">
          {workspaceTabs.map(({ id, label }) => (
            <button
              key={id}
              aria-pressed={view === id}
              onClick={() => goHome(id)}
            >
              {label}
            </button>
          ))}
        </nav>
      ) : (
        <button className="back-link" type="button" onClick={() => back(route)}>
          <span className="chevron" aria-hidden="true" /> Back
        </button>
      )}

      <div className="screen">
        {view === "Task" && (
          <>
            {hasTask && (
              <p className="origin">
                {new URL(task.url).host} · Page {progress?.pageNumber ?? 1}
              </p>
            )}
            <h2>
              {filledPage
                ? "Page filled"
                : canPreview
                  ? "Review this page"
                  : "Fill a web form"}
            </h2>
            {message && (
              <p className="notice" role="status">
                {message}
              </p>
            )}
            {!hasTask && (
              <>
                <p className="lede">
                  Open a form and see what PaperBridge can fill for you.
                </p>
                <button className="primary" disabled={busy} onClick={scan}>
                  Check this page
                </button>
                <div className="panel-list">
                  {!notes.length && (
                    <PanelLink onClick={() => open("Add")}>
                      Add information
                    </PanelLink>
                  )}
                  <PanelLink onClick={() => open("PDF")}>Fill a PDF</PanelLink>
                </div>
              </>
            )}
            {hasTask && filledPage && (
              <>
                <p className="result-count">
                  {current?.appliedFieldIds.length ?? 0} filled
                  {!!current?.missingCount && (
                    <span> · {current.missingCount} to finish</span>
                  )}
                </p>
                <p className="lede">
                  Review the form on the website. When you’re ready, go to the
                  next page or submit it there.
                </p>
              </>
            )}
            {hasTask && !canPreview && !filledPage && (
              <p className="lede">
                Check the form to see what’s ready to fill.
              </p>
            )}
            {canPreview && (
              <>
                {snapshot?.warnings.map((warning) => (
                  <p className="warning" key={warning}>
                    {warning}
                  </p>
                ))}
                {readyToFill ? (
                  <ul className="panel-list review-values">
                    {suggestions.map((row) => (
                      <li key={row.id}>
                        <PanelLink
                          detail={row.value}
                          label={`View source for ${row.label}`}
                          onClick={() => open("Source", row.id)}
                        >
                          {row.label}
                        </PanelLink>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="lede">
                    {snapshot?.fields.length
                      ? "There are no new values ready to fill."
                      : "PaperBridge couldn’t find any fields it can fill on this page."}
                  </p>
                )}
                {!!task.missing.length && (
                  <div className="panel-list missing-link">
                    <PanelLink onClick={() => open("Missing")}>
                      Needs your attention ({task.missing.length})
                    </PanelLink>
                  </div>
                )}
                {readyToFill && (
                  <div className="fill-controls">
                    <label className="consent">
                      <input
                        type="checkbox"
                        checked={consent}
                        disabled={busy}
                        onChange={(event) => setConsent(event.target.checked)}
                      />
                      I allow this website to read these values as soon as they
                      are filled.
                    </label>
                    <button
                      className="primary"
                      disabled={busy || !consent}
                      onClick={apply}
                    >
                      Fill this page
                    </button>
                  </div>
                )}
              </>
            )}
            {hasTask && (
              <>
                <div className="actions task-actions">
                  <button
                    className={readyToFill ? "quiet" : "primary"}
                    disabled={busy}
                    onClick={continueTask}
                  >
                    {filledPage ? "Check the next page" : "Recheck this page"}
                  </button>
                  {undoAvailable && (
                    <button className="quiet" disabled={busy} onClick={undo}>
                      Undo last fill
                    </button>
                  )}
                </div>
                <div className="panel-list">
                  {filledPage && !!task.missing.length && (
                    <PanelLink onClick={() => open("Missing")}>
                      Needs your attention ({task.missing.length})
                    </PanelLink>
                  )}
                  <PanelLink onClick={() => open("TaskActions")}>
                    Task actions
                  </PanelLink>
                </div>
              </>
            )}
          </>
        )}
        {view === "Source" && (
          <>
            <h2>{selectedSource?.label ?? "Field source"}</h2>
            {selectedSource ? (
              <>
                <p className="lede">{selectedSource.value}</p>
                <h3>Source</h3>
                <p>
                  {selectedSource.fact?.source.label ?? "Source unavailable"}
                </p>
                <div className="panel-list">
                  <PanelLink
                    onClick={() => open("Entry", selectedSource.noteId)}
                  >
                    View saved entry
                  </PanelLink>
                </div>
              </>
            ) : (
              <p className="lede">
                The form or saved information changed. Go back to check the page
                again.
              </p>
            )}
          </>
        )}
        {view === "Missing" && (
          <>
            <h2>Needs your attention</h2>
            <ul className="plain-list">
              {task?.missing.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
            <div className="panel-list">
              <PanelLink onClick={() => open("Add")}>Add information</PanelLink>
              {showRequirements && (
                <PanelLink onClick={() => open("Requirements")}>
                  Check a form requirement
                </PanelLink>
              )}
            </div>
          </>
        )}
        {view === "Requirements" && (
          <>
            <h2>Check a form requirement</h2>
            <div className="panel-list">
              <a
                className="panel-link"
                href={statusLookup}
                target="_blank"
                rel="noreferrer"
              >
                <span>Look up current student status</span>
                <span className="chevron" aria-hidden="true" />
              </a>
              <PanelLink onClick={() => open("TaskRules")}>
                Compare practice rules
              </PanelLink>
            </div>
          </>
        )}
        {view === "Progress" && (
          <section aria-label="Task progress">
            <h2>Progress by page</h2>
            <ul className="plain-list">
              {readiness.map((page) => (
                <li key={page.pageNumber}>
                  <strong>Page {page.pageNumber}</strong>
                  {page.current && <small> · Current</small>}
                  {page.readiness && (
                    <small className="row-detail">
                      {page.readiness.filled} filled · {page.readiness.missing}{" "}
                      missing · {page.readiness.lookup} to check
                    </small>
                  )}
                </li>
              ))}
            </ul>
            {!!current?.preservedCount && (
              <p className="muted">
                {current.preservedCount} existing values kept.
              </p>
            )}
          </section>
        )}
        {view === "TaskActions" && (
          <>
            <h2>Task actions</h2>
            <div className="panel-list">
              {progress && (
                <PanelLink onClick={() => open("Progress")}>
                  Progress by page
                </PanelLink>
              )}
              {hasConfig() && canPreview && (
                <PanelLink onClick={suggestWithModel} disabled={busy}>
                  Find more matches on this device
                </PanelLink>
              )}
              <PanelLink onClick={pause}>Pause</PanelLink>
              <PanelLink onClick={cancelTask} disabled={busy}>
                Cancel task
              </PanelLink>
              <PanelLink onClick={() => open("PDF")}>Fill a PDF</PanelLink>
            </div>
            <p className="muted">
              Starting over clears this task’s progress and task-only
              information.
            </p>
            <button disabled={busy} onClick={scan}>
              Start over
            </button>
          </>
        )}

        {view === "Memory" && (
          <>
            <h2>Saved info</h2>
            <button className="primary" onClick={() => open("Add")}>
              Add information
            </button>
            {(notes.length > 0 || search) && (
              <label>
                Search saved information
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
            )}
            {!filtered.length && (
              <p className="muted">
                {query ? "No matching information." : "Nothing saved yet."}
              </p>
            )}
            {filtered.length > 0 && (
              <div className="panel-list saved-list">
                {filtered.map(({ note, matching }) => {
                  return (
                    <PanelLink
                      key={note.id}
                      onClick={() => open("Entry", note.id)}
                      detail={matching?.value}
                    >
                      {matching ? factLabels[matching.key] : "Saved entry"}
                      {note.facts.length > 1 && (
                        <small className="row-count">
                          {" "}
                          +{note.facts.length - 1} more
                        </small>
                      )}
                    </PanelLink>
                  );
                })}
              </div>
            )}
            <div className="panel-list tools-list">
              <PanelLink onClick={() => open("Manage")}>
                Manage saved info
              </PanelLink>
            </div>
          </>
        )}
        {view === "Add" && (
          <>
            <h2>Add information</h2>
            <div className="panel-list">
              <PanelLink onClick={() => open("AddEntry")}>
                Enter by hand
              </PanelLink>
              <PanelLink onClick={() => open("Import")}>
                Add from a file
              </PanelLink>
            </div>
          </>
        )}
        {view === "AddEntry" && (
          <>
            <h2>Enter by hand</h2>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void saveFact();
              }}
            >
              <label>
                Field
                <select
                  aria-label="Field"
                  value={key}
                  onChange={(e) => setKey(e.target.value as Fact["key"])}
                >
                  {Object.entries(factLabels).map(([field, label]) => (
                    <option key={field} value={field}>
                      {label}
                    </option>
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
                  onChange={(e) =>
                    setSubject(e.target.value as Fact["subject"])
                  }
                >
                  <option value="self">Me</option>
                  <option value="other">Someone else</option>
                  <option value="example">Example only</option>
                </select>
              </label>
              {(temporary || (hasTask && task.status !== "done")) && (
                <label className="consent">
                  <input
                    type="checkbox"
                    checked={temporary}
                    onChange={(e) => setTemporary(e.target.checked)}
                  />
                  Use only for this task
                </label>
              )}
              <button
                className="primary"
                disabled={
                  busy ||
                  !value.trim() ||
                  (temporary && (!hasTask || task.status === "done"))
                }
              >
                {temporary ? "Confirm for this task" : "Save on this device"}
              </button>
            </form>
          </>
        )}
        {view === "Import" && (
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
        )}
        {view === "Entry" && (
          <>
            <h2>Saved entry</h2>
            {!entry && <p>This entry is no longer available.</p>}
            {entry && (
              <article key={entry.id}>
                {entry.facts.map((f) => (
                  <div key={f.id}>
                    <label>
                      <strong>{factLabels[f.key]}</strong>
                      <input
                        aria-label={`Edit ${factLabels[f.key].toLowerCase()}`}
                        key={entry.revision}
                        defaultValue={f.value}
                        onBlur={(e) => {
                          if (e.target.value !== f.value)
                            void run(async () => {
                              await request("save", {
                                note: {
                                  ...entry,
                                  facts: entry.facts.map((x) =>
                                    x.id === f.id
                                      ? {
                                          ...x,
                                          value: e.target.value,
                                          ...(x.key === "status" && {
                                            source: {
                                              ...x.source,
                                              revision: x.source.revision + 1,
                                            },
                                          }),
                                        }
                                      : x,
                                  ),
                                },
                                expected: entry.revision,
                              });
                              await refresh();
                              setConsent(false);
                              setMessage("Changes saved.");
                            });
                        }}
                      />
                    </label>
                    <small>
                      {f.subject === "self"
                        ? "Me"
                        : f.subject === "example"
                          ? "Example only"
                          : "Someone else"}{" "}
                      · {f.source.label}
                    </small>
                    {f.key === "status" &&
                      (f.context === admissionsStatus || f.validUntil) && (
                        <p>
                          {f.context === admissionsStatus
                            ? "Demo admissions application"
                            : "General"}
                          {f.validUntil && ` · Valid through ${f.validUntil}`}
                        </p>
                      )}
                  </div>
                ))}
                {hubBuild && sync && !temporaryIds.includes(entry.id) && (
                  <HubMemory
                    note={entry}
                    sync={sync}
                    busy={busy}
                    onApprove={(connectionId) => {
                      void run(async () => {
                        await request("hub-approve", {
                          connectionId,
                          noteId: entry.id,
                          revision: entry.revision,
                        });
                        await refresh();
                      });
                    }}
                  />
                )}
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await request("forget", {
                        id: entry.id,
                        revision: entry.revision,
                      });
                      await refresh();
                      setConsent(false);
                      setNotice({
                        screen: routes[routes.length - 2]?.screen ?? "Memory",
                        text: sync?.notes[entry.id]?.approved
                          ? "Deleted on this device. Sync is pending."
                          : "Entry deleted.",
                      });
                      back(route);
                    })
                  }
                >
                  Delete saved entry
                </button>
              </article>
            )}
          </>
        )}
        {view === "Manage" && (
          <>
            <h2>Manage saved info</h2>
            <div className="panel-list">
              <PanelLink onClick={() => open("Dates")}>
                Review dates and sources
              </PanelLink>
              <PanelLink onClick={() => open("Duplicates")}>
                Review exact duplicates
              </PanelLink>
              <PanelLink onClick={() => open("Rules")}>
                Compare synthetic rules locally
              </PanelLink>
              <PanelLink onClick={() => open("Demo")}>Practice data</PanelLink>
            </div>
            {hubBuild &&
              sync?.conflicts
                .filter(
                  (conflict) =>
                    !notes.some((note) => note.id === conflict.noteId),
                )
                .map((conflict) => (
                  <HubConflict
                    key={JSON.stringify([
                      conflict.connectionId,
                      conflict.noteId,
                    ])}
                    conflict={conflict}
                    canReview={
                      sync?.connection?.connectionId ===
                        conflict.connectionId &&
                      sync.connection.status === "active"
                    }
                  />
                ))}
            {hubBuild &&
              sync?.tombstones?.map((entry) => (
                <HubConflict
                  key={JSON.stringify([entry.connectionId, entry.noteId])}
                  conflict={{ ...entry, reason: "remote-edit" }}
                  canReview
                  tombstone
                />
              ))}
          </>
        )}
        {view === "Dates" && (
          <ManualFindings
            revisionKey={JSON.stringify({
              notes,
              temporaryIds,
              linked: sync?.notes,
              conflicts: sync?.conflicts,
            })}
          />
        )}
        {view === "Duplicates" && (
          <ManualReview
            onRefresh={async () => {
              setConsent(false);
              await refresh();
            }}
          />
        )}
        {(view === "Rules" || view === "TaskRules") && (
          <FormKnowledge notes={usableNotes} fromTask={view === "TaskRules"} />
        )}
        {view === "Demo" && (
          <>
            <h2>Practice data</h2>
            <p>
              Use the fictional Alex Example profile with the practice forms.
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
          </>
        )}
        {view === "PDF" && (
          <FillablePdf notes={usableNotes} onRefresh={refresh} />
        )}

        {view === "Settings" && (
          <>
            <h2>Settings</h2>
            <div className="panel-list">
              {hubBuild && (
                <PanelLink onClick={() => open("Sync")}>Device sync</PanelLink>
              )}
              <PanelLink onClick={() => open("Automatic")}>
                Automatic suggestions
              </PanelLink>
              <a
                className="panel-link"
                href={browser.runtime.getURL("/public-lookup.html")}
                target="_blank"
                rel="noreferrer"
              >
                <span>Look up public information</span>
                <span className="chevron" aria-hidden="true" />
              </a>
              <PanelLink onClick={() => open("Erase")}>
                Delete browser data
              </PanelLink>
            </div>
          </>
        )}
        {view === "Sync" && (
          <>
            <h2>Device sync</h2>
            <p className="lede">
              You choose what to sync. Original files stay on the device that
              imported them.
            </p>
            <HubSettings sync={sync} onRefresh={refresh} />
          </>
        )}
        {view === "Automatic" && (
          <>
            <h2>Automatic suggestions</h2>
            <p>
              {hasConfig()
                ? modelReady
                  ? "Ready to try on this device."
                  : "Get your browser ready to suggest more matches."
                : "This browser does not currently support automatic suggestions."}
            </p>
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
              <button
                disabled={busy || !hasConfig()}
                onClick={() =>
                  run(async () => {
                    await requireLocalApp();
                    setMessage(
                      "App Check is ready. Automatic suggestions still need to be checked.",
                    );
                  })
                }
              >
                Check M1 App Check
              </button>
            )}
            {__PB008_HUB_ORIGIN__ && (
              <HubDiagnostic origin={__PB008_HUB_ORIGIN__} />
            )}
          </>
        )}
        {view === "Erase" && (
          <>
            <h2>Delete browser data</h2>
            <p className="lede">
              This clears saved information and tasks and turns off sync. Copies
              already sent elsewhere stay there.
            </p>
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await request("erase");
                  await refresh();
                  setSnapshot(undefined);
                  setConsent(false);
                  setMessage("Browser data cleared.");
                })
              }
            >
              Delete browser data
            </button>
          </>
        )}
        {view !== "Task" && message && (
          <p className="notice" role="status">
            {message}
          </p>
        )}
        {modelRunning && (view === "TaskActions" || view === "Automatic") && (
          <button
            onClick={() => {
              setConsent(false);
              modelOperation.current?.abort();
            }}
          >
            Stop waiting for local AI
          </button>
        )}
      </div>
    </main>
  );
}
