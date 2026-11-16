import { describe, it, expect } from "vitest";
import { plan, canExecute, transition, eligible } from "../packages/core/src";
import { demoMemory } from "../packages/test-fixtures";
import {
  validateMemory,
  validatePublicQuery,
  validateMappings,
  type Snapshot,
  type Task,
} from "../packages/contracts/src";
const snap: Snapshot = {
  pageId: "page",
  url: "https://example.invalid/form",
  warnings: [],
  fields: [
    {
      id: "name",
      label: "Full name",
      type: "text",
      value: "",
      options: [],
      required: false,
      maxLength: -1,
      pattern: "",
      min: "",
      max: "",
      signature: "sig",
      touched: false,
    },
    {
      id: "status",
      label: "Current status",
      type: "text",
      value: "",
      options: [],
      required: false,
      maxLength: -1,
      pattern: "",
      min: "",
      max: "",
      signature: "sig2",
      touched: false,
    },
  ],
};
const note = () => structuredClone(demoMemory);
function task(): Task {
  return {
    schemaVersion: 1,
    id: "t",
    epoch: 2,
    pageId: "page",
    tabId: 1,
    url: snap.url,
    status: "authorized",
    authorized: true,
    ...plan(snap, [note()]),
  };
}
describe("strict contracts", () => {
  it("rejects unknown keys and wrong types at nested boundaries", () => {
    expect(validateMemory(note())).toBe(true);
    expect(validateMemory({ ...note(), exfiltrate: true })).toBe(false);
    const n = note();
    Object.assign(n.facts[0].source, { url: "secret" });
    expect(validateMemory(n)).toBe(false);
    expect(validateMemory({ ...note(), revision: "1" })).toBe(false);
  });
  it("public queries cannot carry arbitrary strings or private values", () => {
    const q = {
      schemaVersion: 1,
      formRef: "demo-admissions",
      questionRef: "status-definition",
      language: "en",
    };
    expect(validatePublicQuery(q)).toBe(true);
    expect(validatePublicQuery({ ...q, prompt: "private" })).toBe(false);
    expect(
      validatePublicQuery({ ...q, formRef: "https://evil.test?secret" }),
    ).toBe(false);
  });
  it("model output is IDs only", () => {
    expect(validateMappings([{ fieldId: "a", factId: "b" }])).toBe(true);
    expect(
      validateMappings([{ fieldId: "a", factId: "b", code: "alert(1)" }]),
    ).toBe(false);
  });
});
describe("bounded planning", () => {
  it("never lets a model map another fact type into an explicitly known field", () => {
    const n = note();
    n.facts = n.facts.filter((f) => f.key !== "name");
    const result = plan(snap, [n], [{ fieldId: "name", factId: "demo-email" }]);
    expect(result.proposals).toHaveLength(0);
  });
  it("rechecks known field semantics at execution, even for a forged proposal", () => {
    const t = task();
    const p = {
      ...t.proposals[0],
      factId: "demo-email",
      value: "alex@example.invalid",
    };
    expect(canExecute(t, t.epoch, snap, p, note())).toBe(false);
  });
  it("rejects impossible validity dates", () => {
    expect(eligible({ ...note().facts[0], validUntil: "9999-99-99" })).toBe(
      false,
    );
  });
  it("fills known fact and leaves missing status unanswered", () => {
    const p = plan(snap, [note()]);
    expect(p.proposals).toHaveLength(1);
    expect(p.missing).toHaveLength(1);
  });
  it.each(["other", "example"] as const)("rejects %s subject", (subject) => {
    const n = note();
    n.facts[0].subject = subject;
    expect(plan(snap, [n]).proposals).toHaveLength(0);
  });
  it.each(["confirmed", "conflict", "sensitive"] as const)(
    "checks %s independently",
    (key) => {
      const n = note();
      n.facts[0][key] = key !== "confirmed";
      expect(plan(snap, [n]).proposals).toHaveLength(0);
    },
  );
  it("rejects expired or unavailable source", () => {
    const f = note().facts[0];
    expect(eligible({ ...f, validUntil: "2000-01-01" })).toBe(false);
    expect(eligible({ ...f, source: { ...f.source, available: false } })).toBe(
      false,
    );
  });
  it("does not choose among conflicting facts even with model hint", () => {
    const n = note();
    n.facts.push({ ...n.facts[0], id: "second", value: "Other" });
    expect(
      plan(snap, [n], [{ fieldId: "name", factId: n.facts[0].id }]).proposals,
    ).toHaveLength(0);
  });
  it("rejects invented IDs and preserves user input", () => {
    expect(
      plan(snap, [], [{ fieldId: "name", factId: "invented" }]).proposals,
    ).toHaveLength(0);
    const s = structuredClone(snap);
    s.fields[0].value = "User";
    expect(plan(s, [note()]).proposals).toHaveLength(0);
  });
});
describe("execution gate", () => {
  it("requires every independent gate", () => {
    const t = task(),
      p = t.proposals[0];
    expect(canExecute(t, 2, snap, p, note())).toBe(true);
    expect(canExecute({ ...t, authorized: false }, 2, snap, p, note())).toBe(
      false,
    );
    expect(canExecute(t, 1, snap, p, note())).toBe(false);
    expect(canExecute(t, 2, { ...snap, pageId: "new" }, p, note())).toBe(false);
    expect(
      canExecute(t, 2, { ...snap, url: snap.url + "?changed" }, p, note()),
    ).toBe(false);
    expect(canExecute(t, 2, snap, p, { ...note(), revision: 2 })).toBe(false);
    const changed = structuredClone(snap);
    changed.fields[0].value = "user";
    expect(canExecute(t, 2, changed, p, note())).toBe(false);
  });
  it.each(["paused", "cancelled", "preview"] as const)(
    "%s invalidates old authorization",
    (status) => {
      const t = task(),
        next = transition(t, status);
      expect(next.epoch).toBe(3);
      expect(canExecute(next, 2, snap, t.proposals[0], note())).toBe(false);
    },
  );
});
