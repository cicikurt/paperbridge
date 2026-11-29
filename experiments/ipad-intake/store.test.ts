import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateRecords,
  exportRecords,
  loadRecords,
  saveRecords,
  storageKey,
} from "./store.ts";
const fixture = () => [
  {
    id: "example",
    sourceLabel: "Example source",
    digest: "a".repeat(64),
    kind: "sample" as const,
    savedAt: "2026-11-21T00:00:00Z",
    facts: [
      {
        key: "name" as const,
        value: "Alex Example",
        excerpt: "Name: Alex Example",
        page: 1,
        line: 1,
      },
    ],
  },
];
test("exports only the confirmed format, with exact source evidence", () => {
  const data = JSON.parse(exportRecords(fixture()));
  assert.equal(data.format, "paperbridge-ipad-experiment");
  assert.equal(data.records[0].facts[0].excerpt, "Name: Alex Example");
  assert.throws(() =>
    exportRecords([{ ...fixture()[0], rawDocument: "unapproved" }] as never),
  );
});
test("rejects conflicting selections, unknown keys, empty values and invalid locations", () => {
  for (const f of [
    { ...fixture()[0].facts[0], value: " " },
    { ...fixture()[0].facts[0], key: "password" },
    { ...fixture()[0].facts[0], page: 0 },
    { ...fixture()[0].facts[0], line: 0 },
  ]) {
    assert.throws(() => validateRecords([{ ...fixture()[0], facts: [f] }]));
  }
  assert.throws(() =>
    validateRecords([
      {
        ...fixture()[0],
        facts: [...fixture()[0].facts, ...fixture()[0].facts],
      },
    ]),
  );
  assert.throws(() => validateRecords(Array(21).fill(fixture()[0])));
});
test("corrupt persisted records fail closed without clearing or overwriting", () => {
  const data = new Map([[storageKey, "{bad"]]);
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  } as unknown as Storage;
  assert.throws(() => loadRecords(storage));
  assert.equal(data.get(storageKey), "{bad");
  assert.throws(() => saveRecords(storage, [{ ...fixture()[0], facts: [] }]));
  assert.equal(data.get(storageKey), "{bad");
  saveRecords(storage, fixture());
  assert.deepEqual(loadRecords(storage), fixture());
});
test("storage quota failure propagates rather than pretending to save", () => {
  const storage = {
    setItem: () => {
      throw new Error("quota");
    },
  } as unknown as Storage;
  assert.throws(() => saveRecords(storage, fixture()), /quota/);
});

test("TXT records preserve their source kind through export and validation", () => {
  const records = [{...fixture()[0], kind: "text" as const, sourceLabel: "ordinary.txt"}];
  assert.equal(validateRecords(JSON.parse(exportRecords(records)).records)[0].kind, "text");
});
