import { describe, expect, it } from "vitest";
import { sendPublicQuery } from "../apps/extension/lib/public-cloud";
import {
  admissionsQuery,
  publicPrompt,
} from "../apps/extension/lib/public-query";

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
});
