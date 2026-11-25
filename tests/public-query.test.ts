import { describe, expect, it } from "vitest";
import { sendPublicQuery } from "../apps/extension/lib/public-cloud";
import {
  admissionsQuery,
  publicPrompt,
  preparePublicQuery,
  publicCatalog,
} from "../apps/extension/lib/public-query";
import { validatePublicQuery } from "../packages/contracts/src";

describe("PB-007 public query boundary", () => {
  it.each([
    { ...admissionsQuery, freeText: "PRIVATE_NOTE_CANARY" },
    { ...admissionsQuery, url: "https://example.invalid/PRIVATE_DOM_CANARY" },
    { ...admissionsQuery, questionRef: "unreviewed-question" },
  ])(
    "rejects unapproved input before Firebase initialization: %j",
    async (query) => {
      expect(publicPrompt(query)).toBeUndefined();
      await expect(sendPublicQuery(query, false)).rejects.toThrow(
        "Invalid public query.",
      );
    },
  );
  it("exposes the two reviewed intents and canonical copies for both languages", () => {
    expect(publicCatalog.map(({ id }) => id)).toEqual([
      "demo-admissions:status-definition",
      "irs-w9:federal-tax-classification",
    ]);
    expect(Object.isFrozen(publicCatalog)).toBe(true);
    for (const entry of publicCatalog) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(Object.isFrozen(entry.prompts)).toBe(true);
      for (const language of ["en", "zh"] as const) {
        const input = {
          schemaVersion: 1,
          formRef: entry.formRef,
          questionRef: entry.questionRef,
          language,
        };
        const prepared = preparePublicQuery(input)!;
        expect(prepared.query).toEqual(input);
        expect(prepared.query).not.toBe(input);
        expect(prepared.prompt).toBe(entry.prompts[language]);
        expect(Object.isFrozen(prepared.query)).toBe(true);
        expect(Object.isFrozen(prepared)).toBe(true);
      }
    }
  });
  it.each([
    { ...admissionsQuery, formRef: "irs-w9" },
    { ...admissionsQuery, questionRef: "federal-tax-classification" },
  ])("rejects mixed form and question pairs", (input) => {
    expect(validatePublicQuery(input)).toBe(false);
    expect(preparePublicQuery(input)).toBeUndefined();
  });
  it("rejects inherited, accessor and symbol properties without invoking getters", () => {
    expect(preparePublicQuery(Object.create(admissionsQuery))).toBeUndefined();
    let invoked = false;
    const accessor = {
      ...admissionsQuery,
      get language() {
        invoked = true;
        return "en";
      },
    };
    expect(preparePublicQuery(accessor)).toBeUndefined();
    expect(invoked).toBe(false);
    expect(
      preparePublicQuery({ ...admissionsQuery, [Symbol("secret")]: "PRIVATE" }),
    ).toBeUndefined();
  });
  it.each([
    null,
    [],
    "PRIVATE_SENTINEL",
    { ...admissionsQuery, language: "constructor" },
    { ...admissionsQuery, formRef: "https://example.test/?sig=PRIVATE" },
    { ...admissionsQuery, questionRef: "<form>PRIVATE</form>" },
    { ...admissionsQuery, language: { text: "PRIVATE" } },
    { ...admissionsQuery, schemaVersion: 2 },
  ])("rejects non-catalog data %j", (input) => {
    expect(preparePublicQuery(input)).toBeUndefined();
  });
});
