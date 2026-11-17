import { afterEach, describe, expect, it, vi } from "vitest";
import { publicCloudError } from "../apps/extension/lib/public-cloud";
afterEach(() => vi.restoreAllMocks());
describe("public cloud failure categories", () => {
  it.each([401, 403, 429, 503])(
    "reports known HTTP %s without response payload or arbitrary code",
    (status) => {
      const result = publicCloudError({
        code: "private-canary",
        message: "PRIVATE_MESSAGE",
        customErrorData: { status },
        response: "PRIVATE_BODY",
      });
      expect(result).toContain(`HTTP ${status}`);
      expect(result).not.toMatch(/private|canary|PRIVATE/);
    },
  );
  it("uses fixed attestation and disabled-service categories", () => {
    expect(publicCloudError({ code: "appCheck/PRIVATE" })).toContain(
      "App Check could not obtain a token",
    );
    expect(publicCloudError({ code: "appCheck/PRIVATE" })).not.toContain(
      "PRIVATE",
    );
    expect(
      publicCloudError({
        customErrorData: { errorDetails: [{ reason: "SERVICE_DISABLED" }] },
      }),
    ).toContain("not enabled");
  });
  it.each(["AbortError", "TimeoutError"])(
    "shows bounded request timeout %s without hidden diagnostics",
    (name) => {
      expect(publicCloudError(new DOMException("PRIVATE", name))).toContain(
        "timed out",
      );
      expect(publicCloudError(new DOMException("PRIVATE", name))).not.toContain(
        "PRIVATE",
      );
    },
  );
  it("explains offline state while preserving local workflow", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(publicCloudError(new TypeError("PRIVATE"))).toContain(
      "offline. Local features remain available",
    );
  });
  it.each([
    undefined,
    null,
    "PRIVATE",
    { code: 123 },
    { customErrorData: { status: Symbol("secret"), errorDetails: [null] } },
    { customErrorData: { errorDetails: "PRIVATE" } },
  ])("malformed errors produce a fixed generic category", (error) => {
    expect(publicCloudError(error)).toMatch(/^Public lookup failed/);
    expect(publicCloudError(error)).not.toContain("PRIVATE");
  });
});
