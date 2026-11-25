import { browser } from "wxt/browser";
import {
  canExecute,
  admissionsStatus,
  fieldKey,
  notesForPurpose,
  plan,
  transition,
  withDetectedConflicts,
} from "@paperbridge/core";
import {
  validateMappings,
  validateMemory,
  type Mapping,
  type Memory,
  type Snapshot,
  type Task,
  type CurrentPageProgress,
} from "@paperbridge/contracts";
import { MemoryStore } from "./memory";
import { ManualReviewSession } from "./manual-review-store";
import { ManualFindingsSession } from "./manual-findings-store";
import { hubHostPattern } from "./hub-origin";
import { ProtectedStorage, protectedBuild } from "./protected-storage";
import { isDemoAdmissions } from "./public-query";
export const protection = protectedBuild ? new ProtectedStorage() : undefined;
const db = new MemoryStore("paperbridge", protection);
const manualReview = new ManualReviewSession(db);
const manualFindings = new ManualFindingsSession(db);
export { db as memoryStore };
let transientNotes: Memory[] = [];
let transientTask: Task | undefined;
let transientTaskUsed = false;
const listNotes = async () => [...(await db.list()), ...transientNotes];
async function usableNotes(notes?: Memory[]) {
  const blocked = await db.blockedNoteIds();
  return withDetectedConflicts(notes ?? await listNotes()).filter((note) => !blocked.has(note.id));
}

async function activeTarget() {
  const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

const formPurpose = (url: string) => isDemoAdmissions(url) ? admissionsStatus : "general";
const getNote = async (id: string, purpose: string) => notesForPurpose(await usableNotes(), purpose).find((note) => note.id === id);

async function checkFormTarget(url: string) {
  if (!url.startsWith("https:")) return;
  const pattern = hubHostPattern(new URL(url).origin);
  const grant = await browser.permissions.getAll();
  const mandatory = browser.runtime.getManifest().host_permissions ?? [];
  const isHubGrant = grant.origins?.includes(pattern) && !mandatory.includes(pattern);
  const active = await db.hubConnections.get("active");
  if (isHubGrant || (active && hubHostPattern(active.origin) === pattern))
    throw new Error("REJECTED");
}
const dom = (tabId: number, message: object) =>
  browser.tabs.sendMessage(
    tabId,
    { channel: "paperbridge-dom", ...message },
    { frameId: 0 },
  );
async function snapshot(tabId: number, url: string): Promise<Snapshot> {
  await checkFormTarget(url);
  const result = await dom(tabId, { action: "scan", url });
  if (result?.url !== url) throw new Error("STALE");
  return result;
}
async function current() {
  const t = transientTask ?? (await db.tasks.toArray())[0];
  if (!t) throw new Error("STALE");
  return t;
}
async function persist(task: Task) {
  // Task-only facts never reach IndexedDB, including cached proposal values.
  const durable = transientTaskUsed
    ? {
        ...task,
        url: new URL(task.url).origin,
        missing: [],
        proposals: [],
        authorized: false,
        status:
          task.status === "cancelled"
            ? ("cancelled" as const)
            : ("paused" as const),
      }
    : task;
  await db.transaction("rw", db.tasks, async () => {
    await db.tasks.clear();
    await db.saveTask(durable);
  });
  transientTask = transientTaskUsed ? task : undefined;
  return task;
}
function pageProgress(
  s: Snapshot,
  proposals: Task["proposals"],
  applied: string[] = [],
): CurrentPageProgress {
  const appliedFieldIds = applied.filter((id) =>
    s.fields.some((f) => f.id === id),
  );
  const preservedCount = s.fields.filter(
    (f) => (f.value || f.touched) && !appliedFieldIds.includes(f.id),
  ).length;
  const pendingCount = proposals.filter(
    (p) => !appliedFieldIds.includes(p.fieldId),
  ).length;
  const filled = s.fields.filter(({ value }) => value.trim()).length;
  const lookup = isDemoAdmissions(s.url)
    ? s.fields.filter((field) => !field.value.trim() && fieldKey(field.label) === "status" &&
      !proposals.some(({ fieldId }) => fieldId === field.id)).length
    : 0;
  return {
    fieldCount: s.fields.length,
    appliedFieldIds,
    preservedCount,
    pendingCount,
    missingCount: Math.max(
      0,
      s.fields.length - appliedFieldIds.length - preservedCount - pendingCount,
    ),
    inspected: true,
    readiness: { filled, lookup, missing: s.fields.length - filled - lookup },
  };
}
async function pageKey(url: string) {
  // A logical page survives reloads. Keep only its digest in the task history.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function invalidate(task: Task): Task {
  return {
    ...transition(task, task.status === "done" || task.status === "cancelled" ? task.status : "paused"),
    proposals: [],
    ...(task.progress
      ? {
          progress: {
            ...task.progress,
            current: {
              ...task.progress.current,
              inspected: false,
              pendingCount: 0,
            },
          },
        }
      : {}),
  };
}

async function requireActiveTarget(task: Task) {
  const tab = await activeTarget();
  if (tab?.id === task.tabId && tab.url === task.url) return;
  if (task.authorized) await persist(invalidate(task));
  throw new Error("STALE");
}
export function invalidateLiveTask() {
  if (transientTask) transientTask = invalidate(transientTask);
}

export function clearLiveSession() {
  manualReview.clear();
  manualFindings.clear();
  transientTaskUsed = false;
  transientTask = undefined;
  transientNotes = [];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- The existing message payload shape varies by action.
export async function handle(action: string, payload: any = {}, syncRunning = false) {
  switch (action) {
    case "findings-scan":
      return manualFindings.scan();
    case "findings-review":
      return manualFindings.review(payload);
    case "review-scan":
      return manualReview.scan();
    case "review-apply": {
      const result = await manualReview.apply(payload.proposal);
      invalidateLiveTask();
      return result;
    }
    case "review-undo": {
      const result = await manualReview.undoLast(payload.undoId);
      invalidateLiveTask();
      return result;
    }
    case "state": {
      const notes = await listNotes();
      return {
        notes,
        usableNotes: await usableNotes(notes),
        temporaryIds: transientNotes.map((note) => note.id),
        sync: await db.syncStatus(syncRunning),
        task: await current().catch(() => undefined),
      };
    }
    case "recover":
      clearLiveSession();
      return db.recoverTask();
    case "save": {
      if (!validateMemory(payload.note) || !Number.isInteger(payload.expected))
        throw new Error("INVALID_INPUT");
      const existingTemporary = transientNotes.find(
        (n) => n.id === payload.note.id,
      );
      if (existingTemporary) {
        if (existingTemporary.revision !== payload.expected)
          throw new Error("CONFLICT");
        const note = {
          ...payload.note,
          revision: existingTemporary.revision + 1,
        };
        transientNotes = transientNotes.map((n) =>
          n.id === note.id ? note : n,
        );
        const t = await current();
        await persist(invalidate(t));
        return note;
      }
      if (payload.temporary === true) {
        const t = await current();
        if (t.status === "cancelled" || t.status === "done")
          throw new Error("STALE");
        const note = {
          ...payload.note,
          id: `temporary-${crypto.randomUUID()}`,
          revision: 1,
        };
        transientTaskUsed = true;
        transientNotes.push(note);
        await persist(invalidate(t));
        return note;
      }
      const live = transientTask;
      const saved = await db.save(payload.note, payload.expected);
      if (live) {
        // Keep the full live page identity; only the durable task is redacted.
        transientTask = invalidate(live);
        await persist(transientTask);
      }
      return saved;
    }
    case "extraction-generation":
      return db.extractionGeneration();
    case "save-extraction": {
      const saved = await db.saveExtraction(payload.note, payload.generation, payload.choice);
      if (transientTask && (saved.saved || payload.choice)) {
        transientTask = invalidate(transientTask);
        await persist(transientTask);
      }
      return saved;
    }
    case "forget": {
      manualReview.clear();
      manualFindings.clear();
      if (transientNotes.some((n) => n.id === payload.id)) {
        const t = await current();
        transientNotes = transientNotes.filter((n) => n.id !== payload.id);
        const next = invalidate(t);
        await persist(next);
        return { ok: true };
      }
      const live = transientTask;
      const forgotten = await db.forget(payload.id, payload.revision);
      if (live) {
        transientTask = invalidate(live);
        await persist(transientTask);
      }
      return forgotten;
    }
    case "erase":
      await db.erase();
      clearLiveSession();
      return { ok: true };
    case "scan": {
      const tab = await activeTarget();
      if (!tab?.id || !tab.url || !/^https?:/.test(tab.url))
        throw new Error("UNAVAILABLE");
      await checkFormTarget(tab.url);
      await browser.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["/form.js"],
      });
      await dom(tab.id, { action: "begin", url: tab.url });
      const s = await snapshot(tab.id, tab.url);
      // Scan starts a new task; only explicit continuation may retain task-only facts.
      transientTaskUsed = false;
      transientNotes = [];
      transientTask = undefined;
      const planned = plan(s, await usableNotes(), undefined, formPurpose(s.url));
      const task: Task = {
        schemaVersion: 1,
        id: crypto.randomUUID(),
        epoch: 0,
        pageId: s.pageId,
        tabId: tab.id,
        url: s.url,
        status: "preview",
        authorized: false,
        ...planned,
        progress: {
          pageNumber: 1,
          pageKey: await pageKey(s.url),
          history: [],
          current: pageProgress(s, planned.proposals),
        },
      };
      await persist(task);
      return { task, snapshot: s };
    }
    case "continue": {
      const t = await current();
      if (
        t.id !== payload.taskId ||
        t.epoch !== payload.epoch ||
        t.status === "cancelled"
      )
        throw new Error("STALE");
      // Revoke the previous page's grant even when a subsequent preflight fails.
      const paused = await persist(invalidate(t));
      const tab = await activeTarget();
      if (
        tab?.id !== t.tabId ||
        !tab.url ||
        !/^https?:/.test(tab.url) ||
        new URL(tab.url).origin !== new URL(t.url).origin
      )
        throw new Error("REJECTED");
      await checkFormTarget(tab.url);
      await browser.scripting.executeScript({
        target: { tabId: t.tabId },
        files: ["/form.js"],
      });
      const s = await snapshot(t.tabId, tab.url);
      if (s.url !== tab.url || new URL(s.url).origin !== new URL(t.url).origin)
        throw new Error("STALE");
      const changed = s.pageId !== t.pageId || s.url !== t.url;
      if (changed) await dom(t.tabId, { action: "begin", url: tab.url });
      const old = t.progress;
      const key = await pageKey(s.url);
      const previousKey = old?.pageKey ?? await pageKey(t.url);
      const history = [...(old?.history ?? [])];
      let number = old?.pageNumber ?? 1;
      if (key !== previousKey && old) {
        const index = history.findIndex((page) => page.pageKey === key);
        if (index < 0 && history.length >= 19) throw new Error("REJECTED");
        number = index < 0 ? Math.max(number, ...history.map((page) => page.pageNumber)) + 1
          : history.splice(index, 1)[0]!.pageNumber;
        const c = old.current;
        history.push({
          pageNumber: old.pageNumber,
          pageKey: previousKey,
          ...(c.readiness && { readiness: c.readiness }),
          fieldCount: c.fieldCount,
          filledCount: c.appliedFieldIds.length,
          pendingCount: c.pendingCount,
          missingCount: c.missingCount,
          preservedCount: c.preservedCount,
        });
      }
      // Each inspection starts a new fill pass; existing values are preserved.
      const planned = plan(s, await usableNotes(), undefined, formPurpose(s.url));
      const task: Task = {
        ...paused,
        ...planned,
        pageId: s.pageId,
        url: s.url,
        status: "preview",
        authorized: false,
        progress: {
          pageNumber: number,
          pageKey: key,
          history,
          current: pageProgress(s, planned.proposals),
        },
      };
      await persist(task);
      return { task, snapshot: s };
    }
    case "model-input": {
      const t = await current();
      const s = await snapshot(t.tabId, t.url);
      if (t.pageId !== s.pageId || t.url !== s.url) throw new Error("STALE");
      return { task: t, snapshot: s, notes: await usableNotes() };
    }
    case "model-plan": {
      const t = await current();
      if (
        t.id !== payload.taskId ||
        t.epoch !== payload.epoch ||
        t.status !== "preview" ||
        !validateMappings(payload.mappings)
      )
        throw new Error("STALE");
      const s = await snapshot(t.tabId, t.url);
      if (
        s.pageId !== t.pageId ||
        s.url !== t.url ||
        JSON.stringify(s) !== payload.snapshotToken
      )
        throw new Error("STALE");
      // IDs must be in the current eligible candidate set; core also checks eligibility.
      const notes = await usableNotes();
      const ids = new Set(notes.flatMap((n) => n.facts.map((f) => f.id)));
      const mappings = payload.mappings as Mapping[];
      if (
        mappings.some(
          (m) =>
            !ids.has(m.factId) || !s.fields.some((f) => f.id === m.fieldId),
        )
      )
        throw new Error("REJECTED");
      const planned = plan(s, notes, mappings, formPurpose(s.url));
      return persist({
        ...transition(t, "preview"),
        ...planned,
        ...(t.progress
          ? {
              progress: {
                ...t.progress,
                current: pageProgress(s, planned.proposals),
              },
            }
          : {}),
      });
    }
    case "authorize": {
      const t = await current();
      if (
        t.id !== payload.taskId ||
        t.epoch !== payload.epoch ||
        t.status !== "preview"
      )
        throw new Error("STALE");
      const requested: unknown = payload.fieldIds;
      let proposals = t.proposals;
      if (requested !== undefined) {
        if (
          !Array.isArray(requested) ||
          requested.length === 0 ||
          requested.length > proposals.length ||
          requested.some((id) => typeof id !== "string")
        )
          throw new Error("INVALID_INPUT");
        const ids = new Set(requested);
        proposals = proposals.filter(({ fieldId }) => ids.has(fieldId));
        if (ids.size !== requested.length || proposals.length !== ids.size)
          throw new Error("INVALID_INPUT");
      }
      await requireActiveTarget(t);
      const s = await snapshot(t.tabId, t.url);
      if (s.pageId !== t.pageId || s.url !== t.url) throw new Error("STALE");
      const next = { ...transition(t, "authorized"), proposals };
      const purpose = formPurpose(s.url);
      for (const p of proposals)
        if (!canExecute(next, next.epoch, s, p, await getNote(p.noteId, purpose), purpose))
          throw new Error("STALE");
      if (proposals.length < t.proposals.length) {
        const skipped = new Set(
          t.proposals.filter((p) => !proposals.includes(p)).map((p) => p.fieldId),
        );
        next.missing = [
          ...t.missing,
          ...s.fields
            .filter((f) => skipped.has(f.id) && !f.value && !f.touched)
            .map((f) => `${f.label}: skipped in this fill`),
        ];
        if (next.progress)
          next.progress = {
            ...next.progress,
            current: pageProgress(s, proposals),
          };
      }
      await requireActiveTarget(t);
      return persist(next);
    }
    case "apply": {
      const t = await current();
      if (t.id !== payload.taskId || t.epoch !== payload.epoch)
        throw new Error("STALE");
      const p = t.proposals.find((p) => p.fieldId === payload.fieldId);
      if (!p) throw new Error("REJECTED");
      if (t.progress?.current.appliedFieldIds.includes(p.fieldId))
        throw new Error("REJECTED");
      await requireActiveTarget(t);
      const s = await snapshot(t.tabId, t.url);
      const purpose = formPurpose(s.url);
      if (!canExecute(t, payload.epoch, s, p, await getNote(p.noteId, purpose), purpose))
        throw new Error("STALE");
      await requireActiveTarget(t);
      const result = await dom(t.tabId, {
        action: "apply",
        pageId: t.pageId,
        url: t.url,
        fieldId: p.fieldId,
        expected: p.expectedValue,
        value: p.value,
        signature: p.signature,
        passId: `${t.id}:${t.epoch}`,
      });
      if (!result.ok) throw new Error("REJECTED");
      if (t.progress) {
        const c = t.progress.current;
        // A successful apply already includes the adapter's field readback.
        const after: Snapshot = {
          ...s,
          fields: s.fields.map((field) => field.id === p.fieldId ? { ...field, value: p.value } : field),
        };
        await persist({
          ...t,
          progress: {
            ...t.progress,
            current: pageProgress(after, t.proposals, [...c.appliedFieldIds, p.fieldId]),
          },
        });
      }
      return result;
    }
    case "finish": {
      const t = await current();
      if (t.id !== payload.taskId || t.epoch !== payload.epoch)
        throw new Error("STALE");
      const s = await snapshot(t.tabId, t.url);
      if (
        !t.authorized ||
        !["authorized", "running"].includes(t.status) ||
        s.pageId !== t.pageId ||
        s.url !== t.url ||
        !t.progress ||
        t.proposals.some(
          (p) =>
            !t.progress!.current.appliedFieldIds.includes(p.fieldId) ||
            !s.fields.some((f) => f.id === p.fieldId && f.value === p.value),
        )
      )
        throw new Error("STALE");
      return persist({
        ...transition(t, "done"),
        progress: {
          ...t.progress,
          current: pageProgress(s, t.proposals, t.progress.current.appliedFieldIds),
        },
      });
    }
    case "pause":
    case "cancel": {
      const t = await current();
      if (action === "cancel") {
        const next = { ...transition(t, "cancelled"), proposals: [] };
        if (transientNotes.length) {
          next.url = new URL(next.url).origin;
          next.missing = [];
        }
        transientNotes = [];
        transientTask = undefined;
        return persist(next);
      }
      return persist(transition(t, "paused"));
    }
    case "undo": {
      const t = await current();
      await checkFormTarget(t.url);
      const next = invalidate(t);
      if (next.progress) next.progress.current.appliedFieldIds = [];
      await persist(next);
      return dom(t.tabId, { action: "undo", pageId: t.pageId, url: t.url });
    }
    default:
      throw new Error("INVALID_INPUT");
  }
}
