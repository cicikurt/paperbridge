import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Field, Snapshot, Task } from "@paperbridge/contracts";
import { demoMemory } from "../packages/test-fixtures";
import { MemoryStore } from "../apps/extension/lib/memory";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  send: vi.fn(),
  inject: vi.fn(),
}));
vi.mock("../apps/extension/node_modules/wxt/dist/browser.mjs", () => ({
  browser: {
    tabs: { query: mocks.query, sendMessage: mocks.send },
    scripting: { executeScript: mocks.inject },
    permissions: { getAll: async () => ({ origins: [] }) },
    runtime: { getManifest: () => ({}) },
  },
}));
import { handle, invalidateLiveTask } from "../apps/extension/lib/controller";

let snapshot: Snapshot;
let active: { id: number; url: string };
const field = (id: string, label: string, value = ""): Field => ({
  id,
  label,
  value,
  type: "text",
  options: [],
  required: true,
  maxLength: 100,
  pattern: "",
  min: "",
  max: "",
  signature: id,
  touched: false,
});
beforeEach(async () => {
  await handle("erase");
  snapshot = {
    pageId: "page-one",
    url: "https://example.test/one",
    fields: [field("name", "Full name"), field("custom", "Unknown field")],
    warnings: [],
  };
  active = { id: 7, url: snapshot.url };
  mocks.query.mockImplementation(async () => [active]);
  mocks.inject.mockReset();
  mocks.send.mockImplementation(
    async (
      _id: number,
      message: { action: string; fieldId?: string; value?: string },
    ) => {
      if (message.action === "scan") return structuredClone(snapshot);
      if (message.action === "apply") {
        snapshot.fields.find((f) => f.id === message.fieldId)!.value =
          message.value!;
        return { ok: true };
      }
      return { ok: true };
    },
  );
  await handle("save", { note: demoMemory, expected: 0 });
});
const scan = async (): Promise<Task> => (await handle("scan")).task;
const continueTask = async (t: Task): Promise<Task> =>
  (await handle("continue", { taskId: t.id, epoch: t.epoch })).task;
const nextPage = () => {
  snapshot = {
    pageId: "page-two",
    url: "https://example.test/two?private=value",
    fields: [
      field("school", "School"),
      field("existing", "Existing", "User data"),
    ],
    warnings: [],
  };
  active.url = snapshot.url;
};
describe("same-task continuation", () => {
  it.each([
    { fieldIds: [] },
    { fieldIds: ["name", "name"] },
    { fieldIds: ["custom"] },
    { fieldIds: ["name", 7] },
    { fieldIds: "name" },
    { fieldIds: null },
  ])("rejects an invalid field selection without authorizing the task: $fieldIds", async ({ fieldIds }) => {
    snapshot.fields.push(field("email", "Email address"));
    const task = await scan();
    expect(task.proposals.map((proposal) => proposal.fieldId)).toEqual(["name", "email"]);
    await expect(
      handle("authorize", { taskId: task.id, epoch: task.epoch, fieldIds }),
    ).rejects.toThrow("INVALID_INPUT");
    expect((await handle("state")).task).toEqual(task);
  });

  it("writes only approved fields and offers skipped fields for a fresh review", async () => {
    mocks.send.mockClear();
    snapshot.fields.push(field("email", "Email address"));
    const task = await scan();
    const authorized: Task = await handle("authorize", {
      taskId: task.id,
      epoch: task.epoch,
      fieldIds: ["name"],
    });
    const grant = { taskId: authorized.id, epoch: authorized.epoch };
    expect(authorized.proposals.map((proposal) => proposal.fieldId)).toEqual(["name"]);
    expect(authorized.missing).toContain("Email address: skipped in this fill");
    expect(authorized.progress?.current).toMatchObject({ pendingCount: 1, missingCount: 2 });
    expect((await handle("state")).task).toEqual(authorized);
    await expect(handle("apply", { ...grant, fieldId: "email" })).rejects.toThrow("REJECTED");
    await expect(handle("finish", grant)).rejects.toThrow("STALE");
    await handle("apply", { ...grant, fieldId: "name" });
    const done: Task = await handle("finish", grant);
    expect(done.progress?.current).toMatchObject({
      appliedFieldIds: ["name"],
      pendingCount: 0,
      missingCount: 2,
    });
    expect(snapshot.fields.map((f) => [f.id, f.value])).toEqual([
      ["name", "Alex Example"],
      ["custom", ""],
      ["email", ""],
    ]);

    const next = await continueTask(done);
    expect(next.proposals.map((proposal) => proposal.fieldId)).toEqual(["email"]);
    expect(next).toMatchObject({ status: "preview", authorized: false });
    expect(next.progress?.current).toMatchObject({ preservedCount: 1, pendingCount: 1 });
    await expect(handle("apply", { ...grant, fieldId: "email" })).rejects.toThrow("STALE");

    const second: Task = await handle("authorize", {
      taskId: next.id, epoch: next.epoch, fieldIds: ["email"],
    });
    await handle("apply", { taskId: second.id, epoch: second.epoch, fieldId: "email" });
    const writes = mocks.send.mock.calls
      .map(([, message]) => message)
      .filter((message) => message.action === "apply");
    expect(writes.map(({ fieldId, passId }) => [fieldId, passId])).toEqual([
      ["name", `${authorized.id}:${authorized.epoch}`],
      ["email", `${second.id}:${second.epoch}`],
    ]);
  });

  it.each(["tab", "URL"])("requires the original active %s before authorizing", async (change) => {
    const task = await scan();
    const target = active;
    active = change === "tab"
      ? { ...target, id: target.id + 1 }
      : { ...target, url: `${target.url}/other` };
    mocks.send.mockClear();

    await expect(handle("authorize", { taskId: task.id, epoch: task.epoch })).rejects.toThrow("STALE");
    expect(mocks.send).not.toHaveBeenCalled();
    expect((await handle("state")).task).toEqual(task);

    active = target;
    expect(await continueTask(task)).toMatchObject({ id: task.id, authorized: false, status: "preview" });
  });

  it.each(["before", "during"])("revokes approval if the target loses focus %s checking the next field", async (when) => {
    snapshot.fields.push(field("email", "Email address"));
    const task = await scan();
    const authorized: Task = await handle("authorize", { taskId: task.id, epoch: task.epoch });
    const grant = { taskId: authorized.id, epoch: authorized.epoch };
    await handle("apply", { ...grant, fieldId: "name" });
    const target = active;
    const other = { ...target, id: target.id + 1 };
    mocks.send.mockClear();
    if (when === "before") active = other;
    else {
      const send = mocks.send.getMockImplementation()!;
      mocks.send.mockImplementationOnce(async (tab, message) => {
        const result = await send(tab, message);
        active = other;
        return result;
      });
    }

    await expect(handle("apply", { ...grant, fieldId: "email" })).rejects.toThrow("STALE");
    expect(mocks.send.mock.calls.map(([, message]) => message.action)).toEqual(when === "before" ? [] : ["scan"]);
    expect(snapshot.fields[0].value).toBe("Alex Example");
    expect(snapshot.fields[2].value).toBe("");
    const paused: Task = (await handle("state")).task;
    expect(paused).toMatchObject({ authorized: false, status: "paused", epoch: grant.epoch + 1 });

    active = target;
    await expect(handle("apply", { ...grant, fieldId: "email" })).rejects.toThrow("STALE");
    const retry = await continueTask(paused);
    expect(retry.proposals.map((proposal) => proposal.fieldId)).toEqual(["email"]);
    expect(retry.progress?.current).toMatchObject({ preservedCount: 1, pendingCount: 1 });
    const reapproved: Task = await handle("authorize", { taskId: retry.id, epoch: retry.epoch });
    await handle("apply", { taskId: reapproved.id, epoch: reapproved.epoch, fieldId: "email" });
    expect(snapshot.fields[2].value).toBe("alex@example.invalid");
  });

  it("records a verified write before the final scan and refreshes readiness when that scan returns", async () => {
    const t = await scan();
    const authorized: Task = await handle("authorize", { taskId: t.id, epoch: t.epoch });
    const approval = { taskId: authorized.id, epoch: authorized.epoch };
    const send = mocks.send.getMockImplementation()!;
    let temporarilyUnavailable = false;
    mocks.send.mockImplementation(async (tab, message) => {
      if (temporarilyUnavailable && message.action === "scan") throw new Error("Unavailable");
      const result = await send(tab, message);
      if (message.action === "apply") temporarilyUnavailable = true;
      return result;
    });

    await expect(handle("apply", { ...approval, fieldId: "name" })).resolves.toEqual({ ok: true });
    expect((await handle("state")).task.progress.current).toMatchObject({
      appliedFieldIds: ["name"], readiness: { filled: 1, missing: 1, lookup: 0 },
    });
    await expect(handle("finish", approval)).rejects.toThrow("Unavailable");
    snapshot.fields[1]!.value = "User entered separately";
    temporarilyUnavailable = false;
    const finished: Task = await handle("finish", approval);
    expect(finished.progress?.current.readiness).toEqual({ filled: 2, missing: 0, lookup: 0 });
  });

  it("memory review invalidation does not revive a completed task-only session", async () => {
    await scan();
    await handle("save", { note: { ...demoMemory, id: "temporary-copy" }, expected: 0, temporary: true });
    await handle("forget", { id: demoMemory.id, revision: 1 });
    const task = await continueTask((await handle("state")).task);
    const authorized: Task = await handle("authorize", { taskId: task.id, epoch: task.epoch });
    await handle("apply", { taskId: authorized.id, epoch: authorized.epoch, fieldId: "name" });
    const done: Task = await handle("finish", { taskId: authorized.id, epoch: authorized.epoch });
    invalidateLiveTask();
    expect((await handle("state")).task).toMatchObject({ status: "done", authorized: false, epoch: done.epoch + 1, proposals: [] });
  });
  it("retains task ID and count-only history; requires fresh consent and reports preserved separately", async () => {
    const initial = await scan();
    expect(initial.progress!.current).toMatchObject({
      pendingCount: 1,
      missingCount: 1,
      preservedCount: 0,
    });
    const authorized: Task = await handle("authorize", {
      taskId: initial.id,
      epoch: initial.epoch,
    });
    await expect(
      handle("finish", { taskId: authorized.id, epoch: authorized.epoch }),
    ).rejects.toThrow("STALE");
    await handle("apply", {
      taskId: authorized.id,
      epoch: authorized.epoch,
      fieldId: "name",
    });
    await expect(
      handle("apply", {
        taskId: authorized.id,
        epoch: authorized.epoch,
        fieldId: "name",
      }),
    ).rejects.toThrow("REJECTED");
    const done: Task = await handle("finish", {
      taskId: authorized.id,
      epoch: authorized.epoch,
    });
    nextPage();
    const next = await continueTask(done);
    expect(next.id).toBe(initial.id);
    expect(next.epoch).toBeGreaterThan(done.epoch);
    expect(next).toMatchObject({ authorized: false, status: "preview" });
    expect(next.progress).toMatchObject({
      pageNumber: 2,
      current: {
        pendingCount: 1,
        missingCount: 0,
        preservedCount: 1,
        appliedFieldIds: [],
      },
      history: [{ pageNumber: 1, filledCount: 1, missingCount: 1 }],
    });
    expect(JSON.stringify(next.progress)).not.toMatch(
      /Alex|private|value|User data|example.test/i,
    );
    await expect(
      handle("apply", {
        taskId: next.id,
        epoch: next.epoch,
        fieldId: "school",
      }),
    ).rejects.toThrow("STALE");
    await expect(
      handle("authorize", { taskId: done.id, epoch: done.epoch }),
    ).rejects.toThrow("STALE");
  });
  it.each(["origin", "tab"])(
    "rejects changed %s before injection and revokes old grant",
    async (change) => {
      const t = await scan();
      const authorized: Task = await handle("authorize", {
        taskId: t.id,
        epoch: t.epoch,
      });
      if (change === "origin") active.url = "https://other.test/form";
      else active.id++;
      mocks.inject.mockClear();
      await expect(continueTask(authorized)).rejects.toThrow("REJECTED");
      expect(mocks.inject).not.toHaveBeenCalled();
      const state = await handle("state");
      expect(state.task).toMatchObject({
        authorized: false,
        status: "paused",
        epoch: authorized.epoch + 1,
      });
    },
  );
  it("detects navigation between preflight and DOM scan", async () => {
    const t = await scan();
    nextPage();
    mocks.inject.mockImplementationOnce(async () => {
      snapshot.url = "https://other.test/stolen";
    });
    await expect(continueTask(t)).rejects.toThrow("STALE");
    expect((await handle("state")).task.authorized).toBe(false);
  });
  it("rechecks same page without advancing history and preserves user edits", async () => {
    const t = await scan();
    snapshot.fields[0]!.value = "User edit";
    snapshot.fields[0]!.touched = true;
    const next = await continueTask(t);
    expect(next.progress).toMatchObject({
      pageNumber: 1,
      history: [],
      current: { preservedCount: 1, pendingCount: 0, missingCount: 1 },
    });
    expect(next.proposals).toHaveLength(0);
  });
  it("retains temporary facts only in memory across same-origin pages and discards on recovery", async () => {
    await handle("erase");
    await scan();
    await handle("save", { note: demoMemory, expected: 0, temporary: true });
    const t: Task = (await handle("state")).task;
    nextPage();
    snapshot.url += "&name=TEMP_SENTINEL#TEMP_SENTINEL";
    active.url = snapshot.url;
    snapshot.fields.push(field("secret-label", "TEMP_SENTINEL"));
    const next = await continueTask(t);
    expect(next.proposals[0]!.value).toBe("Example University");
    const db = new MemoryStore();
    try {
      expect(JSON.stringify(await db.tasks.toArray())).not.toMatch(
        /Example University|Alex Example|alex@example|TEMP_SENTINEL/,
      );
      expect(await db.notes.count()).toBe(0);
    } finally {
      db.close();
    }
    await handle("recover");
    const recovered = await handle("state");
    expect(recovered.notes).toEqual([]);
    expect(recovered.task.proposals).toEqual([]);
    expect(recovered.task.progress.current.inspected).toBe(false);
  });
  it("new scan clears task-only facts even on the same page", async () => {
    await handle("erase");
    const first = await scan();
    await handle("save", { note: demoMemory, expected: 0, temporary: true });
    expect((await handle("state")).notes).toHaveLength(1);
    const second = await scan();
    expect(second.id).not.toBe(first.id);
    expect((await handle("state")).notes).toEqual([]);
    expect(second.proposals).toEqual([]);
  });
  it("repeated same-page rechecks keep undo but classify existing values as preserved", async () => {
    const t = await scan();
    const a: Task = await handle("authorize", { taskId: t.id, epoch: t.epoch });
    await handle("apply", { taskId: a.id, epoch: a.epoch, fieldId: "name" });
    mocks.send.mockClear();
    const next = await continueTask(a);
    expect(next.progress!.current.appliedFieldIds).toEqual([]);
    expect(next.progress!.current.preservedCount).toBe(1);
    const again = await continueTask(next);
    expect(again.progress!.current.appliedFieldIds).toEqual([]);
    expect(again.progress!.current.preservedCount).toBe(1);
    expect(
      mocks.send.mock.calls.some((call) => call[1].action === "begin"),
    ).toBe(false);
    await handle("undo");
    expect(
      (await handle("state")).task.progress.current.appliedFieldIds,
    ).toEqual([]);
  });
  it("multiple temporary saves retain live URL and do not invent a new page", async () => {
    await scan();
    await handle("save", { note: demoMemory, expected: 0, temporary: true });
    await handle("save", {
      note: { ...demoMemory, id: "second" },
      expected: 0,
      temporary: true,
    });
    const live = (await handle("state")).task;
    expect(live.url).toBe(snapshot.url);
    const continued = await continueTask(live);
    expect(continued.progress!.pageNumber).toBe(1);
    expect(continued.progress!.history).toEqual([]);
  });
  it.each(["save", "forget"])(
    "permanent %s invalidates a live temporary task without losing its URL",
    async (action) => {
      await scan();
      await handle("save", {
        note: { ...demoMemory, id: "temporary-copy" },
        expected: 0,
        temporary: true,
      });
      const before = (await handle("state")).task;
      if (action === "save")
        await handle("save", { note: demoMemory, expected: 1 });
      else await handle("forget", { id: demoMemory.id, revision: 1 });
      const live = (await handle("state")).task;
      expect(live).toMatchObject({
        url: snapshot.url,
        epoch: before.epoch + 1,
        status: "paused",
        authorized: false,
      });
      expect((await continueTask(live)).progress!.pageNumber).toBe(1);
    },
  );
  it.each(["save", "forget"])(
    "failed permanent %s preserves live task identity",
    async (action) => {
      await scan();
      await handle("save", {
        note: { ...demoMemory, id: "temporary-copy" },
        expected: 0,
        temporary: true,
      });
      const before = (await handle("state")).task;
      const payload =
        action === "save"
          ? { note: demoMemory, expected: 99 }
          : { id: demoMemory.id, revision: 99 };
      await expect(handle(action, payload)).rejects.toThrow("CONFLICT");
      expect((await handle("state")).task).toEqual(before);
    },
  );
  it.each(["cancel", "forget"])(
    "keeps temporary URL and labels private after %s",
    async (action) => {
      await handle("erase");
      await scan();
      const note = await handle("save", {
        note: demoMemory,
        expected: 0,
        temporary: true,
      });
      nextPage();
      snapshot.url += "&TEMP_SENTINEL=private#TEMP_SENTINEL";
      active.url = snapshot.url;
      snapshot.fields.push(field("secret", "TEMP_SENTINEL"));
      await continueTask((await handle("state")).task);
      if (action === "cancel") await handle("cancel");
      else {
        await handle("forget", { id: note.id, revision: note.revision });
        const t = (await handle("state")).task;
        const rechecked = await continueTask(t);
        expect(rechecked.progress!.pageNumber).toBe(2);
      }
      const db = new MemoryStore();
      try {
        expect(JSON.stringify(await db.tasks.toArray())).not.toContain(
          "TEMP_SENTINEL",
        );
        expect(await db.notes.count()).toBe(0);
      } finally {
        db.close();
      }
    },
  );
  it("model replan starts new counts and allows a cleared earlier field to be filled again", async () => {
    const t = await scan();
    const a: Task = await handle("authorize", { taskId: t.id, epoch: t.epoch });
    await handle("apply", { taskId: a.id, epoch: a.epoch, fieldId: "name" });
    const next = await continueTask(a);
    snapshot.fields[0]!.value = "";
    const planned: Task = await handle("model-plan", {
      taskId: next.id,
      epoch: next.epoch,
      mappings: [],
      snapshotToken: JSON.stringify(snapshot),
    });
    expect(planned.progress!.current.appliedFieldIds).toEqual([]);
    const authorized: Task = await handle("authorize", {
      taskId: planned.id,
      epoch: planned.epoch,
    });
    await expect(
      handle("apply", {
        taskId: authorized.id,
        epoch: authorized.epoch,
        fieldId: "name",
      }),
    ).resolves.toEqual({ ok: true });
  });
  it.each([false, true])(
    "does not revive cancelled tasks on recovery (temporary=%s)",
    async (temporary) => {
      await scan();
      if (temporary)
        await handle("save", {
          note: demoMemory,
          expected: 0,
          temporary: true,
        });
      await handle("cancel");
      await handle("recover");
      const recovered: Task = (await handle("state")).task;
      expect(recovered.status).toBe("cancelled");
      expect(recovered.authorized).toBe(false);
      await expect(continueTask(recovered)).rejects.toThrow("STALE");
    },
  );
  it("does not allow cancelled tasks or more than twenty pages to continue", async () => {
    let t = await scan();
    for (let i = 2; i <= 20; i++) {
      snapshot.pageId = `page-${i}`;
      active.url = snapshot.url = `https://example.test/step-${i}`;
      t = await continueTask(t);
    }
    snapshot.pageId = "page-21";
    active.url = snapshot.url = "https://example.test/step-21";
    await expect(continueTask(t)).rejects.toThrow("REJECTED");
    const cancelled: Task = await handle("cancel");
    await expect(continueTask(cancelled)).rejects.toThrow("STALE");
  });
});
