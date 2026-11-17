import { it, expect } from "vitest";
import "fake-indexeddb/auto";
import sample from "../packages/test-fixtures/android-memory.json";
import { memoryScenarios } from "../packages/test-fixtures/scenarios";
import { MemoryStore } from "../apps/extension/lib/memory";
import {
  type Memory,
  validateMemory,
  validateSource,
  validateField,
  validateTask,
  validateSync,
} from "../packages/contracts/src";

it("matches the Android memory fixture at the schema and Web storage boundaries", async () => {
  const { memory, operation, invalidFactFields, corruptMarkdown } = sample;
  if (!validateMemory(memory)) throw new Error("Invalid shared fixture");
  expect(validateSync({ ...operation, memory })).toBe(true);
  const store = new MemoryStore("pb020-shared-fixture");
  try {
    const saved = await store.save(memory, 0, true);
    expect(saved.markdown).toBe(memory.markdown);
    expect(saved.facts).toEqual(memory.facts);
    await store.rebuild();
    expect((await store.list())[0]?.facts).toEqual(memory.facts);
    expect(saved.facts[0]?.value).toBe("00123");
    for (const patch of invalidFactFields) {
      const invalid = { ...memory, facts: [{ ...memory.facts[0], ...patch }] };
      expect(validateMemory(invalid)).toBe(false);
      await expect(store.save(invalid as Memory, 1)).rejects.toThrow(
        "INVALID_INPUT",
      );
    }
    const duplicate = {
      ...memory,
      facts: [memory.facts[0]!, memory.facts[0]!],
    };
    expect(validateMemory(duplicate)).toBe(true);
    await expect(store.save(duplicate, 1)).rejects.toThrow("INVALID_INPUT");
    await store.notes.update(memory.id, { markdown: corruptMarkdown });
    await expect(store.rebuild()).rejects.toThrow("INVALID_INPUT");
  } finally {
    await store.delete();
  }
});
it("all shared semantic scenarios are structurally valid without normalizing strings", () => {
  for (const n of Object.values(memoryScenarios))
    expect(validateMemory(n)).toBe(true);
  expect(memoryScenarios.leadingZero.facts[0].value).toBe("00123");
});
it("each boundary rejects extra keys and wrong types", () => {
  const source = memoryScenarios.confirmed.facts[0].source;
  const field = {
    id: "f",
    label: "Name",
    type: "text",
    value: "",
    options: [],
    required: false,
    maxLength: -1,
    pattern: "",
    min: "",
    max: "",
    signature: "s",
    touched: false,
  };
  const task = {
    schemaVersion: 1,
    id: "t",
    epoch: 0,
    pageId: "p",
    tabId: 1,
    url: "https://example.invalid",
    status: "preview",
    proposals: [],
    missing: [],
    authorized: false,
  };
  const sync = {
    schemaVersion: 1,
    opId: "op",
    deviceId: "d",
    vaultEpoch: 0,
    noteId: memoryScenarios.confirmed.id,
    baseRevision: 0,
    memory: memoryScenarios.confirmed,
  };
  for (const [validate, value] of [
    [validateSource, source],
    [validateField, field],
    [validateTask, task],
    [validateSync, sync],
  ] as const) {
    expect(validate(value)).toBe(true);
    expect(validate({ ...value, arbitrary: true })).toBe(false);
    expect(validate(null)).toBe(false);
  }
});
