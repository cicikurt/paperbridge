import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { Snapshot } from "../packages/contracts/src";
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
const snapshot: Snapshot = {
  pageId: "page",
  url: "https://example.invalid",
  warnings: [],
  fields: [
    {
      id: "field",
      label: "Full legal name",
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
it("omits rule-resolved fields while keeping their facts available for ambiguous labels", async () => {
  const resolved = { ...snapshot.fields[0]!, id: "resolved", label: "Name" };
  const mixed = { ...snapshot, fields: [resolved, ...snapshot.fields] };

  expect(await infer(mixed, [demoMemory])).toEqual([
    { fieldId: "field", factId: "demo-name" },
  ]);
  const prompt = sdk.generate.mock.calls[0]![0] as string;
  const payload: unknown = JSON.parse(prompt.slice(prompt.indexOf("\n") + 1));
  expect(payload).toMatchObject({
    fields: [{ id: "field", label: "Full legal name", options: [] }],
    facts: expect.arrayContaining([expect.objectContaining({ id: "demo-name" })]),
  });

  sdk.generate.mockResolvedValueOnce(
    answer([{ fieldId: resolved.id, factId: "demo-name" }]),
  );
  await expect(infer(mixed, [demoMemory])).rejects.toThrow(
    "Unknown field or fact ID",
  );
});
it("skips the SDK when all blank fields already have rule-based proposals", async () => {
  const resolved = { ...snapshot.fields[0]!, label: "Name" };
  await expect(
    infer({ ...snapshot, fields: [resolved] }, [demoMemory]),
  ).rejects.toThrow("No unresolved fields");
  expect(sdk.getModel).not.toHaveBeenCalled();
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
  await vi.advanceTimersByTimeAsync(20_001);
  await result;
  await expect(infer(snapshot, [demoMemory])).rejects.toThrow(
    "still finishing",
  );
  resolve(answer([{ fieldId: "field", factId: "demo-name" }]));
  await vi.advanceTimersByTimeAsync(1);
});
