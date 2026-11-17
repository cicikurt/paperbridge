import type { Fact, Memory } from "@paperbridge/contracts";
export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
export function eligible(
  f: Fact,
  today = new Date().toISOString().slice(0, 10),
) {
  return (
    f.subject === "self" &&
    f.confirmed &&
    !f.conflict &&
    !f.sensitive &&
    f.context === "general" &&
    f.source.available &&
    !!f.source.label.trim() &&
    !!f.value.trim() &&
    (!f.validUntil || (validDate(f.validUntil) && f.validUntil >= today))
  );
}
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[*:：]/g, "")
    .trim()
    .replace(/\s+/g, " ");

/** Derived policy only: temporary conflicts must not rewrite durable facts. */
export function withDetectedConflicts(
  notes: Memory[],
  today = new Date().toISOString().slice(0, 10),
): Memory[] {
  const groups = new Map<Fact["key"], Fact[]>();
  for (const note of notes) {
    if (note.deleted) continue;
    for (const fact of note.facts) {
      if (!eligible({ ...fact, conflict: false }, today)) continue;
      groups.set(fact.key, [...(groups.get(fact.key) ?? []), fact]);
    }
  }
  const blocked = new Set(
    [...groups]
      .filter(
        ([, facts]) =>
          facts.some((f) => f.conflict) ||
          new Set(facts.map((f) => f.value.trim())).size > 1,
      )
      .map(([key]) => key),
  );
  return notes.map((note) => ({
    ...note,
    facts: note.facts.map((fact) =>
      blocked.has(fact.key) && eligible({ ...fact, conflict: false }, today)
        ? { ...fact, conflict: true }
        : fact,
    ),
  }));
}
