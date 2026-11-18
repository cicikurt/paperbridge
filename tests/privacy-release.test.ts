import { afterEach, expect, it, vi } from "vitest";
import {
  admissionsQuery,
  preparePublicQuery,
} from "../apps/extension/lib/public-query";
import { publicCloudError } from "../apps/extension/lib/public-cloud";

vi.mock("wxt", () => ({ defineConfig: (config: unknown) => config }));
vi.mock("../scripts/prepare-ocr-assets.mjs", () => ({
  prepareOcrAssets: vi.fn(),
}));
import config from "../apps/extension/wxt.config";

afterEach(() => vi.unstubAllEnvs());

it("release manifest has alarms and only a user-requested HTTPS host range", () => {
  const manifest = (
    config.manifest as (env: { mode: string }) => Record<string, unknown>
  )({ mode: "production" });
  expect(manifest.permissions).toEqual(["sidePanel", "activeTab", "scripting", "alarms"]);
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.optional_host_permissions).toEqual(["https://*/*"]);
  expect(manifest.content_security_policy).toEqual({
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
  });
  // wasm-unsafe-eval is required by local OCR, not permission for remote JS.
  expect(manifest.name).toBe("PaperBridge");
});

it("the offline distribution still builds with the original isolated permissions", () => {
  const manifest = (config.manifest as (env: { mode: string }) => Record<string, unknown>)({ mode: "offline" });
  expect(manifest.permissions).toEqual(["sidePanel", "activeTab", "scripting"]);
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.optional_host_permissions).toBeUndefined();
});

it("debug network permissions remain limited to explicitly selected build modes", () => {
  const manifest = config.manifest as (env: {
    mode: string;
  }) => Record<string, unknown>;
  expect(manifest({ mode: "pb005-debug" }).host_permissions).toEqual([
    "https://content-firebaseappcheck.googleapis.com/*",
  ]);
  expect(manifest({ mode: "pb007-debug" }).host_permissions).toEqual([
    "https://content-firebaseappcheck.googleapis.com/*",
    "https://firebasevertexai.googleapis.com/*",
  ]);
  for (const mode of ["production", "development", "pb007", "pb005"])
    expect(manifest({ mode }).host_permissions).toBeUndefined();
});

it.each(["memory", "source", "prompt", "url", "headers", "debugToken"])(
  "public broker rejects a private %s field instead of forwarding it",
  (key) => {
    expect(
      preparePublicQuery({
        ...admissionsQuery,
        [key]: "PRIVATE_RELEASE_CANARY",
      }),
    ).toBeUndefined();
    expect(JSON.stringify(preparePublicQuery(admissionsQuery))).not.toContain(
      "PRIVATE_RELEASE_CANARY",
    );
  },
);

it("public errors never echo private provider messages, details or URLs", () => {
  for (const status of [400, 401, 403, 429, 500, 503]) {
    const error = Object.assign(new Error("PRIVATE_RELEASE_CANARY"), {
      code: "PRIVATE_RELEASE_CANARY",
      customErrorData: {
        status,
        errorDetails: [{ reason: "PRIVATE_RELEASE_CANARY" }],
      },
      url: "https://example.invalid/?private=PRIVATE_RELEASE_CANARY",
    });
    expect(publicCloudError(error)).not.toContain("PRIVATE_RELEASE_CANARY");
  }
});

it("production refuses public cloud lookup even with Firebase configuration populated", async () => {
  vi.stubEnv("MODE", "production");
  for (const key of [
    "WXT_FIREBASE_PROJECT_ID",
    "WXT_FIREBASE_API_KEY",
    "WXT_FIREBASE_APP_ID",
  ])
    vi.stubEnv(key, "synthetic-configuration");
  vi.resetModules();
  const module = await import("../apps/extension/lib/public-cloud");
  expect(module.debugBuild).toBe(false);
  expect(module.publicCloudNotice).toContain(
    "Production App Check has not been verified",
  );
  await expect(module.sendPublicQuery(admissionsQuery, false)).rejects.toThrow(
    "unavailable in this build",
  );
  expect(
    (globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: unknown })
      .FIREBASE_APPCHECK_DEBUG_TOKEN,
  ).toBeUndefined();
});
