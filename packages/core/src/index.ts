import {
  eligible,
  validDate,
  normalize,
  notesForPurpose,
} from "./policy";
export {
  eligible,
  validDate,
  normalize,
  withDetectedConflicts,
  notesForPurpose,
  admissionsStatus,
  evidencedFact,
} from "./policy";
export * from "./form-knowledge";
import {
  validateMappings,
  type Fact,
  type Field,
  type Memory,
  type Proposal,
  type Snapshot,
  type Task,
} from "@paperbridge/contracts";
const aliases: Record<Fact["key"], string[]> = {
  name: ["name", "full name", "姓名"],
  email: [
    "email",
    "email address",
    "e-mail",
    "e-mail address",
    "邮箱",
    "电子邮箱",
    "電子郵箱",
  ],
  school: ["school", "university", "学校", "學校"],
  major: [
    "major",
    "field of study",
    "program of study",
    "programme of study",
    "专业",
    "專業",
  ],
  enrollmentDate: [
    "enrollment date",
    "enrolment date",
    "admission date",
    "入学日期",
  ],
  status: ["current status", "status", "当前身份"],
};
export function fieldKey(label: string) {
  return (Object.keys(aliases) as Fact["key"][]).find((key) =>
    aliases[key].includes(normalize(label)),
  );
}
export function valueFor(field: Field, fact: Fact): string | undefined {
  const knownKey = fieldKey(field.label);
  if (knownKey && knownKey !== fact.key) return;
  if (field.type === "email" && fact.key !== "email") return;
  if (field.type === "date" && fact.key !== "enrollmentDate") return;
  if (field.type === "select" || field.type === "radio") {
    const matches = field.options.filter(
      (o) =>
        normalize(o.value) === normalize(fact.value) ||
        normalize(o.label) === normalize(fact.value),
    );
    return matches.length === 1 ? matches[0]!.value : undefined;
  }
  if (field.type === "date" && !validDate(fact.value)) return;
  if (field.maxLength >= 0 && fact.value.length > field.maxLength) return;
  return fact.value;
}
export function plan(
  snapshot: Snapshot,
  notes: Memory[],
  modelOutput?: unknown,
  purpose = "general",
) {
  const candidates = notesForPurpose(notes, purpose)
    .filter((n) => !n.deleted)
    .flatMap((n) =>
      n.facts.filter((f) => eligible(f, undefined, f.context)).map((f) => ({ note: n, fact: f })),
    );
  const idCounts = new Map<string, number>();
  for (const c of candidates)
    idCounts.set(c.fact.id, (idCounts.get(c.fact.id) || 0) + 1);
  const mappings = validateMappings(modelOutput)
    ? (modelOutput as { fieldId: string; factId: string }[])
    : [];
  const proposals: Proposal[] = [];
  const missing: string[] = [];
  for (const field of snapshot.fields) {
    if (field.value || field.touched) {
      missing.push(`${field.label}: existing value preserved`);
      continue;
    }
    let matches = candidates.filter((c) =>
      aliases[c.fact.key].includes(normalize(field.label)),
    );
    const hints = mappings.filter((m) => m.fieldId === field.id);
    // A model may resolve ambiguous labels, never contradictory facts for a known key.
    if (matches.length === 0 && hints.length === 1)
      matches = candidates.filter((c) => c.fact.id === hints[0]!.factId && c.fact.context === "general");
    if (matches.length !== 1 || idCounts.get(matches[0]!.fact.id) !== 1) {
      missing.push(`${field.label}: missing or conflicting information`);
      continue;
    }
    const { note, fact } = matches[0]!;
    const value = valueFor(field, fact);
    if (value === undefined) {
      missing.push(`${field.label}: incompatible format`);
      continue;
    }
    proposals.push({
      fieldId: field.id,
      factId: fact.id,
      noteId: note.id,
      revision: note.revision,
      sourceRevision: fact.source.revision,
      value,
      expectedValue: field.value,
      signature: field.signature,
    });
  }
  return { proposals, missing };
}
export function canExecute(
  task: Task,
  epoch: number,
  snapshot: Snapshot,
  proposal: Proposal,
  note?: Memory,
  purpose = "general",
): boolean {
  const field = snapshot.fields.find((f) => f.id === proposal.fieldId);
  const fact = note?.facts.find((f) => f.id === proposal.factId);
  return (
    task.authorized &&
    ["authorized", "running"].includes(task.status) &&
    task.epoch === epoch &&
    task.pageId === snapshot.pageId &&
    task.url === snapshot.url &&
    !!field &&
    !field.touched &&
    field.value === proposal.expectedValue &&
    field.signature === proposal.signature &&
    !!note &&
    !note.deleted &&
    note.revision === proposal.revision &&
    !!fact &&
    (fact.context === "general" || (fact.context === purpose && fieldKey(field.label) === "status")) &&
    eligible(fact, undefined, fact.context) &&
    fact.source.revision === proposal.sourceRevision &&
    valueFor(field, fact) === proposal.value
  );
}
export function transition(task: Task, status: Task["status"]): Task {
  return {
    ...task,
    epoch: task.epoch + 1,
    status,
    authorized: status === "authorized",
  };
}
