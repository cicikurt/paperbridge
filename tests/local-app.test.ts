import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  getToken: vi.fn(),
  initializeAppCheck: vi.fn(() => ({ name: "check" })),
  initializeApp: vi.fn(() => ({ name: "paperbridge-local" })),
}));
vi.mock("firebase/app", () => ({
  initializeApp: sdk.initializeApp,
  getApps: () => [],
}));
vi.mock("firebase/app-check", () => ({
  initializeAppCheck: sdk.initializeAppCheck,
  getToken: sdk.getToken,
  CustomProvider: class CustomProvider {},
  ReCaptchaEnterpriseProvider: class ReCaptchaEnterpriseProvider {},
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("MODE", "pb005-debug");
  vi.stubEnv("WXT_FIREBASE_PROJECT_ID", "test-project");
  vi.stubEnv("WXT_FIREBASE_API_KEY", "test-client-config");
  vi.stubEnv("WXT_FIREBASE_APP_ID", "test-app");
  vi.stubEnv("WXT_APP_CHECK_SITE_KEY", "");
  sdk.getToken.mockResolvedValue({ token: "not-a-real-token" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis, "FIREBASE_APPCHECK_DEBUG_TOKEN");
});

describe("M1 App Check setup boundary", () => {
  it("uses profile-local SDK debug mode without a site key, initializes once, and never returns the token", async () => {
    const { hasConfig, requireLocalApp } =
      await import("../apps/extension/lib/local-app");
    expect(hasConfig()).toBe(true);
    expect(await requireLocalApp()).toEqual({ name: "paperbridge-local" });
    await requireLocalApp();
    expect(Reflect.get(globalThis, "FIREBASE_APPCHECK_DEBUG_TOKEN")).toBe(true);
    expect(sdk.initializeAppCheck).toHaveBeenCalledTimes(1);
  });
  it("fails closed on a rejected token and allows manual retry", async () => {
    sdk.getToken.mockRejectedValueOnce(new Error("secret diagnostic"));
    const { requireLocalApp } = await import("../apps/extension/lib/local-app");
    await expect(requireLocalApp()).rejects.toThrow(
      "No private facts were sent",
    );
    await expect(requireLocalApp()).resolves.toEqual({
      name: "paperbridge-local",
    });
  });
  it("bounds a stalled attestation request", async () => {
    vi.useFakeTimers();
    sdk.getToken.mockReturnValue(new Promise(() => {}));
    const { requireLocalApp } = await import("../apps/extension/lib/local-app");
    const result = expect(requireLocalApp()).rejects.toThrow(
      "App Check unavailable",
    );
    await vi.advanceTimersByTimeAsync(20_001);
    await result;
  });
  it("does not enable debug authentication in production with only three config fields", async () => {
    vi.stubEnv("MODE", "production");
    const { hasConfig, requireLocalApp } =
      await import("../apps/extension/lib/local-app");
    expect(hasConfig()).toBe(false);
    await expect(requireLocalApp()).rejects.toThrow("configuration missing");
    expect(sdk.initializeApp).not.toHaveBeenCalled();
    expect(
      Reflect.get(globalThis, "FIREBASE_APPCHECK_DEBUG_TOKEN"),
    ).toBeUndefined();
  });
});
