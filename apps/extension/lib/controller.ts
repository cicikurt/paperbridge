import { browser } from "wxt/browser";
import {
  canExecute,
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
const db = new MemoryStore();
let transientNotes: Memory[] = [];
let transientTask: Task | undefined;
let transientTaskUsed = false;
const listNotes = async () => [...(await db.list()), ...transientNotes];
const getNote = async (id: string) =>
  withDetectedConflicts(await listNotes()).find((n) => n.id === id);
const dom = (tabId: number, message: object) =>
  browser.tabs.sendMessage(
    tabId,
    { channel: "paperbridge-dom", ...message },
    { frameId: 0 },
  );
async function snapshot(tabId: number): Promise<Snapshot> {
  return dom(tabId, { action: "scan" });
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
  };
}
function invalidate(task: Task): Task {
  return {
    ...transition(task, "paused"),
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
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- The existing message payload shape varies by action.
export async function handle(action: string, payload: any = {}) {
  switch (action) {
    case "state":
      return {
        notes: await listNotes(),
        task: await current().catch(() => undefined),
      };
    case "recover":
      transientTaskUsed = false;
      transientTask = undefined;
      transientNotes = [];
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
    case "forget": {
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
      transientTaskUsed = false;
      transientTask = undefined;
      transientNotes = [];
      await db.erase();
      return { ok: true };
    case "scan": {
      const [tab] = await browser.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      if (!tab?.id || !tab.url || !/^https?:/.test(tab.url))
        throw new Error("UNAVAILABLE");
      await browser.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["/form.js"],
      });
      await dom(tab.id, { action: "begin" });
      const s = await snapshot(tab.id);
      // Scan starts a new task; only explicit continuation may retain task-only facts.
      transientTaskUsed = false;
      transientNotes = [];
      transientTask = undefined;
      const planned = plan(s, await listNotes());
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
      const [tab] = await browser.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      if (
        tab?.id !== t.tabId ||
        !tab.url ||
        !/^https?:/.test(tab.url) ||
        new URL(tab.url).origin !== new URL(t.url).origin
      )
        throw new Error("REJECTED");
      await browser.scripting.executeScript({
        target: { tabId: t.tabId },
        files: ["/form.js"],
      });
      const s = await snapshot(t.tabId);
      if (s.url !== tab.url || new URL(s.url).origin !== new URL(t.url).origin)
        throw new Error("STALE");
      const changed = s.pageId !== t.pageId || s.url !== t.url;
      if (changed) await dom(t.tabId, { action: "begin" });
      const old = t.progress;
      if (changed && (old?.pageNumber ?? 1) >= 20) throw new Error("REJECTED");
      const history = [...(old?.history ?? [])];
      if (changed && old) {
        const c = old.current;
        history.push({
          pageNumber: old.pageNumber,
          fieldCount: c.fieldCount,
          filledCount: c.appliedFieldIds.length,
          pendingCount: c.pendingCount,
          missingCount: c.missingCount,
          preservedCount: c.preservedCount,
        });
      }
      // Each inspection starts a new fill pass; existing values are preserved.
      const planned = plan(s, await listNotes());
      const task: Task = {
        ...paused,
        ...planned,
        pageId: s.pageId,
        url: s.url,
        status: "preview",
        authorized: false,
        progress: {
          pageNumber: (old?.pageNumber ?? 1) + (changed ? 1 : 0),
          history,
          current: pageProgress(s, planned.proposals),
        },
      };
      await persist(task);
      return { task, snapshot: s };
    }
    case "model-input": {
      const t = await current();
      const s = await snapshot(t.tabId);
      if (t.pageId !== s.pageId || t.url !== s.url) throw new Error("STALE");
      const notes = await listNotes();
      return { task: t, snapshot: s, notes: withDetectedConflicts(notes) };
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
      const s = await snapshot(t.tabId);
      if (
        s.pageId !== t.pageId ||
        s.url !== t.url ||
        JSON.stringify(s) !== payload.snapshotToken
      )
        throw new Error("STALE");
      // IDs must be in the current eligible candidate set; core also checks eligibility.
      const notes = await listNotes();
      const ids = new Set(notes.flatMap((n) => n.facts.map((f) => f.id)));
      const mappings = payload.mappings as Mapping[];
      if (
        mappings.some(
          (m) =>
            !ids.has(m.factId) || !s.fields.some((f) => f.id === m.fieldId),
        )
      )
        throw new Error("REJECTED");
      const planned = plan(s, notes, mappings);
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
      const s = await snapshot(t.tabId);
      if (s.pageId !== t.pageId || s.url !== t.url) throw new Error("STALE");
      const next = transition(t, "authorized");
      for (const p of t.proposals)
        if (!canExecute(next, next.epoch, s, p, await getNote(p.noteId)))
          throw new Error("STALE");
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
      const s = await snapshot(t.tabId);
      if (!canExecute(t, payload.epoch, s, p, await getNote(p.noteId)))
        throw new Error("STALE");
      const result = await dom(t.tabId, {
        action: "apply",
        pageId: t.pageId,
        url: t.url,
        fieldId: p.fieldId,
        expected: p.expectedValue,
        value: p.value,
        signature: p.signature,
      });
      if (!result.ok) throw new Error("REJECTED");
      if (t.progress) {
        const c = t.progress.current;
        await persist({
          ...t,
          progress: {
            ...t.progress,
            current: {
              ...c,
              appliedFieldIds: [...c.appliedFieldIds, p.fieldId],
              pendingCount: Math.max(0, c.pendingCount - 1),
            },
          },
        });
      }
      return result;
    }
    case "finish": {
      const t = await current();
      if (t.id !== payload.taskId || t.epoch !== payload.epoch)
        throw new Error("STALE");
      const s = await snapshot(t.tabId);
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
      return persist(transition(t, "done"));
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
      const next = invalidate(t);
      if (next.progress) next.progress.current.appliedFieldIds = [];
      await persist(next);
      return dom(t.tabId, { action: "undo", pageId: t.pageId, url: t.url });
    }
    default:
      throw new Error("INVALID_INPUT");
  }
}
