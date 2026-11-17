import { describe, expect, it } from "vitest";
import type { FormKnowledge } from "../packages/contracts/src";
import { validateFormKnowledge } from "../packages/contracts/src";
import {
  evaluateFormKnowledge,
  isEvaluationCurrent,
  formKnowledgeInputsWithinLimit,
} from "../packages/core/src";
import { demoMemory } from "../packages/test-fixtures";

const rule: FormKnowledge = {
  schemaVersion: 1,
  id: "demo",
  version: 1,
  title: "Synthetic demo",
  validFrom: "2026-01-01",
  validUntil: "2027-12-31",
  source: {
    kind: "team-authored",
    title: "Team demo",
    author: "PaperBridge team",
    revision: 1,
    provenance: "Synthetic, independently authored",
  },
  criteria: [
    {
      id: "major",
      label: "Demo major",
      key: "major",
      operator: "equals",
      expected: "Computer Science",
    },
    {
      id: "date",
      label: "Demo cutoff",
      key: "enrollmentDate",
      operator: "dateOnOrBefore",
      expected: "2026-12-31",
    },
  ],
};
const day = "2026-11-16";
const evaluate = (
  r: unknown = rule,
  notes = [structuredClone(demoMemory)],
  today = day,
) => evaluateFormKnowledge(r, notes, today);
describe("independent synthetic form rules", () => {
  it("rejects aggregate fact and string limits before fingerprinting or comparison", async () => {
    const manyFacts = Array.from({ length: 21 }, (_, i) => ({
      ...structuredClone(demoMemory),
      id: `note-${i}`,
      facts: Array.from({ length: 100 }, () =>
        structuredClone(demoMemory.facts[0]!),
      ),
    }));
    expect(formKnowledgeInputsWithinLimit(rule, manyFacts)).toBe(false);
    expect((await evaluate(rule, manyFacts)).status).toBe("unavailable");
    const largeText = Array.from({ length: 21 }, (_, i) => ({
      ...structuredClone(demoMemory),
      id: `note-${i}`,
      markdown: "x".repeat(100_000),
    }));
    expect(formKnowledgeInputsWithinLimit(rule, largeText)).toBe(false);
    expect((await evaluate(rule, largeText)).status).toBe("unavailable");
  });
  it("validates a narrow team-authored rule schema and rejects search-content ingress", () => {
    expect(validateFormKnowledge(rule)).toBe(true);
    for (const invalid of [
      { ...rule, grounding: {} },
      { ...rule, source: { ...rule.source, kind: "google-search" } },
      { ...rule, criteria: [{ ...rule.criteria[0], operator: "run" }] },
      {
        ...rule,
        criteria: [{ ...rule.criteria[0], operator: "dateOnOrBefore" }],
      },
    ])
      expect(validateFormKnowledge(invalid)).toBe(false);
  });
  it("compares locally with exact evidence and SHA256 fingerprints", async () => {
    const result = await evaluate();
    expect(result.status).toBe("ready");
    expect(result.criteria.map((item) => item.status)).toEqual([
      "matched",
      "matched",
    ]);
    expect(result.criteria[0]!.evidence).toMatchObject({
      factId: "demo-major",
      noteRevision: 1,
      sourceRevision: 1,
      value: "Computer Science",
    });
    expect(result.ruleFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(result.evidenceFingerprint).not.toContain("Alex");
    expect(await isEvaluationCurrent(result, rule, [demoMemory], day)).toBe(
      true,
    );
  });
  it("reports mismatch separately from missing information and does not normalize away punctuation", async () => {
    const notes = [structuredClone(demoMemory)];
    notes[0]!.facts.find((fact) => fact.key === "major")!.value =
      "Computer Science*";
    notes[0]!.facts = notes[0]!.facts.filter(
      (fact) => fact.key !== "enrollmentDate",
    );
    expect(
      (await evaluate(rule, notes)).criteria.map((item) => item.status),
    ).toEqual(["not-matched", "unknown"]);
  });
  it.each([
    "other",
    "example",
    "unconfirmed",
    "sensitive",
    "conflict",
    "unavailable",
    "expired",
    "context",
  ])("does not use %s facts", async (condition) => {
    const notes = [structuredClone(demoMemory)];
    const fact = notes[0]!.facts.find((fact) => fact.key === "major")!;
    if (condition === "other" || condition === "example")
      fact.subject = condition;
    if (condition === "unconfirmed") fact.confirmed = false;
    if (condition === "sensitive") fact.sensitive = true;
    if (condition === "conflict") fact.conflict = true;
    if (condition === "unavailable") fact.source.available = false;
    if (condition === "expired") fact.validUntil = "2026-11-15";
    if (condition === "context") fact.context = "unrelated";
    expect((await evaluate(rule, notes)).criteria[0]!.status).toBe("unknown");
  });
  it("rejects conflicting and duplicate identities even across documents", async () => {
    const first = structuredClone(demoMemory);
    const second = structuredClone(demoMemory);
    second.id = "other-note";
    second.facts = second.facts.filter((f) => f.key === "major");
    second.facts[0]!.id = "other-major";
    second.facts[0]!.value = "Art";
    expect((await evaluate(rule, [first, second])).criteria[0]!.status).toBe(
      "unknown",
    );
    second.facts[0]!.value = "Computer Science";
    expect((await evaluate(rule, [first, second])).criteria[0]!.status).toBe(
      "unknown",
    );
    second.facts[0]!.confirmed = false;
    second.facts[0]!.id = "demo-major";
    expect((await evaluate(rule, [first, second])).criteria[0]!.status).toBe(
      "unknown",
    );
  });
  it("uses the same injected date for conflict and eligibility checks", async () => {
    const first = structuredClone(demoMemory);
    const other = structuredClone(demoMemory);
    other.id = "future-expiry";
    other.facts = [
      {
        ...other.facts.find((f) => f.key === "major")!,
        id: "future-major",
        value: "Art",
        validUntil: "2026-01-15",
      },
    ];
    expect(
      (await evaluate(rule, [first, other], "2026-01-10")).criteria[0]!.status,
    ).toBe("unknown");
    expect(
      (await evaluate(rule, [first, other], "2026-02-10")).criteria[0]!.status,
    ).toBe("matched");
  });
  it("rejects expired rules, impossible dates, duplicate criteria and wrong date facts", async () => {
    expect((await evaluate(rule, [demoMemory], "2028-01-01")).status).toBe(
      "unavailable",
    );
    expect((await evaluate({ ...rule, validFrom: "2026-02-30" })).status).toBe(
      "unavailable",
    );
    expect(
      (
        await evaluate({
          ...rule,
          criteria: [rule.criteria[0], rule.criteria[0]],
        })
      ).status,
    ).toBe("unavailable");
    const notes = [structuredClone(demoMemory)];
    notes[0]!.facts.find((f) => f.key === "enrollmentDate")!.value =
      "2026-02-30";
    expect((await evaluate(rule, notes)).criteria[1]!.status).toBe("unknown");
  });
  it("invalidates old suggestions on version, same-version content, evidence, source and day changes", async () => {
    const result = await evaluate();
    for (const nextRule of [
      { ...rule, version: 2 },
      { ...rule, title: "Changed without version bump" },
      { ...rule, source: { ...rule.source, revision: 2 } },
    ])
      expect(
        await isEvaluationCurrent(result, nextRule, [demoMemory], day),
      ).toBe(false);
    for (const mutate of [
      (n: typeof demoMemory) => {
        n.revision++;
      },
      (n: typeof demoMemory) => {
        n.facts[0]!.source.revision++;
      },
      (n: typeof demoMemory) => {
        n.facts[0]!.value = "Changed without revision";
      },
      (n: typeof demoMemory) => {
        n.deleted = true;
      },
    ]) {
      const note = structuredClone(demoMemory);
      mutate(note);
      expect(await isEvaluationCurrent(result, rule, [note], day)).toBe(false);
    }
    expect(
      await isEvaluationCurrent(result, rule, [demoMemory], "2026-11-17"),
    ).toBe(false);
    const changed = structuredClone(result);
    changed.criteria[0]!.status = "not-matched";
    expect(await isEvaluationCurrent(changed, rule, [demoMemory], day)).toBe(
      false,
    );
  });
  it("captures input before awaiting fingerprints", async () => {
    const input = structuredClone(rule);
    const notes = [structuredClone(demoMemory)];
    const pending = evaluate(input, notes);
    input.version++;
    notes[0]!.facts.find((f) => f.key === "major")!.value = "Changed";
    const result = await pending;
    expect(result.ruleVersion).toBe(1);
    expect(result.criteria[0]!.status).toBe("matched");
    expect(await isEvaluationCurrent(result, input, notes, day)).toBe(false);
  });
});
