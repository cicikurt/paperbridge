import "fake-indexeddb/auto";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { Memory, Snapshot } from "../packages/contracts/src";
import { demoMemory } from "../packages/test-fixtures";
const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  generate: vi.fn(),
  getModel: vi.fn(),
  availability: vi.fn(),
}));
vi.mock("../apps/extension/lib/local-app", () => ({
  hasConfig: () => true,
  requireLocalApp: async () => ({}),
}));
vi.mock("firebase/ai", () => ({
  getAI: () => ({}),
  GoogleAIBackend: class {},
  InferenceMode: { ONLY_ON_DEVICE: "only_on_device" },
  InferenceSource: { ON_DEVICE: "on_device" },
  getGenerativeModel: sdk.getModel,
}));
import { infer, prepareLocalModel } from "../apps/extension/lib/local-ai";
import { extractDocumentFacts } from "../apps/extension/lib/document-extraction";
import type { ImportedDocument } from "../apps/extension/lib/document-import";
import { confirmImportedFacts } from "../apps/extension/lib/import-confirmation";
import { extractionRevision } from "../apps/extension/lib/extracted-memory";
import { MemoryStore } from "../apps/extension/lib/memory";
import { admissionsStatus, plan } from "../packages/core/src";
const snapshot: Snapshot = {
  pageId: "page",
  url: "https://example.invalid",
  warnings: [],
  fields: [
    {
      id: "field",
      label: "Name",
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
  ],
};
const answer = (value: unknown, source = "on_device") => ({
  response: { inferenceSource: source, text: () => JSON.stringify(value) },
});
beforeEach(() => {
  vi.clearAllMocks();
  sdk.availability.mockResolvedValue("available");
  vi.stubGlobal("LanguageModel", { availability: sdk.availability });
  sdk.init.mockResolvedValue(undefined);
  sdk.generate.mockResolvedValue(
    answer([{ fieldId: "field", factId: "demo-name" }]),
  );
  sdk.getModel.mockReturnValue({
    initializeDeviceModel: sdk.init,
    generateContent: sdk.generate,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("saves facts from narrative text with exact provenance, deduplicates and resolves only real conflicts", async () => {
  const store = new MemoryStore(crypto.randomUUID());
  const phrase = "Alex Example is currently enrolled at Example University.";
  const document: ImportedDocument = {
    fileName: "student-letter.pdf",
    digest: "a".repeat(64),
    pages: [{ pageNumber: 2, text: phrase }],
    candidates: [],
    warnings: [],
  };
  const signal = new AbortController().signal;
  try {
    const generation = await store.extractionGeneration();
    sdk.generate.mockResolvedValue(
      answer([
        { key: "name", value: "Alex Example", lineId: 0 },
        { key: "school", value: "Example University", lineId: 0 },
        { key: "name", value: "Outside the document", lineId: 0 },
        { key: "email", value: "one@example.invalid", lineId: 9 },
      ]),
    );
    const candidates = await extractDocumentFacts(document, signal);
    expect(candidates.map(({ value }) => value)).toEqual([
      "Alex Example",
      "Example University",
    ]);
    expect(sdk.generate.mock.calls[0]?.[0]).toContain(phrase);
    const note = confirmImportedFacts(
      { ...document, candidates },
      candidates.map(({ id, value }) => ({ id, value, selected: true })),
      "self",
      true,
    );
    expect(await store.saveExtraction(note, generation)).toEqual({
      saved: 2,
      conflicts: [],
    });
    expect(
      await store.saveExtraction({ ...note, id: crypto.randomUUID() }, generation),
    ).toEqual({ saved: 0, conflicts: [] });
    const proposal = plan(snapshot, await store.list()).proposals[0]!;
    expect(proposal.value).toBe("Alex Example");
    const original = (await store.list())[0]!.facts[0]!;
    expect(original.source.label).toContain(
      `page 2, line 1 · extracted text: ${phrase}`,
    );

    const image: ImportedDocument = {
      kind: "image",
      imageWidth: 900,
      imageHeight: 180,
      candidates: [],
      warnings: [],
      imageLines: [
        { bbox: { x0: 10, y0: 20, x1: 350, y1: 60 }, confidence: 98 },
      ],
      fileName: "certificate.png",
      digest: "b".repeat(64),
      pages: [{ pageNumber: 1, text: "Avery Sample is studying Art." }],
    };
    sdk.generate.mockResolvedValue(
      answer([
        { key: "name", value: "Avery Sample", lineId: 0 },
        { key: "major", value: "Art", lineId: 0 },
      ]),
    );
    const extracted = await extractDocumentFacts(image, signal);
    const next = confirmImportedFacts(
      { ...image, candidates: extracted },
      extracted.map(({ id, value }) => ({ id, value, selected: true })),
      "self",
      true,
    );
    const result = await store.saveExtraction(next, generation);
    expect(result.saved).toBe(1);
    const conflict = result.conflicts[0]!;
    expect(result.conflicts.map(({ key }) => key)).toEqual(["name"]);
    expect(conflict.existing[0]!.fact).toEqual(original);
    expect(conflict.incoming[0]!.source.label).toContain(
      "image OCR region (10, 20)–(350, 60)",
    );
    await store.saveExtraction(
      { ...next, id: crypto.randomUUID(), facts: conflict.incoming },
      generation,
      {
        key: conflict.key,
        factId: conflict.incoming[0]!.id,
        revision: extractionRevision(conflict.existing),
      },
    );
    expect(plan(snapshot, await store.list()).proposals[0]!.value).toBe(
      "Avery Sample",
    );
    expect(
      (await store.list())
        .flatMap(({ facts }) => facts)
        .find(({ id }) => id === original.id),
    ).toMatchObject({ confirmed: false, source: original.source });
    expect(await store.outbox.count()).toBe(0);
    await store.erase();
    await expect(store.saveExtraction(next, generation)).rejects.toThrow("Memory was reset");
    expect(await store.list()).toEqual([]);

    sdk.generate.mockResolvedValue(answer([], "in_cloud"));
    await expect(extractDocumentFacts(image, signal)).rejects.toThrow(
      "Unverified inference source",
    );
  } finally {
    await store.delete();
  }
});

it("resolves separate conflicts from one note and applies only the current status for the form purpose", async () => {
  const store = new MemoryStore(crypto.randomUUID());
  const makeNote = (facts: Memory["facts"]): Memory => ({
    ...demoMemory,
    id: crypto.randomUUID(),
    revision: 0,
    facts: facts.map((fact) => ({ ...fact, id: crypto.randomUUID() })),
  });
  const [name, email] = demoMemory.facts;
  const status = { ...name!, key: "status", value: "Student" } as const;
  const statusForm = { ...snapshot, fields: [{ ...snapshot.fields[0]!, label: "Current status" }] };
  try {
    const generation = await store.extractionGeneration();
    await store.saveExtraction(makeNote([name!, email!, status]), generation);
    const imported = makeNote([{ ...name!, value: "Avery Example" }, { ...email!, value: "avery@example.invalid" }]);
    const { conflicts } = await store.saveExtraction(imported, generation);
    expect(conflicts.map(({ key }) => key)).toEqual(["name", "email"]);
    for (const conflict of conflicts) {
      await store.saveExtraction({
        ...imported, id: crypto.randomUUID(), facts: conflict.incoming,
      }, generation, {
        key: conflict.key, factId: conflict.incoming[0]!.id, revision: extractionRevision(conflict.existing),
      });
    }
    expect(plan(snapshot, await store.list()).proposals[0]?.value).toBe("Avery Example");
    const graduate = { ...status, value: "Graduate", context: admissionsStatus };
    expect((await store.saveExtraction(makeNote([graduate]), generation)).saved).toBe(1);
    expect((await store.saveExtraction(makeNote([{ ...graduate, value: "Applicant", validUntil: "2020-06-30" }]), generation)).saved).toBe(1);
    expect(plan(statusForm, await store.list()).proposals[0]?.value).toBe("Student");
    expect(plan(statusForm, await store.list(), undefined, admissionsStatus).proposals[0]?.value).toBe("Graduate");
    const overlapping = makeNote([{ ...graduate, value: "On leave" }]);
    const [conflict] = (await store.saveExtraction(overlapping, generation)).conflicts;
    expect(conflict?.existing.map(({ fact }) => fact.value)).toEqual(["Graduate"]);
    await store.saveExtraction(overlapping, generation, {
      key: "status", factId: overlapping.facts[0]!.id, revision: extractionRevision(conflict!.existing),
    });
    expect(plan(statusForm, await store.list(), undefined, admissionsStatus).proposals[0]?.value).toBe("On leave");
    expect((await store.list()).flatMap(({ facts }) => facts)).toContainEqual(expect.objectContaining({
      value: "Graduate", confirmed: false, source: graduate.source,
    }));
  } finally {
    await store.delete();
  }
});
it.each(["available", "downloadable", "downloading"])(
  "checks matching text/en availability (%s) before Firebase initialization",
  async (state) => {
    sdk.availability.mockResolvedValue(state);
    await prepareLocalModel();
    expect(sdk.availability).toHaveBeenCalledWith({
      expectedInputs: [{ type: "text", languages: ["en"] }],
      expectedOutputs: [{ type: "text", languages: ["en"] }],
    });
    expect(sdk.availability.mock.invocationCallOrder[0]).toBeLessThan(
      sdk.getModel.mock.invocationCallOrder[0]!,
    );
    expect(sdk.init).toHaveBeenCalledOnce();
    expect(sdk.generate).not.toHaveBeenCalled();
  },
);
it("rejects missing API instead of reporting ready from SDK's no-op initialization", async () => {
  vi.stubGlobal("LanguageModel", undefined);
  const status = vi.fn();
  await expect(prepareLocalModel(status)).rejects.toThrow("API is missing");
  expect(status.mock.calls.map(([s]) => s.phase)).toEqual(["preparing"]);
  expect(sdk.getModel).not.toHaveBeenCalled();
  expect(sdk.init).not.toHaveBeenCalled();
});
it.each(["unavailable", "unexpected"])(
  "rejects device state %s before using Firebase model",
  async (state) => {
    sdk.availability.mockResolvedValue(state);
    await expect(prepareLocalModel()).rejects.toThrow(
      state === "unavailable" ? "22 GB" : "unrecognized",
    );
    expect(sdk.getModel).not.toHaveBeenCalled();
    expect(sdk.generate).not.toHaveBeenCalled();
  },
);
it("bounds availability to 10 seconds and ignores late success", async () => {
  vi.useFakeTimers();
  let resolve: (state: string) => void = () => {};
  sdk.availability.mockReturnValue(
    new Promise<string>((r) => {
      resolve = r;
    }),
  );
  const status = vi.fn();
  const result = expect(prepareLocalModel(status)).rejects.toThrow(
    "10 seconds",
  );
  await vi.advanceTimersByTimeAsync(10_001);
  await result;
  resolve("available");
  await vi.advanceTimersByTimeAsync(1);
  expect(sdk.getModel).not.toHaveBeenCalled();
  expect(status.mock.calls.map(([s]) => s.phase)).toEqual(["preparing"]);
});
it("reports only approved native error names, never private error text", async () => {
  sdk.availability.mockRejectedValue(
    Object.assign(new Error("PRIVATE_SENTINEL"), { name: "NotAllowedError" }),
  );
  const error = await prepareLocalModel().catch((error: Error) => error);
  expect(String(error)).toContain("NotAllowedError");
  expect(String(error)).not.toContain("PRIVATE_SENTINEL");
  expect(sdk.getModel).not.toHaveBeenCalled();
});
it("prepares via Firebase SDK before generating and constrains text/JSON output", async () => {
  const status = vi.fn();
  expect(await infer(snapshot, [demoMemory], status)).toEqual([
    { fieldId: "field", factId: "demo-name" },
  ]);
  expect(sdk.init.mock.invocationCallOrder[0]).toBeLessThan(
    sdk.generate.mock.invocationCallOrder[0]!,
  );
  expect(sdk.getModel.mock.calls[0]![1]).toMatchObject({
    mode: "only_on_device",
    onDeviceParams: {
      createOptions: { expectedInputs: [{ type: "text", languages: ["en"] }] },
      promptOptions: { responseConstraint: { type: "array", maxItems: 20 } },
    },
  });
  expect(status.mock.calls.map(([s]) => s.phase)).toEqual([
    "preparing",
    "ready",
    "generating",
  ]);
});
it("allows downloads longer than generation deadline and reports progress without inferring", async () => {
  vi.useFakeTimers();
  sdk.init.mockImplementation(async (report) => {
    report(0.5);
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  });
  const status = vi.fn();
  const result = prepareLocalModel(status);
  await vi.advanceTimersByTimeAsync(30_001);
  await result;
  expect(status).toHaveBeenCalledWith({ phase: "downloading", progress: 0.5 });
  expect(sdk.generate).not.toHaveBeenCalled();
});
it("stops before inference when preparation fails", async () => {
  sdk.init.mockRejectedValue(new Error("unavailable"));
  await expect(infer(snapshot, [demoMemory])).rejects.toThrow(
    "preparation or inference unavailable",
  );
  expect(sdk.generate).not.toHaveBeenCalled();
});
it("rejects wrong source and unknown model IDs", async () => {
  sdk.generate.mockResolvedValueOnce(answer([], "in_cloud"));
  await expect(infer(snapshot, [demoMemory])).rejects.toThrow(
    "Unverified inference source",
  );
  sdk.generate.mockResolvedValueOnce(
    answer([{ fieldId: "field", factId: "fabricated" }]),
  );
  await expect(infer(snapshot, [demoMemory])).rejects.toThrow(
    "Unknown field or fact ID",
  );
});
it("cancels preparation and does not infer", async () => {
  vi.useFakeTimers();
  sdk.init.mockReturnValue(new Promise(() => {}));
  const controller = new AbortController();
  const result = expect(
    infer(snapshot, [demoMemory], undefined, controller.signal),
  ).rejects.toThrow("cancelled");
  await vi.advanceTimersByTimeAsync(1);
  controller.abort();
  await result;
  expect(
    sdk.getModel.mock.calls[0]![1].onDeviceParams.createOptions.signal.aborted,
  ).toBe(true);
  expect(sdk.generate).not.toHaveBeenCalled();
});
it("allows an on-device result after the previous 20-second deadline", async () => {
  vi.useFakeTimers();
  const mappings = [{ fieldId: "field", factId: "demo-name" }];
  sdk.generate.mockImplementation(
    () =>
      new Promise((resolve) =>
        setTimeout(() => resolve(answer(mappings)), 25_000),
      ),
  );
  const result = expect(infer(snapshot, [demoMemory])).resolves.toEqual(
    mappings,
  );
  await vi.advanceTimersByTimeAsync(25_000);
  await result;
});
it("bounds generation separately and rejects late results without claiming model cancellation", async () => {
  vi.useFakeTimers();
  let resolve: (value: unknown) => void = () => {};
  sdk.generate.mockReturnValue(
    new Promise((r) => {
      resolve = r;
    }),
  );
  const result = expect(infer(snapshot, [demoMemory])).rejects.toThrow(
    "Late results will be ignored",
  );
  await vi.advanceTimersByTimeAsync(60_001);
  await result;
  await expect(infer(snapshot, [demoMemory])).rejects.toThrow(
    "still finishing",
  );
  resolve(answer([{ fieldId: "field", factId: "demo-name" }]));
  await vi.advanceTimersByTimeAsync(1);
});
