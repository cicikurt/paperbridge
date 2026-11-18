import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";
import type { Snapshot } from "../packages/contracts/src";
import { demoMemory } from "../packages/test-fixtures";
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  send: vi.fn(),
  inject: vi.fn(),
}));
vi.mock("../apps/extension/node_modules/wxt/dist/browser.mjs", () => ({
  browser: {
    tabs: { query: mocks.query, sendMessage: mocks.send },
    scripting: { executeScript: mocks.inject },
  },
}));
import { handle } from "../apps/extension/lib/controller";
let snapshot: Snapshot;
beforeEach(async () => {
  await handle("erase");
  snapshot = {
    pageId: "page",
    url: "https://example.test/form",
    warnings: [],
    fields: [
      {
        id: "name",
        label: "Full name",
        type: "text",
        value: "",
        options: [],
        required: false,
        maxLength: -1,
        pattern: "",
        min: "",
        max: "",
        signature: "name",
        touched: false,
      },
    ],
  };
  mocks.query.mockResolvedValue([{ id: 7, url: snapshot.url }]);
  mocks.send.mockImplementation(async (_id, message) =>
    message.action === "scan" ? structuredClone(snapshot) : { ok: true },
  );
  await handle("save", { note: structuredClone(demoMemory), expected: 0 });
});
it.each(["cancel", "pause", "save", "replace"])(
  "late model mappings cannot revive a plan after %s",
  async (action) => {
    await handle("scan");
    const captured = await handle("model-input");
    if (action === "save") {
      const note = structuredClone(captured.notes[0]);
      note.facts[0].value = "Updated source";
      note.facts[0].source.revision++;
      await handle("save", { note, expected: note.revision });
    } else if (action === "replace") {
      snapshot.fields[0].id = "replacement";
    } else await handle(action);
    const stateBefore = (await handle("state")).task;
    await expect(
      handle("model-plan", {
        taskId: captured.task.id,
        epoch: captured.task.epoch,
        snapshotToken: JSON.stringify(captured.snapshot),
        mappings: [{ fieldId: "name", factId: captured.notes[0].facts[0].id }],
      }),
    ).rejects.toThrow("STALE");
    expect((await handle("state")).task).toEqual(stateBefore);
    expect(
      mocks.send.mock.calls.some((call) => call[1].action === "apply"),
    ).toBe(false);
  },
);
