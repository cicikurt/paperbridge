import { describe, expect, it } from "vitest";
import {
  withDetectedConflicts,
  eligible,
  plan,
  canExecute,
} from "../packages/core/src";
import type { Snapshot, Task } from "../packages/contracts/src";
import { demoMemory } from "../packages/test-fixtures";

describe("cross-source conflict policy", () => {
  it("rejects a previously authorized proposal after a competing source appears", () => {
    const snapshot: Snapshot = {
      pageId: "page",
      url: "https://example.invalid",
      warnings: [],
      fields: [
        {
          id: "name",
          label: "Name",
          type: "text",
          value: "",
          options: [],
          required: false,
          maxLength: -1,
          pattern: "",
          min: "",
          max: "",
          signature: "same",
          touched: false,
        },
      ],
    };
    const planned = plan(snapshot, [demoMemory]);
    const task: Task = {
      schemaVersion: 1,
      id: "task",
      epoch: 1,
      pageId: snapshot.pageId,
      tabId: 1,
      url: snapshot.url,
      status: "authorized",
      authorized: true,
      ...planned,
    };
    const incoming = structuredClone(demoMemory);
    incoming.id = "import";
    incoming.facts = [
      { ...incoming.facts[0]!, id: "new-name", value: "Contradictory name" },
    ];
    expect(
      canExecute(task, 1, snapshot, planned.proposals[0]!, demoMemory),
    ).toBe(true);
    const projected = withDetectedConflicts([demoMemory, incoming]);
    expect(
      canExecute(task, 1, snapshot, planned.proposals[0]!, projected[0]),
    ).toBe(false);
    expect(plan(snapshot, [demoMemory, incoming]).proposals).toEqual([]);
    expect(
      canExecute(
        task,
        1,
        snapshot,
        planned.proposals[0]!,
        withDetectedConflicts([demoMemory])[0],
      ),
    ).toBe(true);
  });
  it.each(["expired", "unavailable", "context", "deleted"])(
    "does not let %s evidence disable a current valid fact",
    (kind) => {
      const incoming = structuredClone(demoMemory);
      incoming.id = "import";
      incoming.facts = [
        {
          ...incoming.facts[0]!,
          id: "new-name",
          value: "Contradictory name",
          conflict: true,
        },
      ];
      if (kind === "expired") incoming.facts[0]!.validUntil = "2000-01-01";
      if (kind === "unavailable") incoming.facts[0]!.source.available = false;
      if (kind === "context") incoming.facts[0]!.context = "unrelated";
      if (kind === "deleted") incoming.deleted = true;
      expect(
        withDetectedConflicts([demoMemory, incoming])[0]!.facts[0]!.conflict,
      ).toBe(false);
    },
  );
  it("suppresses both old and conflicting imported facts without mutating storage", () => {
    const old = structuredClone(demoMemory);
    const incoming = structuredClone(demoMemory);
    incoming.id = "import";
    incoming.facts = [
      {
        ...incoming.facts[0]!,
        id: "import-name",
        value: "Another person",
        conflict: true,
      },
    ];
    const projected = withDetectedConflicts([old, incoming]);
    expect(projected[0]!.facts[0]!.conflict).toBe(true);
    expect(eligible(projected[1]!.facts[0]!)).toBe(false);
    expect(old.facts[0]!.conflict).toBe(false);
    expect(withDetectedConflicts([old])[0]!.facts[0]!.conflict).toBe(false);
  });
  it("detects contradictions even when the incoming flag is false", () => {
    const incoming = structuredClone(demoMemory);
    incoming.facts[0]!.value = "Different name";
    expect(
      withDetectedConflicts([demoMemory, incoming])[0]!.facts[0]!.conflict,
    ).toBe(true);
  });
  it.each(["other", "example"] as const)(
    "does not treat %s facts as competing self facts",
    (subject) => {
      const incoming = structuredClone(demoMemory);
      incoming.facts = [
        {
          ...incoming.facts[0]!,
          subject,
          value: "Another name",
          conflict: true,
        },
      ];
      expect(
        withDetectedConflicts([demoMemory, incoming])[0]!.facts[0]!.conflict,
      ).toBe(false);
    },
  );
});
