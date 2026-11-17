import type { Memory, Fact } from "@paperbridge/contracts";
// Deliberately synthetic. Never send these identities to real application websites.
export const demoMemory: Memory = {
  schemaVersion: 1,
  id: "synthetic-alex",
  revision: 1,
  markdown: "# Synthetic Alex\nFictional demonstration only.",
  deleted: false,
  updatedAt: "2026-11-16T00:00:00Z",
  facts: Object.entries({
    name: "Alex Example",
    email: "alex@example.invalid",
    school: "Example University",
    major: "Computer Science",
    enrollmentDate: "2025-09-01",
  }).map(([key, value]) => ({
    id: `demo-${key}`,
    key: key as Fact["key"],
    value,
    subject: "self",
    confirmed: true,
    conflict: false,
    sensitive: false,
    context: "general",
    validUntil: "",
    source: {
      id: "synthetic-certificate",
      label: "Synthetic enrollment certificate · page 1",
      revision: 1,
      available: true,
    },
  })),
};
export { default as syntheticFormKnowledge } from "./rules/synthetic-admissions.json";
