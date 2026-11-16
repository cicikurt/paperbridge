import { it, expect } from "vitest";
import { memoryScenarios } from "../packages/test-fixtures/scenarios";
import {
  validateMemory,
  validateSource,
  validateField,
  validateTask,
  validateSync,
} from "../packages/contracts/src";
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
