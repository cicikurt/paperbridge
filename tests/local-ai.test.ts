import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { Snapshot } from "../packages/contracts/src";
import { demoMemory } from "../packages/test-fixtures";
const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  generate: vi.fn(),
  getModel: vi.fn(),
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
  sdk.init.mockResolvedValue(undefined);
  sdk.generate.mockResolvedValue(
    answer([{ fieldId: "field", factId: "demo-name" }]),
  );
  sdk.getModel.mockReturnValue({
    initializeDeviceModel: sdk.init,
    generateContent: sdk.generate,
  });
});
afterEach(() => vi.useRealTimers());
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
