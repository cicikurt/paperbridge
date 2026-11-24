import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  admissionsQuery,
  preparePublicQuery,
} from "../apps/extension/lib/public-query";

const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  check: vi.fn(),
  token: vi.fn(),
  getAI: vi.fn(() => ({})),
  model: vi.fn(),
  generate: vi.fn(),
}));
vi.mock("firebase/app", () => ({ getApps: () => [], initializeApp: sdk.init }));
vi.mock("firebase/app-check", () => ({
  CustomProvider: class {},
  initializeAppCheck: sdk.check,
  getToken: sdk.token,
}));
vi.mock("firebase/ai", () => ({
  AgentPlatformBackend: class {
    constructor(readonly location: string) {}
  },
  getAI: sdk.getAI,
  GoogleAIBackend: class {},
  getGenerativeModel: sdk.model,
  InferenceMode: { ONLY_IN_CLOUD: "only_in_cloud" },
  InferenceSource: { IN_CLOUD: "in_cloud" },
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("MODE", "pb007-debug");
  vi.stubEnv("WXT_FIREBASE_PROJECT_ID", "public-test-project");
  vi.stubEnv("WXT_FIREBASE_API_KEY", "public-test-config");
  vi.stubEnv("WXT_FIREBASE_APP_ID", "public-test-app");
  vi.stubEnv("WXT_FIREBASE_AI_BACKEND", "");
  sdk.init.mockReturnValue({ name: "paperbridge-public" });
  sdk.check.mockReturnValue({});
  sdk.token.mockResolvedValue({ token: "test-only" });
  sdk.model.mockReturnValue({ generateContent: sdk.generate });
  sdk.generate.mockResolvedValue({
    response: {
      inferenceSource: "in_cloud",
      text: () => "Public response",
      candidates: [],
    },
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis, "FIREBASE_APPCHECK_DEBUG_TOKEN");
});

describe("restricted public cloud broker", () => {
  it.each([
    { ...admissionsQuery, language: "en" },
    { ...admissionsQuery, language: "zh" },
    { schemaVersion: 1, formRef: "irs-w9", questionRef: "federal-tax-classification", language: "en" },
    { schemaVersion: 1, formRef: "irs-w9", questionRef: "federal-tax-classification", language: "zh" },
  ])(
    "sends exactly the previewed $formRef template in $language after App Check",
    async (query) => {
      const { sendPublicQuery } =
        await import("../apps/extension/lib/public-cloud");
      await expect(sendPublicQuery(query, false)).resolves.toMatchObject({
        text: "Public response",
      });
      expect(sdk.generate).toHaveBeenCalledTimes(1);
      expect(sdk.generate.mock.calls[0]![0]).toBe(
        preparePublicQuery(query)!.prompt,
      );
      expect(sdk.generate.mock.calls[0]![1]).toEqual({
        signal: expect.any(AbortSignal),
      });
      expect(sdk.token.mock.invocationCallOrder[0]).toBeLessThan(
        sdk.generate.mock.invocationCallOrder[0]!,
      );
      expect(sdk.model.mock.calls[0]![1]).toEqual({
        mode: "only_in_cloud",
        inCloudParams: { model: "gemini-3.5-flash-lite" },
      });
    },
  );
  it("only enables search on an explicit boolean true", async () => {
    const { sendPublicQuery } =
      await import("../apps/extension/lib/public-cloud");
    await sendPublicQuery(admissionsQuery, true);
    expect(sdk.model.mock.calls[0]![1].inCloudParams.tools).toEqual([
      { googleSearch: {} },
    ]);
  });
  it("routes the previewed prompt through global Agent Platform when configured", async () => {
    vi.stubEnv("WXT_FIREBASE_AI_BACKEND", "agent-platform");
    const { publicBackendLabel, publicCloudError, sendPublicQuery } =
      await import("../apps/extension/lib/public-cloud");
    await sendPublicQuery(admissionsQuery, false);
    expect(sdk.getAI).toHaveBeenCalledWith(expect.anything(), {
      backend: expect.objectContaining({ location: "global" }),
    });
    expect(sdk.generate.mock.calls[0]![0]).toBe(
      preparePublicQuery(admissionsQuery)!.prompt,
    );
    expect(publicBackendLabel).toBe("Agent Platform Gemini API");
    expect(publicCloudError({ code: "api-not-enabled" })).toContain(
      publicBackendLabel,
    );
  });
  it.each([
    [{ ...admissionsQuery, prompt: "PRIVATE_NOTE" }, false],
    [{ ...admissionsQuery, userValue: "PRIVATE_VALUE" }, false],
    [
      { ...admissionsQuery, url: "https://example.test/?signature=PRIVATE" },
      false,
    ],
    [{ ...admissionsQuery, dom: "<form>PRIVATE_DOM</form>" }, false],
    [{ ...admissionsQuery, questionRef: "unknown" }, false],
    [admissionsQuery, "true"],
    [admissionsQuery, { text: "PRIVATE_SEARCH" }],
    [admissionsQuery, null],
  ])(
    "rejects input before initialization or networking",
    async (query, search) => {
      const { sendPublicQuery } =
        await import("../apps/extension/lib/public-cloud");
      await expect(sendPublicQuery(query, search as boolean)).rejects.toThrow(
        "Invalid public query",
      );
      expect(sdk.init).not.toHaveBeenCalled();
      expect(sdk.check).not.toHaveBeenCalled();
      expect(sdk.token).not.toHaveBeenCalled();
      expect(sdk.model).not.toHaveBeenCalled();
      expect(sdk.generate).not.toHaveBeenCalled();
    },
  );
  it("captures the approved request before asynchronous App Check", async () => {
    let release!: () => void;
    sdk.token.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const { sendPublicQuery } =
      await import("../apps/extension/lib/public-cloud");
    const query = { ...admissionsQuery, language: "en" as "en" | "zh" };
    const expected = preparePublicQuery(query)!.prompt;
    const pending = sendPublicQuery(query, false);
    await vi.waitFor(() => expect(sdk.token).toHaveBeenCalled());
    query.language = "zh";
    Object.assign(query, { prompt: "PRIVATE_LATE_VALUE" });
    release();
    await pending;
    expect(sdk.generate.mock.calls[0]![0]).toBe(expected);
  });
  it("keeps production closed and does not enable debug mode", async () => {
    vi.stubEnv("MODE", "production");
    const { sendPublicQuery } =
      await import("../apps/extension/lib/public-cloud");
    await expect(sendPublicQuery(admissionsQuery, false)).rejects.toThrow(
      "Production App Check",
    );
    expect(sdk.init).not.toHaveBeenCalled();
    expect(sdk.generate).not.toHaveBeenCalled();
    expect(
      Reflect.get(globalThis, "FIREBASE_APPCHECK_DEBUG_TOKEN"),
    ).toBeUndefined();
  });
  it("does not generate or retry automatically after rejected attestation", async () => {
    sdk.token.mockRejectedValue(new Error("attestation rejected"));
    const { sendPublicQuery } =
      await import("../apps/extension/lib/public-cloud");
    await expect(sendPublicQuery(admissionsQuery, false)).rejects.toThrow(
      "attestation rejected",
    );
    expect(sdk.token).toHaveBeenCalledTimes(1);
    expect(sdk.generate).not.toHaveBeenCalled();
  });
});
