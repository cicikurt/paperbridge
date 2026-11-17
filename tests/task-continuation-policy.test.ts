import { describe, expect, it } from "vitest";
import { validateTask, type Task } from "../packages/contracts/src";

const task: Task = {
  schemaVersion: 1,
  id: "same-task",
  epoch: 3,
  pageId: "second-page",
  tabId: 1,
  url: "https://example.invalid/step-two",
  status: "preview",
  proposals: [],
  missing: [],
  authorized: false,
  progress: {
    pageNumber: 2,
    current: {
      fieldCount: 2,
      appliedFieldIds: [],
      pendingCount: 1,
      missingCount: 1,
      preservedCount: 0,
      inspected: true,
    },
    history: [
      {
        pageNumber: 1,
        fieldCount: 2,
        filledCount: 1,
        pendingCount: 0,
        missingCount: 1,
        preservedCount: 0,
      },
    ],
  },
};

describe("continuation progress contract boundaries", () => {
  it("accepts count-only progress and legacy tasks without progress", () => {
    expect(validateTask(task)).toBe(true);
    const legacy = structuredClone(task);
    delete legacy.progress;
    expect(validateTask(legacy)).toBe(true);
  });
  it.each([
    "url",
    "title",
    "label",
    "value",
    "source",
    "snapshot",
    "proposals",
  ])("rejects %s in retained page history", (key) => {
    const candidate = structuredClone(task);
    Object.assign(candidate.progress!.history[0]!, {
      [key]: "private-content",
    });
    expect(validateTask(candidate)).toBe(false);
  });
  it("rejects duplicate applied IDs that would overcount successful readbacks", () => {
    const candidate = structuredClone(task);
    candidate.progress!.current.appliedFieldIds = ["field-one", "field-one"];
    expect(validateTask(candidate)).toBe(false);
  });
  it.each([-1, 0.5, 101])("rejects invalid current field count %s", (count) => {
    const candidate = structuredClone(task);
    candidate.progress!.current.fieldCount = count;
    expect(validateTask(candidate)).toBe(false);
  });
  it("bounds page count, history and applied IDs", () => {
    const tooManyPages = structuredClone(task);
    tooManyPages.progress!.pageNumber = 21;
    expect(validateTask(tooManyPages)).toBe(false);
    const tooMuchHistory = structuredClone(task);
    tooMuchHistory.progress!.history = Array.from(
      { length: 20 },
      (_, index) => ({
        ...task.progress!.history[0]!,
        pageNumber: index + 1,
      }),
    );
    expect(validateTask(tooMuchHistory)).toBe(false);
    const tooManyFields = structuredClone(task);
    tooManyFields.progress!.current.appliedFieldIds = Array.from(
      { length: 101 },
      (_, index) => `f${index}`,
    );
    expect(validateTask(tooManyFields)).toBe(false);
  });
  it("requires explicit inspection state rather than implying a recovered page was scanned", () => {
    const candidate = structuredClone(task);
    Reflect.deleteProperty(candidate.progress!.current, "inspected");
    expect(validateTask(candidate)).toBe(false);
    candidate.progress!.current.inspected = false;
    expect(validateTask(candidate)).toBe(true);
  });
});
