import { validateRecords, type SavedFact, type SavedRecord } from "./store.ts";

export interface Person {
  id: string;
  name: string;
  relation: "self" | "other" | "example" | "unknown";
}
export interface LibraryFact extends SavedFact {
  id: string;
  extractedValue: string;
}
export interface EntrySnapshot {
  id: string;
  revision: number;
  title: string;
  category: "profile" | "employment" | "education" | "address" | "other";
  personId: string;
  startDate: string;
  endDate: string;
  current: boolean;
  facts: LibraryFact[];
  source: { label: string; digest: string; kind: SavedRecord["kind"] };
  deleted: boolean;
  updatedAt: string;
}
export interface Entry extends EntrySnapshot {
  history: EntrySnapshot[];
}
export interface LibraryState {
  version: 1;
  revision: number;
  people: Person[];
  entries: Entry[];
  sync: Record<string, unknown>;
}
export type EntryInput = Omit<Entry, "revision" | "history" | "deleted">;
export type EntryPatch = Partial<Omit<EntryInput, "id">>;
export const libraryLimits = {
  people: 100,
  entries: 200,
  facts: 50,
  history: 50,
  bytes: 8 * 1024 * 1024,
} as const;
function fail(): never {
  throw new Error("INVALID_LIBRARY_OR_LIMIT");
}
const object = (v: unknown): v is Record<string, unknown> =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype ||
    Object.getPrototypeOf(v) === null);
function exact(
  value: unknown,
  keys: string[],
): asserts value is Record<string, unknown> {
  if (
    !object(value) ||
    Object.keys(value).length !== keys.length ||
    !Object.keys(value).every((k) => keys.includes(k))
  )
    fail();
}
const text = (v: unknown, limit: number) =>
  typeof v === "string" && !!v.trim() && v.length <= limit && !v.includes("\0");
const integer = (v: unknown, min = 0) =>
  Number.isSafeInteger(v) && (v as number) >= min;
function date(value: unknown): boolean {
  if (value === "") return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const parsed = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}
function timestamp(value: unknown): boolean {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}
const snapshotKeys = [
  "id",
  "revision",
  "title",
  "category",
  "personId",
  "startDate",
  "endDate",
  "current",
  "facts",
  "source",
  "deleted",
  "updatedAt",
];
function checkSnapshot(
  value: unknown,
  people: Set<string>,
  withHistory = false,
): asserts value is EntrySnapshot {
  exact(value, withHistory ? [...snapshotKeys, "history"] : snapshotKeys);
  if (
    !text(value.id, 80) ||
    !integer(value.revision, 1) ||
    !text(value.title, 200) ||
    !["profile", "employment", "education", "address", "other"].includes(
      String(value.category),
    ) ||
    typeof value.personId !== "string" ||
    !people.has(value.personId) ||
    !date(value.startDate) ||
    !date(value.endDate) ||
    (value.startDate &&
      value.endDate &&
      String(value.startDate) > String(value.endDate)) ||
    typeof value.current !== "boolean" ||
    (value.current && value.endDate !== "") ||
    typeof value.deleted !== "boolean" ||
    !timestamp(value.updatedAt)
  )
    fail();
  exact(value.source, ["label", "digest", "kind"]);
  if (!Array.isArray(value.facts)) fail();
  const factIds = new Set<string>();
  const facts = value.facts.map((f) => {
    exact(f, [
      "id",
      "extractedValue",
      "key",
      "value",
      "excerpt",
      "page",
      "line",
    ]);
    if (
      !text(f.id, 128) ||
      !text(f.extractedValue, 2000) ||
      factIds.has(f.id as string)
    )
      fail();
    factIds.add(f.id as string);
    const { id: _id, extractedValue: _extracted, ...legacy } = f;
    void _id;
    void _extracted;
    return legacy;
  });
  validateRecords([
    {
      id: value.id,
      sourceLabel: value.source.label,
      digest: value.source.digest,
      kind: value.source.kind,
      savedAt: value.updatedAt,
      facts,
    },
  ]);
}
/** Reject non-JSON values and cycles; bounded traversal before serialization. */
function boundedJSON(value: unknown): void {
  let size = 0,
    nodes = 0;
  const ancestors = new Set<object>();
  function visit(v: unknown, depth: number) {
    if (++nodes > 400000 || depth > 30) fail();
    if (typeof v === "string") size += v.length * 3 + 2;
    else if (
      v === null ||
      typeof v === "boolean" ||
      (typeof v === "number" && Number.isFinite(v))
    )
      size += 24;
    else if (Array.isArray(v) || object(v)) {
      if (ancestors.has(v)) fail();
      ancestors.add(v);
      for (const [k, child] of Object.entries(v)) {
        size += k.length * 3 + 4;
        visit(child, depth + 1);
      }
      ancestors.delete(v);
    } else fail();
    if (size > libraryLimits.bytes) fail();
  }
  visit(value, 0);
  if (
    new TextEncoder().encode(JSON.stringify(value)).length > libraryLimits.bytes
  )
    fail();
}
export function emptyLibrary(): LibraryState {
  return { version: 1, revision: 0, people: [], entries: [], sync: {} };
}
export function validateLibrary(value: unknown): LibraryState {
  boundedJSON(value);
  exact(value, ["version", "revision", "people", "entries", "sync"]);
  if (
    value.version !== 1 ||
    !integer(value.revision) ||
    !Array.isArray(value.people) ||
    value.people.length > libraryLimits.people ||
    !Array.isArray(value.entries) ||
    value.entries.length > libraryLimits.entries ||
    !object(value.sync)
  )
    fail();
  const people = new Set<string>(),
    ids = new Set<string>();
  const relations = new Map<string, unknown>();
  for (const p of value.people) {
    exact(p, ["id", "name", "relation"]);
    if (
      !text(p.id, 80) ||
      !text(p.name, 200) ||
      !["self", "other", "example", "unknown"].includes(String(p.relation)) ||
      people.has(p.id as string)
    )
      fail();
    people.add(p.id as string);
    relations.set(p.id as string, p.relation);
  }
  for (const entry of value.entries) {
    checkSnapshot(entry, people, true);
    const history = (entry as Entry).history;
    if (
      ids.has(entry.id) ||
      !Array.isArray(history) ||
      history.length > libraryLimits.history ||
      history.length !== entry.revision - 1
    )
      fail();
    ids.add(entry.id);
    if (
      entry.source.kind === "sample" &&
      relations.get(entry.personId) !== "example"
    )
      fail();
    history.forEach((old, index) => {
      checkSnapshot(old, people);
      if (old.id !== entry.id || old.revision !== index + 1) fail();
      if (
        old.source.kind === "sample" &&
        relations.get(old.personId) !== "example"
      )
        fail();
      if (
        old.source.kind !== entry.source.kind ||
        old.source.digest !== entry.source.digest ||
        old.source.label !== entry.source.label
      )
        fail();
    });
    const originals = new Map<string, LibraryFact>();
    for (const snapshot of [...history, entry])
      for (const fact of snapshot.facts) {
        const original = originals.get(fact.id);
        if (
          original &&
          (original.extractedValue !== fact.extractedValue ||
            original.excerpt !== fact.excerpt ||
            original.page !== fact.page ||
            original.line !== fact.line)
        )
          fail();
        originals.set(fact.id, fact);
      }
  }
  return value as unknown as LibraryState;
}
export function importLegacy(records: SavedRecord[]): LibraryState {
  validateRecords(records);
  const state = emptyLibrary();
  for (const record of records) {
    const personId =
      record.kind === "sample" ? "legacy-example" : "legacy-unknown";
    if (!state.people.some((p) => p.id === personId))
      state.people.push({
        id: personId,
        name: record.kind === "sample" ? "Sample records" : "Person to review",
        relation: record.kind === "sample" ? "example" : "unknown",
      });
    state.entries.push({
      id: record.id,
      revision: 1,
      title: record.sourceLabel,
      category: "other",
      personId,
      startDate: "",
      endDate: "",
      current: false,
      facts: record.facts.map((f, index) => ({
        ...structuredClone(f),
        id: `${record.id}:${index}`,
        extractedValue: f.value,
      })),
      source: {
        label: record.sourceLabel,
        digest: record.digest,
        kind: record.kind,
      },
      deleted: false,
      updatedAt: new Date(record.savedAt).toISOString(),
      history: [],
    });
  }
  return validateLibrary(state);
}
export function createEntry(
  state: LibraryState,
  input: EntryInput,
): LibraryState {
  validateLibrary(state);
  const next = structuredClone(state);
  next.entries.push({
    ...structuredClone(input),
    revision: 1,
    deleted: false,
    history: [],
  });
  return validateLibrary(next);
}
export function updateEntry(
  state: LibraryState,
  id: string,
  expectedRevision: number,
  patch: EntryPatch,
): LibraryState {
  validateLibrary(state);
  if (
    !object(patch) ||
    !Object.keys(patch).every((k) =>
      [
        "title",
        "category",
        "personId",
        "startDate",
        "endDate",
        "current",
        "facts",
        "source",
        "updatedAt",
      ].includes(k),
    )
  )
    fail();
  const next = structuredClone(state),
    entry = next.entries.find((e) => e.id === id);
  if (!entry || entry.revision !== expectedRevision || entry.deleted)
    throw new Error("ENTRY_CONFLICT");
  if (
    patch.source &&
    (patch.source.kind !== entry.source.kind ||
      patch.source.digest !== entry.source.digest ||
      patch.source.label !== entry.source.label)
  )
    throw new Error("IMMUTABLE_ENTRY_SOURCE");
  if (patch.facts)
    for (const fact of patch.facts) {
      const previous = entry.facts.find((old) => old.id === fact.id);
      if (
        previous &&
        (previous.extractedValue !== fact.extractedValue ||
          previous.excerpt !== fact.excerpt ||
          previous.page !== fact.page ||
          previous.line !== fact.line)
      )
        throw new Error("IMMUTABLE_FACT_SOURCE");
    }
  const { history, ...snapshot } = structuredClone(entry);
  Object.assign(entry, structuredClone(patch), {
    revision: entry.revision + 1,
    history: [...history, snapshot],
  });
  return validateLibrary(next);
}
export function deleteEntry(
  state: LibraryState,
  id: string,
  expectedRevision: number,
  updatedAt: string,
): LibraryState {
  const next = updateEntry(state, id, expectedRevision, { updatedAt });
  next.entries.find((e) => e.id === id)!.deleted = true;
  return validateLibrary(next);
}
export function restoreEntry(
  state: LibraryState,
  id: string,
  expectedRevision: number,
  updatedAt: string,
): LibraryState {
  validateLibrary(state);
  const next = structuredClone(state),
    entry = next.entries.find((e) => e.id === id);
  if (!entry || entry.revision !== expectedRevision || !entry.deleted)
    throw new Error("ENTRY_CONFLICT");
  const { history, ...snapshot } = structuredClone(entry);
  Object.assign(entry, {
    deleted: false,
    revision: entry.revision + 1,
    updatedAt,
    history: [...history, snapshot],
  });
  return validateLibrary(next);
}
