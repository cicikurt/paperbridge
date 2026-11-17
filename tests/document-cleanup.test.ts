import { afterEach, expect, it, vi } from "vitest";
import { cleanupDocumentResources } from "../apps/extension/lib/document-import";

afterEach(() => vi.useRealTimers());

it("terminates native worker immediately even when PDF transport cleanup never settles", async () => {
  vi.useFakeTimers();
  const destroy = vi.fn(() => new Promise<void>(() => {}));
  const terminate = vi.fn();
  const result = cleanupDocumentResources({ destroy }, undefined, {
    terminate,
  });
  expect(terminate).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1_001);
  await expect(result).resolves.toBeUndefined();
});

it("terminates native worker when resource creation failed and wrapper cleanup throws", async () => {
  const terminate = vi.fn();
  await expect(
    cleanupDocumentResources(
      undefined,
      {
        destroy: () => {
          throw new Error("broken wrapper");
        },
      },
      { terminate },
    ),
  ).resolves.toBeUndefined();
  expect(terminate).toHaveBeenCalledOnce();
});

it("does not mask parse errors with a rejected transport destroy", async () => {
  const terminate = vi.fn();
  await expect(
    cleanupDocumentResources(
      {
        destroy: async () => {
          throw new Error("transport failed");
        },
      },
      undefined,
      { terminate },
    ),
  ).resolves.toBeUndefined();
  expect(terminate).toHaveBeenCalledOnce();
});
