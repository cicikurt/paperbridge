import { describe, expect, it } from "vitest";
import type { Fact, Memory } from "../packages/contracts/src";
import { demoMemory } from "../packages/test-fixtures";
import {
  proposalsForNote,
  reviewInputsWithinLimit,
} from "../apps/extension/lib/manual-review";

const day = "2026-11-19";
function note(patch: Partial<Fact> = {}): Memory {
  const fact = {
    ...structuredClone(demoMemory.facts.find((f) => f.key === "major")!),
    ...patch,
  };
  return {
    ...structuredClone(demoMemory),
    facts: [
      { ...fact, id: "keep" },
      { ...structuredClone(fact), id: "remove" },
    ],
  };
}

describe("manual exact duplicate review", () => {
  it("binds one proposal to the input revision and preserves the original source", () => {
    const input = note();
    input.facts.push({ ...structuredClone(input.facts[0]), id: "third" });
    const before = structuredClone(input);
    const result = proposalsForNote(input, day);
    expect(result).toEqual([
      {
        noteId: input.id,
        revision: input.revision,
        keepId: "keep",
        removeIds: ["remove", "third"],
        fact: input.facts[0],
      },
    ]);
    result[0].fact.source.label = "edited preview";
    expect(input).toEqual(before);
  });
  it.each(["self", "example"] as const)(
    "allows matching %s school facts",
    (subject) => {
      expect(
        proposalsForNote(note({ key: "school", subject }), day),
      ).toHaveLength(1);
    },
  );
  it.each(["name", "email", "enrollmentDate", "status"] as const)(
    "does not alter %s facts",
    (key) => {
      expect(proposalsForNote(note({ key }), day)).toEqual([]);
    },
  );
  it.each([
    { subject: "other" },
    { confirmed: false },
    { conflict: true },
    { sensitive: true },
    { value: " " },
    { validUntil: "2026-11-18" },
    { validUntil: "2026-02-30" },
  ] satisfies Partial<Fact>[])("skips ineligible facts", (patch) => {
    expect(proposalsForNote(note(patch), day)).toEqual([]);
  });
  it("skips unavailable or unlabeled sources", () => {
    for (const patch of [{ available: false }, { label: " " }]) {
      const input = note();
      input.facts.forEach((f) => Object.assign(f.source, patch));
      expect(proposalsForNote(input, day)).toEqual([]);
    }
  });
  it.each([
    { key: "school" },
    { value: "computer science" },
    { value: "Computer Science " },
    { subject: "example" },
    { context: "scholarship" },
    { validUntil: "2027-01-01" },
    { confirmed: false },
    { conflict: true },
    { sensitive: true },
  ] satisfies Partial<Fact>[])(
    "does not normalize or merge different semantics",
    (patch) => {
      const input = note();
      Object.assign(input.facts[1], patch);
      expect(proposalsForNote(input, day)).toEqual([]);
    },
  );
  it.each([
    { id: "other-source" },
    { revision: 2 },
    { label: "different page" },
    { available: false },
  ])("preserves distinct source provenance", (patch) => {
    const input = note();
    Object.assign(input.facts[1].source, patch);
    expect(proposalsForNote(input, day)).toEqual([]);
  });
  it("keeps separate groups and allows exact same non-general context without upgrading it", () => {
    const input = note({ context: "school application", validUntil: day });
    input.facts.push(
      ...note({ key: "school" }).facts.map((f) => ({
        ...f,
        id: `school-${f.id}`,
      })),
    );
    const result = proposalsForNote(input, day);
    expect(result).toHaveLength(2);
    expect(result[0].fact.context).toBe("school application");
  });
  it("rejects duplicate fact IDs and skips deleted notes", () => {
    const input = note();
    input.facts[1].id = input.facts[0].id;
    expect(proposalsForNote(input, day)).toEqual([]);
    expect(proposalsForNote({ ...note(), deleted: true }, day)).toEqual([]);
  });
  it("rejects invalid review dates", () => {
    expect(() => proposalsForNote(note(), "2026-02-30")).toThrow(
      "INVALID_DATE",
    );
  });
  it("bounds the complete scan without silent truncation", () => {
    expect(
      reviewInputsWithinLimit(Array.from({ length: 100 }, () => note())),
    ).toBe(true);
    expect(
      reviewInputsWithinLimit(Array.from({ length: 101 }, () => note())),
    ).toBe(false);
    const input = note();
    input.facts = Array.from({ length: 1001 }, (_, i) => ({
      ...input.facts[0],
      id: `${i}`,
    }));
    expect(reviewInputsWithinLimit([input])).toBe(false);
    expect(() => proposalsForNote(input, day)).toThrow("REVIEW_LIMIT");
    expect(
      reviewInputsWithinLimit([{ ...note(), markdown: "x".repeat(2_000_001) }]),
    ).toBe(false);
  });
});
