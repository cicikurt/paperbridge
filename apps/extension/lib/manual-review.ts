import type { Fact, Memory } from "@paperbridge/contracts";

export interface ReviewProposal {
  noteId: string;
  revision: number;
  keepId: string;
  removeIds: string[];
  fact: Fact;
}
export type ReviewSkipReason =
  | "temporary"
  | "deleted"
  | "sync-linked"
  | "conflict"
  | "ineligible"
  | "no-duplicates";
export interface ReviewScan {
  proposals: ReviewProposal[];
  skipped: { reason: ReviewSkipReason; count: number }[];
  limited: boolean;
}

export function reviewInputsWithinLimit(notes: Memory[]): boolean {
  if (notes.length > 100) return false;
  let facts = 0;
  let characters = 0;
  for (const note of notes) {
    facts += note.facts.length;
    characters += note.id.length + note.markdown.length + note.updatedAt.length;
    if (facts > 1000 || characters > 2_000_000) return false;
    for (const f of note.facts) {
      characters +=
        f.id.length +
        f.key.length +
        f.value.length +
        f.subject.length +
        f.context.length +
        f.validUntil.length +
        f.source.id.length +
        f.source.label.length;
      if (characters > 2_000_000) return false;
    }
  }
  return true;
}

function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const parsed = new Date(`${day}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === day
  );
}

/** Narrow duplicate check only; unlike fill eligibility, examples may be reviewed. */
export function reviewFactEligible(f: Fact, today: string): boolean {
  return (
    validDay(today) &&
    (f.key === "school" || f.key === "major") &&
    (f.subject === "self" || f.subject === "example") &&
    f.confirmed &&
    !f.conflict &&
    !f.sensitive &&
    f.source.available &&
    !!f.value.trim() &&
    !!f.source.label.trim() &&
    (!f.validUntil || (validDay(f.validUntil) && f.validUntil >= today))
  );
}

/** Explicit tuple preserves every current Fact field except identity. No normalization. */
function signature(f: Fact) {
  return JSON.stringify([
    f.key,
    f.value,
    f.subject,
    f.confirmed,
    f.conflict,
    f.sensitive,
    f.context,
    f.validUntil,
    f.source.id,
    f.source.label,
    f.source.revision,
    f.source.available,
  ]);
}

export function proposalsForNote(
  note: Memory,
  now = new Date().toISOString().slice(0, 10),
): ReviewProposal[] {
  if (!validDay(now)) throw new Error("INVALID_DATE");
  if (!reviewInputsWithinLimit([note])) throw new Error("REVIEW_LIMIT");
  if (
    note.deleted ||
    new Set(note.facts.map((f) => f.id)).size !== note.facts.length
  )
    return [];
  const groups = new Map<string, Fact[]>();
  for (const fact of note.facts) {
    if (!reviewFactEligible(fact, now)) continue;
    const key = signature(fact);
    const group = groups.get(key);
    if (group) group.push(fact);
    else groups.set(key, [fact]);
  }
  return [...groups.values()]
    .filter((group) => group.length > 1)
    .map((group) => {
      const fact = group[0]!;
      return {
        noteId: note.id,
        revision: note.revision,
        keepId: fact.id,
        removeIds: group.slice(1).map((f) => f.id),
        fact: structuredClone(fact),
      };
    });
}
