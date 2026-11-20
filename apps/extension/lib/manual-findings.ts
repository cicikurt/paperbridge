import type { Fact, Memory, Source } from "@paperbridge/contracts";
import { reviewInputsWithinLimit } from "./manual-review";

export interface FactRef {
  noteId: string;
  noteRevision: number;
  factId: string;
  fact: Fact;
}
export type ReviewFinding =
  | { id: string; kind: "explicit-expiry"; validUntil: string; refs: FactRef[] }
  | {
      id: string;
      kind: "shared-source";
      source: Source;
      subject: Fact["subject"];
      context: string;
      validUntil: string;
      refs: FactRef[];
    };
export interface FindingsScan {
  scanId: string;
  evaluatedOn: string;
  findings: ReviewFinding[];
  skipped: { reason: string; count: number }[];
  limited: boolean;
}

function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day
  );
}
const identity = (ref: FactRef) => [ref.noteId, ref.noteRevision, ref.factId];
function findingId(kind: ReviewFinding["kind"], refs: FactRef[]) {
  return JSON.stringify([kind, refs.map(identity)]);
}

/** Read-only observations. No eligibility, confirmation, source or memory is changed. */
export function findReviewFindings(
  notes: Memory[],
  today: string,
): ReviewFinding[] {
  if (!validDay(today)) throw new Error("INVALID_DATE");
  if (!reviewInputsWithinLimit(notes)) throw new Error("REVIEW_LIMIT");
  const findings: ReviewFinding[] = [];
  const sources = new Map<string, FactRef[]>();
  const metadata = new Map<string, string>();
  const inconsistent = new Set<string>();
  for (const note of notes) {
    if (note.deleted) continue;
    for (const fact of note.facts) {
      const ref: FactRef = {
        noteId: note.id,
        noteRevision: note.revision,
        factId: fact.id,
        fact: structuredClone(fact),
      };
      if (
        fact.validUntil &&
        validDay(fact.validUntil) &&
        fact.validUntil < today
      ) {
        findings.push({
          id: findingId("explicit-expiry", [ref]),
          kind: "explicit-expiry",
          validUntil: fact.validUntil,
          refs: [ref],
        });
      }
      const sourceId = JSON.stringify([fact.source.id, fact.source.revision]);
      const sourceMetadata = JSON.stringify([
        fact.source.label,
        fact.source.available,
      ]);
      if (metadata.has(sourceId) && metadata.get(sourceId) !== sourceMetadata)
        inconsistent.add(sourceId);
      metadata.set(sourceId, sourceMetadata);
      // "other" does not identify a specific person, so it cannot establish a relationship.
      if (
        fact.subject === "other" ||
        !fact.source.available ||
        !fact.source.label.trim() ||
        (fact.validUntil && !validDay(fact.validUntil))
      )
        continue;
      const groupKey = JSON.stringify([
        sourceId,
        fact.subject,
        fact.context,
        fact.validUntil,
      ]);
      const group = sources.get(groupKey);
      if (group) group.push(ref);
      else sources.set(groupKey, [ref]);
    }
  }
  for (const refs of sources.values()) {
    if (refs.length < 2) continue;
    const fact = refs[0]!.fact;
    if (
      inconsistent.has(JSON.stringify([fact.source.id, fact.source.revision]))
    )
      continue;
    findings.push({
      id: findingId("shared-source", refs),
      kind: "shared-source",
      source: structuredClone(fact.source),
      subject: fact.subject,
      context: fact.context,
      validUntil: fact.validUntil,
      refs,
    });
  }
  if (findings.length > 1000) throw new Error("REVIEW_LIMIT");
  return findings;
}
