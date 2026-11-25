import { test, expect, chromium } from "@playwright/test";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

test("production manifest refuses page access without a browser action grant", async () => {
  const profile = await mkdtemp(
    path.join(tmpdir(), "paperbridge-permissions-"),
  );
  const extension = path.resolve("apps/extension/.output/chrome-mv3");
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  });
  try {
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const id = new URL(worker.url()).host;
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:5173");
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${id}/sidepanel.html`);
    await page.bringToFront();
    await panel.getByRole("button", { name: "Check this page" }).click();
    await expect(panel.getByRole("status")).toContainText("unavailable");
    await expect(page.locator("[name=name]")).toHaveValue("");

    const requests: string[] = [];
    context.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol === "https:") requests.push(url.origin);
    });
    const result = await panel.evaluate(async () => {
      const api = (globalThis as unknown as { chrome: {
        permissions: { getAll(): Promise<{ origins?: string[] }> };
        runtime: { sendMessage(message: object): Promise<{ error?: string }> };
      } }).chrome;
      const granted = await api.permissions.getAll();
      const response = await api.runtime.sendMessage({
        channel: "paperbridge-ui", action: "hub-pair",
        payload: { origin: "https://localhost:19443", displayName: "Test", code: "A".repeat(43) },
      });
      return { origins: granted.origins, error: response.error };
    });
    expect(result.origins).toEqual([]);
    expect(result.error).toContain("Authorize the selected Hub host");
    await panel.getByRole("button", { name: "Settings", exact: true }).click();
    const opened = context.waitForEvent("page");
    await panel.getByRole("link", { name: "Look up public information" }).click();
    const lookup = await opened;
    await expect(
      lookup.getByRole("heading", { name: "Exact text to send" }),
    ).toBeVisible();
    await expect(lookup.getByRole("status")).toContainText(
      "unavailable in this build",
    );
    await lookup.getByText("Service details", { exact: true }).click();
    await expect(
      lookup.getByRole("button", { name: "Check App Check" }),
    ).toBeDisabled();
    await expect(
      lookup.getByRole("button", { name: "Send public question" }),
    ).toBeDisabled();
    await lookup.close();
    expect(requests).toEqual([]);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});
