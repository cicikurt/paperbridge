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
} from "@paperbridge/contracts";
import { MemoryStore } from "./memory";
const db = new MemoryStore();
let transientNotes: Memory[] = [];
let transientTask: Task | undefined;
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
  const durable = transientNotes.length
    ? { ...task, proposals: [], authorized: false, status: "paused" as const }
    : task;
  await db.transaction("rw", db.tasks, async () => {
    await db.tasks.clear();
    await db.saveTask(durable);
  });
  transientTask = transientNotes.length ? task : undefined;
  return task;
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
        await persist({ ...transition(t, "paused"), proposals: [] });
        return note;
      }
      transientTask = undefined;
      if (payload.temporary === true) {
        const t = await current();
        if (t.status === "cancelled" || t.status === "done")
          throw new Error("STALE");
        const note = {
          ...payload.note,
          id: `temporary-${crypto.randomUUID()}`,
          revision: 1,
        };
        transientNotes.push(note);
        await persist({ ...transition(t, "paused"), proposals: [] });
        return note;
      }
      return db.save(payload.note, payload.expected);
    }
    case "forget": {
      if (transientNotes.some((n) => n.id === payload.id)) {
        transientNotes = transientNotes.filter((n) => n.id !== payload.id);
        const t = await current();
        await persist({ ...transition(t, "paused"), proposals: [] });
        return { ok: true };
      }
      transientTask = undefined;
      return db.forget(payload.id, payload.revision);
    }
    case "erase":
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
      const previous = await current().catch(() => undefined);
      if (previous?.pageId !== s.pageId || previous?.url !== s.url) {
        transientNotes = [];
        transientTask = undefined;
      }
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
      return persist({
        ...transition(t, "preview"),
        ...plan(s, notes, mappings),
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
      return result;
    }
    case "finish": {
      const t = await current();
      if (t.id !== payload.taskId || t.epoch !== payload.epoch)
        throw new Error("STALE");
      return persist(transition(t, "done"));
    }
    case "pause":
    case "cancel": {
      const t = await current();
      if (action === "cancel") {
        transientNotes = [];
        transientTask = undefined;
        return persist({ ...transition(t, "cancelled"), proposals: [] });
      }
      return persist(transition(t, "paused"));
    }
    case "undo": {
      const t = await current();
      await persist(transition(t, "paused"));
      return dom(t.tabId, { action: "undo", pageId: t.pageId, url: t.url });
    }
    default:
      throw new Error("INVALID_INPUT");
  }
}
