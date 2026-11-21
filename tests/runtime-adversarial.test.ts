import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listen: vi.fn(), handle: vi.fn() }));
vi.mock("../apps/extension/node_modules/wxt/dist/browser.mjs", () => ({
  browser: {
    runtime: {
      getManifest: () => ({}),
      id: "trusted-extension",
      getURL: (path: string) => `chrome-extension://trusted-extension${path}`,
      onMessage: { addListener: mocks.listen },
      onInstalled: { addListener: vi.fn() },
    },
  },
}));
vi.mock("../apps/extension/lib/controller", () => ({
  handle: mocks.handle,
  memoryStore: {},
  protection: undefined,
  invalidateLiveTask: vi.fn(),
}));
import background from "../apps/extension/entrypoints/background";

const trusted = {
  id: "trusted-extension",
  url: "chrome-extension://trusted-extension/sidepanel.html",
};
const message = { channel: "paperbridge-ui", action: "erase" };
beforeEach(() => {
  mocks.listen.mockClear();
  mocks.handle.mockReset();
  background.main();
});
it.each([
  { ...trusted, id: "other-extension" },
  { ...trusted, url: "https://example.test/sidepanel.html" },
  {
    ...trusted,
    url: "chrome-extension://trusted-extension/public-lookup.html",
  },
  { ...trusted, url: `${trusted.url}?pretend=trusted` },
  { id: trusted.id },
  {},
])("rejects forged runtime sender %j before controller execution", (sender) => {
  const listener = mocks.listen.mock.calls[0][0];
  expect(listener(message, sender)).toBeUndefined();
  expect(listener({ ...message, action: "hub-pair" }, sender)).toBeUndefined();
  expect(listener({ ...message, action: "hub-approve" }, sender)).toBeUndefined();
  expect(mocks.handle).not.toHaveBeenCalled();
});
it("does not permit Hub messages in the offline distribution", async () => {
  const listener = mocks.listen.mock.calls[0][0];
  expect(await listener({ ...message, action: "hub-pair" }, trusted)).toEqual({
    error: "Operation unavailable or stale. Rescan and try again.",
  });
  expect(mocks.handle).not.toHaveBeenCalled();
});
it("rejects a forged DOM channel even from the panel", () => {
  expect(
    mocks.listen.mock.calls[0][0](
      { ...message, channel: "paperbridge-dom" },
      trusted,
    ),
  ).toBeUndefined();
  expect(mocks.handle).not.toHaveBeenCalled();
});
it("serializes pending operations and recovers after rejection without exposing raw errors", async () => {
  let rejectFirst!: (reason: Error) => void;
  mocks.handle.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectFirst = reject;
      }),
  );
  mocks.handle.mockResolvedValueOnce("second finished");
  const listener = mocks.listen.mock.calls[0][0];
  const first = listener({ ...message, action: "apply" }, trusted);
  const second = listener({ ...message, action: "cancel" }, trusted);
  await Promise.resolve();
  expect(mocks.handle.mock.calls.map((call) => call[0])).toEqual(["apply"]);
  rejectFirst(new Error("PRIVATE_VALUE provider failure"));
  expect(await first).toEqual({
    error: "Operation unavailable or stale. Rescan and try again.",
  });
  expect(await second).toEqual({ value: "second finished" });
  expect(mocks.handle.mock.calls.map((call) => call[0])).toEqual([
    "apply",
    "cancel",
  ]);
});
