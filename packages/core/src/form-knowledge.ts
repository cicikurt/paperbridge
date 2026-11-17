import {
  validateFormKnowledge,
  validateMemory,
  type FactKey,
  type FormKnowledge,
  type Memory,
} from "@paperbridge/contracts";
import { eligible, validDate, withDetectedConflicts } from "./policy";

export interface CriterionEvaluation {
  criterionId: string;
  label: string;
  key: FactKey;
  status: "matched" | "not-matched" | "unknown";
  reason: string;
  expected: string;
  evidence?: {
    noteId: string;
    noteRevision: number;
    factId: string;
    sourceId: string;
    sourceRevision: number;
    sourceLabel: string;
    value: string;
  };
}
export interface RuleEvaluation {
  ruleId: string;
  ruleVersion: number;
  ruleFingerprint: string;
  evidenceFingerprint: string;
  evaluatedOn: string;
  status: "ready" | "unavailable";
  reason: string;
  criteria: CriterionEvaluation[];
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
async function fingerprint(value: unknown) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical(value)),
  );
  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Cheap guard shared with UI; run before cloning, stringifying or hashing. */
export function formKnowledgeInputsWithinLimit(
  rule: unknown,
  notes: unknown,
): boolean {
  if (
    !rule ||
    typeof rule !== "object" ||
    !Array.isArray(notes) ||
    notes.length > 1_000
  )
    return false;
  const spec = rule as Record<string, unknown>;
  if (!Array.isArray(spec.criteria) || spec.criteria.length > 10) return false;
  let characters = 0;
  let facts = 0;
  const countStrings = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return false;
    for (const item of Object.values(value))
      if (typeof item === "string") characters += item.length;
    return characters <= 2_000_000;
  };
  if (!countStrings(spec) || !countStrings(spec.source)) return false;
  for (const criterion of spec.criteria)
    if (!countStrings(criterion)) return false;
  for (const note of notes) {
    if (!countStrings(note) || !Array.isArray(note.facts)) return false;
    facts += note.facts.length;
    if (facts > 2_000) return false;
    for (const fact of note.facts) {
      if (!countStrings(fact) || !countStrings(fact.source)) return false;
    }
  }
  return true;
}

/** Local, display-only comparison. Neither a qualification decision nor an execution grant. */
export async function evaluateFormKnowledge(
  input: unknown,
  notes: Memory[],
  today = new Date().toISOString().slice(0, 10),
): Promise<RuleEvaluation> {
  const unavailable: RuleEvaluation = {
    ruleId: "",
    ruleVersion: 0,
    ruleFingerprint: "",
    evidenceFingerprint: "",
    evaluatedOn: today,
    status: "unavailable",
    reason: "The demo rules or local evidence are invalid.",
    criteria: [],
  };
  if (!formKnowledgeInputsWithinLimit(input, notes))
    return {
      ...unavailable,
      reason:
        "The local comparison exceeds its input limits or has an invalid shape. Reduce the evidence and try again.",
    };
  if (
    !validateFormKnowledge(input) ||
    !Array.isArray(notes) ||
    notes.length > 1_000 ||
    notes.some((note) => !validateMemory(note)) ||
    !validDate(today)
  )
    return unavailable;
  // Capture before hashing: the caller cannot mutate policy/evidence during await.
  const rule = structuredClone(input) as FormKnowledge;
  const evidence = structuredClone(notes);
  const datesValid =
    validDate(rule.validFrom) &&
    validDate(rule.validUntil) &&
    rule.validFrom <= rule.validUntil;
  if (
    !datesValid ||
    new Set(rule.criteria.map((criterion) => criterion.id)).size !==
      rule.criteria.length ||
    rule.criteria.some(
      (criterion) =>
        !criterion.expected.trim() ||
        (criterion.operator === "dateOnOrBefore" &&
          !validDate(criterion.expected)),
    )
  )
    return unavailable;
  const [ruleFingerprint, evidenceFingerprint] = await Promise.all([
    fingerprint(rule),
    fingerprint(evidence),
  ]);
  const base = {
    ...unavailable,
    ruleId: rule.id,
    ruleVersion: rule.version,
    ruleFingerprint,
    evidenceFingerprint,
  };
  if (today < rule.validFrom || today > rule.validUntil)
    return {
      ...base,
      reason: "These demo rules are outside their stated validity period.",
    };
  const candidates = withDetectedConflicts(evidence, today)
    .filter((note) => !note.deleted)
    .flatMap((note) => note.facts.map((fact) => ({ note, fact })));
  const factCounts = new Map<string, number>();
  const noteCounts = new Map<string, number>();
  for (const note of evidence)
    if (!note.deleted) {
      noteCounts.set(note.id, (noteCounts.get(note.id) ?? 0) + 1);
      for (const fact of note.facts)
        factCounts.set(fact.id, (factCounts.get(fact.id) ?? 0) + 1);
    }
  const criteria: CriterionEvaluation[] = rule.criteria.map((criterion) => {
    const base: CriterionEvaluation = {
      criterionId: criterion.id,
      label: criterion.label,
      key: criterion.key,
      status: "unknown",
      reason: "No unique, current, confirmed self fact is available.",
      expected: criterion.expected,
    };
    const matches = candidates.filter(
      ({ fact }) => fact.key === criterion.key && eligible(fact, today),
    );
    if (matches.length !== 1) return base;
    const { note, fact } = matches[0]!;
    if (factCounts.get(fact.id) !== 1 || noteCounts.get(note.id) !== 1)
      return {
        ...base,
        reason: "Duplicate evidence identifiers require review.",
      };
    if (criterion.operator === "dateOnOrBefore" && !validDate(fact.value))
      return {
        ...base,
        reason: "The local fact is not a valid calendar date.",
      };
    const matched =
      criterion.operator === "equals"
        ? fact.value.trim() === criterion.expected.trim()
        : fact.value <= criterion.expected;
    return {
      ...base,
      status: matched ? "matched" : "not-matched",
      reason: matched
        ? "The confirmed local fact matches this synthetic criterion."
        : "The confirmed local fact does not match this synthetic criterion.",
      evidence: {
        noteId: note.id,
        noteRevision: note.revision,
        factId: fact.id,
        sourceId: fact.source.id,
        sourceRevision: fact.source.revision,
        sourceLabel: fact.source.label,
        value: fact.value,
      },
    };
  });
  return {
    ...base,
    status: "ready",
    reason:
      "Synthetic demo comparison only; this does not determine application eligibility.",
    criteria,
  };
}

export async function isEvaluationCurrent(
  result: RuleEvaluation,
  rule: unknown,
  notes: Memory[],
  today = new Date().toISOString().slice(0, 10),
): Promise<boolean> {
  if (result.status !== "ready" || result.evaluatedOn !== today) return false;
  const current = await evaluateFormKnowledge(rule, notes, today);
  return (
    current.status === "ready" &&
    current.ruleFingerprint === result.ruleFingerprint &&
    current.evidenceFingerprint === result.evidenceFingerprint &&
    current.ruleVersion === result.ruleVersion &&
    current.ruleId === result.ruleId &&
    canonical(current.criteria) === canonical(result.criteria)
  );
}
