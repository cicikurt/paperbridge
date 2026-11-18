import { describe, expect, it } from "vitest";
import type { Field, Memory, Snapshot } from "../packages/contracts/src";
import { demoMemory } from "../packages/test-fixtures";
import { plan } from "../packages/core/src";

function field(label: string, patch: Partial<Field> = {}): Field {
  return {
    id: "field-1",
    label,
    type: "text",
    value: "",
    options: [],
    required: false,
    maxLength: 2000,
    pattern: "",
    min: "",
    max: "",
    signature: "fixture-signature",
    touched: false,
    ...patch,
  };
}
function compare(
  input: Field,
  notes: Memory[] = [structuredClone(demoMemory)],
) {
  const snapshot: Snapshot = {
    pageId: "synthetic-page",
    url: "https://example.invalid/form",
    fields: [input],
    warnings: [],
  };
  // Deliberately omit modelOutput: these tests measure exact deterministic aliases.
  return plan(snapshot, notes);
}

describe("limited deterministic field aliases", () => {
  it.each([
    ["program of study", "Computer Science"],
    ["programme of study", "Computer Science"],
    ["e-mail", "alex@example.invalid"],
    ["e-mail address", "alex@example.invalid"],
    ["电子邮箱", "alex@example.invalid"],
    ["電子郵箱", "alex@example.invalid"],
    ["專業", "Computer Science"],
    ["學校", "Example University"],
    ["enrolment date", "2025-09-01"],
  ])("uses confirmed evidence for exact label %s", (label, value) => {
    const result = compare(field(label));
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].value).toBe(value);
    expect(result.proposals[0].noteId).toBe(demoMemory.id);
    expect(result.proposals[0].sourceRevision).toBe(1);
  });

  it("uses existing case/space/punctuation normalization, not a substring match", () => {
    expect(compare(field("  E-MAIL   ADDRESS: *  ")).proposals[0].value).toBe(
      "alex@example.invalid",
    );
    expect(compare(field("Secondary e-mail address")).proposals).toEqual([]);
  });

  it.each([
    "Full legal name",
    "Legal name",
    "Preferred name",
    "Guardian name",
    "Guardian e-mail",
    "Parent email address",
    "Programme code",
    "Program",
    "Desired program",
    "Desired program of study",
    "Program of study code",
    "Previous school",
    "學校代碼",
    "專業代碼",
  ])(
    "does not infer protected or different semantics for %s without model hints",
    (label) => {
      const result = compare(field(label));
      expect(result.proposals).toEqual([]);
      expect(result.missing).toHaveLength(1);
    },
  );

  it.each(["program of study", "programme of study"])(
    "maps %s to a unique option value only",
    (label) => {
      const input = field(label, {
        type: "select",
        options: [
          { value: "", label: "Choose" },
          { value: "comp-sci", label: "Computer Science" },
          { value: "art", label: "Art" },
        ],
      });
      expect(compare(input).proposals[0].value).toBe("comp-sci");
      expect(
        compare({
          ...input,
          options: [
            { value: "a", label: "Computer Science" },
            { value: "b", label: "COMPUTER SCIENCE" },
          ],
        }).proposals,
      ).toEqual([]);
      expect(
        compare({ ...input, options: [{ value: "art", label: "Art" }] })
          .proposals,
      ).toEqual([]);
    },
  );

  it("preserves existing and user-touched controls", () => {
    expect(
      compare(field("programme of study", { value: "Art" })).proposals,
    ).toEqual([]);
    expect(compare(field("電子郵箱", { touched: true })).proposals).toEqual([]);
  });

  it("retains cross-note conflict rejection for the new major alias", () => {
    const other = structuredClone(demoMemory);
    other.id = "another-synthetic-note";
    other.facts = other.facts
      .filter((fact) => fact.key === "major")
      .map((fact) => ({ ...fact, id: "other-major", value: "Art" }));
    expect(
      compare(field("Program of study"), [structuredClone(demoMemory), other])
        .proposals,
    ).toEqual([]);
  });

  it("does not promote unconfirmed, other-subject or unavailable-source email evidence", () => {
    for (const mode of ["unconfirmed", "other", "unavailable"] as const) {
      const note = structuredClone(demoMemory);
      note.facts = note.facts
        .filter((fact) => fact.key === "email")
        .map((fact) => ({
          ...fact,
          confirmed: mode !== "unconfirmed",
          subject: mode === "other" ? "other" : "self",
          source: { ...fact.source, available: mode !== "unavailable" },
        }));
      expect(
        compare(field("e-mail address", { type: "email" }), [note]).proposals,
      ).toEqual([]);
    }
  });

  it("retains type and date validation", () => {
    expect(
      compare(field("programme of study", { type: "email" })).proposals,
    ).toEqual([]);
    const note = structuredClone(demoMemory);
    note.facts = note.facts.map((fact) =>
      fact.key === "enrollmentDate" ? { ...fact, value: "2025-02-30" } : fact,
    );
    expect(
      compare(field("enrolment date", { type: "date" }), [note]).proposals,
    ).toEqual([]);
  });
});
