import { validateLibrary, type Entry, type LibraryState, type Person } from "./library-domain.ts";
import { compareImport, type ImportDifference } from "./import-comparison.ts";
import type { SavedRecord } from "./store.ts";

export type GroupSelection = {
  owner: string;
  newName?: string;
  title: string;
  category: Entry["category"];
  startDate: string;
  endDate: string;
  current: boolean;
  facts: (SavedRecord["facts"][number] & { extractedValue: string })[];
};
type Source = Omit<SavedRecord, "id" | "facts">;

export function planGroupedSave(state: LibraryState, selections: GroupSelection[], source: Source) {
  if (!selections.length) throw Error("Select records to save.");
  const next = structuredClone(state);
  const created = new Map<string, Person>();
  const differences: ImportDifference[] = [];
  let added = 0;
  let duplicates = 0;
  const signature = (facts: GroupSelection["facts"]) => JSON.stringify(facts.map(
    ({key, value, extractedValue, page, line, excerpt}) => [key, value, extractedValue, page, line, excerpt],
  ).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  for (const {owner, newName, facts, ...scope} of selections) {
    let person = newName === undefined ? next.people.find(item => item.id === owner) : created.get(owner);
    if (!person && newName?.trim()) {
      person = {id: crypto.randomUUID(), name: newName.trim(), relation: source.kind === "sample" ? "example" : "unknown"};
      created.set(owner, person);
      next.people.push(person);
    }
    if (!person) throw Error("Choose an owner for the record or add a new person.");
    if (!scope.title.trim() || !facts.length) throw Error("Enter a title and select at least one detail for each record.");
    if (new Set(facts.map(fact => fact.key)).size !== facts.length) throw Error("Select only one value per field in each record.");
    const entryScope = { ...scope, personId: person.id };
    const same = next.entries.some(entry => !entry.deleted && entry.personId === person.id &&
      entry.category === scope.category && entry.title === scope.title && entry.startDate === scope.startDate &&
      entry.endDate === scope.endDate && entry.current === scope.current && entry.source.digest === source.digest &&
      entry.source.kind === source.kind && signature(entry.facts) === signature(facts));
    if (same) { duplicates++; continue; }
    const record = { ...source, id: "group-review", facts };
    differences.push(...compareImport(next, entryScope, record));
    next.entries.push({
      ...entryScope, id: crypto.randomUUID(), revision: 1, history: [], deleted: false,
      source: {label: source.sourceLabel, digest: source.digest, kind: source.kind},
      updatedAt: source.savedAt,
      facts: facts.map(fact => ({ ...fact, id: crypto.randomUUID() })),
    });
    added++;
  }
  return { state: validateLibrary(next), added, duplicates, differences };
}
