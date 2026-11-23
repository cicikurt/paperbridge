import type { Fact, Memory } from "@paperbridge/contracts";
export const admissionsStatus = "demo-admissions";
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
  scope = "general",
) {
  return (
    !f.conflict &&
    evidencedFact(f) &&
    f.context === scope &&
    (!f.validUntil || f.validUntil >= today)
  );
}
export function evidencedFact(f: Fact) {
  return f.subject === "self" && f.confirmed && !f.sensitive &&
    (f.context === "general" || (f.key === "status" && f.context === admissionsStatus)) &&
    f.source.available && !!f.source.label.trim() && !!f.value.trim() &&
    (!f.validUntil || validDate(f.validUntil));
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
  const groups = new Map<string, Fact[]>();
  for (const note of notes) {
    if (note.deleted) continue;
    for (const fact of note.facts) {
      if (!eligible({ ...fact, conflict: false }, today, fact.context)) continue;
      const key = `${fact.key}:${fact.context}`;
      groups.set(key, [...(groups.get(key) ?? []), fact]);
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
      blocked.has(`${fact.key}:${fact.context}`) && eligible({ ...fact, conflict: false }, today, fact.context)
        ? { ...fact, conflict: true }
        : fact,
    ),
  }));
}

export function notesForPurpose(notes: Memory[], purpose: string) {
  const scopedStatus = purpose === admissionsStatus && notes.some((note) =>
    !note.deleted && note.facts.some((fact) => eligible({ ...fact, conflict: false }, undefined, admissionsStatus)),
  );
  return withDetectedConflicts(notes).map((note) => ({
    ...note,
    facts: note.facts.filter((fact) => fact.context === (fact.key === "status" && scopedStatus ? admissionsStatus : "general")),
  }));
}
