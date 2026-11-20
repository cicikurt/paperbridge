import { describe, expect, it } from "vitest";
import type { Fact, Memory } from "../packages/contracts/src";
import { demoMemory } from "../packages/test-fixtures";
import { findReviewFindings } from "../apps/extension/lib/manual-findings";

const today = "2026-11-19";
function memory(patch: Partial<Fact> = {}): Memory {
  return {
    ...structuredClone(demoMemory),
    facts: [{ ...structuredClone(demoMemory.facts[0]!), ...patch }],
  };
}
function pair(): Memory[] {
  const a = memory();
  const b = memory();
  b.id = "second";
  b.facts[0]!.id = "second-fact";
  return [a, b];
}
const sources = (notes: Memory[]) =>
  findReviewFindings(notes, today).filter((f) => f.kind === "shared-source");

describe("explicit expiry findings", () => {
  it.each(["2026-11-18", "2024-02-29", "2020-01-01"])(
    "reports a real recorded past date %s",
    (validUntil) => {
      const result = findReviewFindings([memory({ validUntil })], today);
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({ kind: "explicit-expiry", validUntil });
    },
  );
  it.each([
    "",
    "2026-11-19",
    "2027-01-01",
    "2026-02-29",
    "2026-11-31",
    "yesterday",
    "2026-1-1",
    "2026-11-18T00:00:00Z",
  ])("does not infer expiry from %s", (validUntil) => {
    expect(findReviewFindings([memory({ validUntil })], today)).toEqual([]);
  });
  it("observes recorded expiry without promoting unconfirmed facts", () => {
    const result = findReviewFindings(
      [
        memory({
          validUntil: "2026-11-18",
          confirmed: false,
          subject: "other",
        }),
      ],
      today,
    );
    expect(result[0]!.refs[0]!.fact.confirmed).toBe(false);
    expect(result[0]!.refs[0]!.fact.subject).toBe("other");
  });
  it.each(["2026-02-30", "", "yesterday"])(
    "rejects invalid evaluation day %s",
    (day) => {
      expect(() => findReviewFindings([memory()], day)).toThrow("INVALID_DATE");
    },
  );
});

describe("shared source observations", () => {
  it("groups cross-memory source references without asserting equal values or merging", () => {
    const notes = pair();
    notes[1]!.facts[0]!.value = "Different recorded value";
    const before = structuredClone(notes);
    const result = sources(notes);
    expect(result).toHaveLength(1);
    expect(result[0]!.refs).toHaveLength(2);
    expect(notes).toEqual(before);
    result[0]!.refs[0]!.fact.source.label = "mutated UI";
    expect(notes).toEqual(before);
  });
  it.each([
    { subject: "example" },
    { subject: "other" },
    { context: "different-purpose" },
    { validUntil: "2027-01-01" },
  ] satisfies Partial<Fact>[])(
    "does not relate across subject, purpose or time",
    (patch) => {
      const notes = pair();
      Object.assign(notes[1]!.facts[0]!, patch);
      expect(sources(notes)).toEqual([]);
    },
  );
  it("does not assume two 'other' values identify the same person", () => {
    const notes = pair();
    notes.forEach((n) => (n.facts[0]!.subject = "other"));
    expect(sources(notes)).toEqual([]);
  });
  it("allows consistent examples without upgrading their subject or confirmation", () => {
    const notes = pair();
    notes.forEach((n) => {
      n.facts[0]!.subject = "example";
      n.facts[0]!.confirmed = false;
    });
    expect(
      sources(notes)[0]!.refs.every(
        (ref) => ref.fact.subject === "example" && !ref.fact.confirmed,
      ),
    ).toBe(true);
  });
  it.each([
    { id: "different-source" },
    { revision: 2 },
    { label: "different-label" },
    { available: false },
  ])("requires matching source identity and metadata", (patch) => {
    const notes = pair();
    Object.assign(notes[1]!.facts[0]!.source, patch);
    expect(sources(notes)).toEqual([]);
  });
  it("rejects a seemingly matching pair when a third ref contradicts source metadata", () => {
    const notes = pair();
    const third = memory({ context: "other-context" });
    third.id = "third";
    third.facts[0]!.source.label = "different";
    notes.push(third);
    expect(sources(notes)).toEqual([]);
  });
  it.each([{ available: false }, { label: " " }])(
    "does not group unavailable or unlabeled sources",
    (patch) => {
      const notes = pair();
      notes.forEach((n) => Object.assign(n.facts[0]!.source, patch));
      expect(sources(notes)).toEqual([]);
    },
  );
  it("does not group malformed matching validity dates", () => {
    const notes = pair();
    notes.forEach((n) => (n.facts[0]!.validUntil = "invalid"));
    expect(sources(notes)).toEqual([]);
  });
  it("keeps stable IDs free of fact values while binding revisions", () => {
    const notes = pair();
    const result = sources(notes)[0]!;
    expect(result.id).not.toContain(notes[0]!.facts[0]!.value);
    expect(sources(notes)[0]!.id).toBe(result.id);
    notes[1]!.revision++;
    expect(sources(notes)[0]!.id).not.toBe(result.id);
  });
  it("ignores deleted notes", () => {
    const notes = pair();
    notes[1]!.deleted = true;
    expect(sources(notes)).toEqual([]);
  });
  it("fails the whole scan when notes, facts, characters or finding count exceed limits", () => {
    expect(() =>
      findReviewFindings(
        Array.from({ length: 101 }, () => memory()),
        today,
      ),
    ).toThrow("REVIEW_LIMIT");
    const note = memory({ validUntil: "2020-01-01" });
    note.facts = Array.from({ length: 1000 }, (_, i) => ({
      ...structuredClone(note.facts[0]!),
      id: `${i}`,
    }));
    expect(() => findReviewFindings([note], today)).toThrow("REVIEW_LIMIT"); // 1000 expiry + one source group
    note.facts.push({ ...note.facts[0]!, id: "over" });
    expect(() => findReviewFindings([note], today)).toThrow("REVIEW_LIMIT");
    expect(() =>
      findReviewFindings(
        [{ ...memory(), markdown: "x".repeat(2_000_001) }],
        today,
      ),
    ).toThrow("REVIEW_LIMIT");
  });
});
