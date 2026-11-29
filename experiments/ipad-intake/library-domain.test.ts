import { test } from "node:test";
import assert from "node:assert/strict";
test("sample provenance requires example relation in both live and historic assignments", () => {
  const state = fixture();
  state.entries[0].source.kind = "sample";
  state.people[0].relation = "example";
  assert.doesNotThrow(() => validateLibrary(state));
  for (const relation of ["self", "other", "unknown"] as const) {
    const bad = structuredClone(state);
    bad.people[0].relation = relation;
    assert.throws(() => validateLibrary(bad));
  }
  state.people.push({
    id: "second-example",
    name: "Another example",
    relation: "example",
  });
  const changed = updateEntry(state, state.entries[0].id, 1, {
    personId: "second-example",
  });
  changed.people[0].relation = "self";
  assert.throws(
    () => validateLibrary(changed),
    "old example assignment must remain safe",
  );
});
test("entry source cannot be replaced or misattributed via direct historic state validation", () => {
  const state = fixture(),
    entry = state.entries[0];
  for (const source of [
    { ...entry.source, digest: "b".repeat(64) },
    { ...entry.source, label: "Another source" },
    { ...entry.source, kind: "text" as const },
  ])
    assert.throws(
      () => updateEntry(state, entry.id, 1, { source }),
      /IMMUTABLE_ENTRY_SOURCE/,
    );
  const changed = updateEntry(state, entry.id, 1, { title: "Edited" });
  changed.entries[0].source.digest = "b".repeat(64);
  assert.throws(() => validateLibrary(changed));
  assert.equal(state.entries[0].source.digest, "a".repeat(64));
});
import {
  emptyLibrary,
  importLegacy,
  validateLibrary,
  createEntry,
  updateEntry,
  deleteEntry,
  restoreEntry,
  type LibraryState,
} from "./library-domain.ts";
export const fixture = (): LibraryState =>
  importLegacy([
    {
      id: "legacy-one",
      sourceLabel: "Synthetic.pdf",
      digest: "a".repeat(64),
      kind: "pdf",
      savedAt: "2026-11-22T00:00:00Z",
      facts: [
        {
          key: "custom:employer",
          value: "Example Org",
          excerpt: "Employer: Example Org",
          page: 1,
          line: 2,
        },
      ],
    },
  ]);
test("legacy import preserves ids and provenance, subject remains unknown and samples remain examples", () => {
  const state = fixture();
  assert.equal(state.entries[0].id, "legacy-one");
  assert.equal(state.people[0].relation, "unknown");
  assert.equal(state.entries[0].facts[0].extractedValue, "Example Org");
  assert.equal(state.entries[0].facts[0].id, fixture().entries[0].facts[0].id);
  assert.equal(state.entries[0].facts[0].line, 2);
});
test("edits are immutable, CAS checked, audited, and deletion keeps evidence", () => {
  const old = fixture(),
    changed = updateEntry(old, "legacy-one", 1, {
      title: "Employment",
      updatedAt: "2026-11-23T00:00:00.000Z",
    });
  assert.equal(old.entries[0].revision, 1);
  assert.equal(changed.entries[0].revision, 2);
  assert.deepEqual(
    changed.entries[0].history[0],
    (({ history: _, ...snapshot }) => {
      void _;
      return snapshot;
    })(old.entries[0]),
  );
  assert.throws(
    () => updateEntry(changed, "legacy-one", 1, { title: "stale" }),
    /CONFLICT/,
  );
  const deleted = deleteEntry(
    changed,
    "legacy-one",
    2,
    "2026-11-24T00:00:00.000Z",
  );
  assert.equal(deleted.entries[0].deleted, true);
  assert.equal(deleted.entries[0].facts[0].value, "Example Org");
  assert.equal(deleted.entries[0].history.length, 2);
  assert.throws(
    () => updateEntry(deleted, "legacy-one", 3, { title: "resurrect" }),
    /CONFLICT/,
  );
  const restored = restoreEntry(
    deleted,
    "legacy-one",
    3,
    "2026-11-25T00:00:00.000Z",
  );
  assert.equal(restored.entries[0].deleted, false);
  assert.equal(restored.entries[0].history[2].deleted, true);
  assert.throws(
    () => restoreEntry(restored, "legacy-one", 4, "2026-11-25T00:00:00.000Z"),
    /CONFLICT/,
  );
});
test("dates validate calendar/order and current employment cannot have end date", () => {
  for (const patch of [
    { startDate: "2026-02-30" },
    { startDate: "2026-12-01", endDate: "2025-01-01" },
    { current: true, endDate: "2026-12-01" },
  ])
    assert.throws(() => updateEntry(fixture(), "legacy-one", 1, patch));
  assert.equal(
    updateEntry(fixture(), "legacy-one", 1, {
      startDate: "2024-02-29",
      current: true,
    }).entries[0].current,
    true,
  );
});
test("multiple entries may share keys, one entry cannot; original source cannot be rewritten", () => {
  const state = fixture(),
    { history: _, revision: __, deleted: ___, ...input } = state.entries[0];
  void _;
  void __;
  void ___;
  assert.equal(
    createEntry(state, { ...input, id: "second" }).entries.length,
    2,
  );
  assert.throws(() => createEntry(state, input));
  assert.throws(() =>
    updateEntry(state, "legacy-one", 1, {
      facts: [
        state.entries[0].facts[0],
        { ...state.entries[0].facts[0], id: "other" },
      ],
    }),
  );
  assert.throws(
    () =>
      updateEntry(state, "legacy-one", 1, {
        facts: [{ ...state.entries[0].facts[0], extractedValue: "Fake" }],
      }),
    /IMMUTABLE/,
  );
});
test("retention bounds reject without truncating history and sync accepts only bounded JSON", () => {
  let state = fixture();
  for (let n = 1; n <= 50; n++)
    state = updateEntry(state, "legacy-one", n, { title: `Revision ${n}` });
  assert.equal(state.entries[0].history.length, 50);
  assert.throws(() =>
    updateEntry(state, "legacy-one", 51, { title: "overflow" }),
  );
  assert.equal(state.entries[0].history.length, 50);
  const bad = emptyLibrary();
  bad.sync.self = bad;
  assert.throws(() => validateLibrary(bad));
  assert.throws(() =>
    validateLibrary({ ...emptyLibrary(), sync: { secret: undefined } }),
  );
  assert.throws(() =>
    validateLibrary({
      ...emptyLibrary(),
      sync: { oversize: "x".repeat(8 * 1024 * 1024) },
    }),
  );
});
