import { test, expect, chromium } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("packaged Hub help explains synthetic connection states without granting access", async () => {
  const profile = await mkdtemp(path.join(tmpdir(), "pb-hub-help-"));
  const extension = path.resolve("apps/extension/.output/chrome-mv3");
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    viewport: { width: 420, height: 900 },
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  });
  try {
    const remote: string[] = [],
      errors: string[] = [];
    context.on("request", (request) => {
      if (/^https?:/.test(request.url())) remote.push(request.url());
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const panel = await context.newPage();
    panel.on("pageerror", (error) => errors.push(error.message));
    await panel.goto(
      `chrome-extension://${new URL(worker.url()).host}/sidepanel.html`,
    );
    await panel.getByRole("button", { name: "Settings", exact: true }).click();
    await panel.getByRole("button", { name: "Device sync", exact: true }).click();
    await panel.getByText("Connection help", { exact: true }).click();
    await expect(
      panel.getByRole("heading", { name: "No confirmed Hub connection" }),
    ).toBeVisible();
    await panel
      .getByLabel("Hub HTTPS address")
      .fill("http://hub.example.invalid");
    await panel
      .getByLabel("Device name", { exact: true })
      .fill("Synthetic test");
    await panel.getByLabel("One-time pairing code").fill("A".repeat(43));
    await panel
      .getByRole("button", { name: "Authorize host and pair" })
      .click();
    await expect(panel.getByRole("alert")).toContainText(
      "Check pairing details",
    );

    // Synthetic persisted state in a fresh test profile, not real server failures.
    for (const [status, reason, heading] of [
      ["disabled", "", "Paired; sync is off"],
      ["paused", "", "Sync is paused"],
      ["permission", "", "Host access required"],
      ["authentication", "", "Pair this device again"],
      ["forbidden", "", "Device access denied"],
      ["epoch", "", "Hub vault changed"],
      ["protocol", "", "Hub response not supported"],
      ["active", "rate", "Hub request limit reached"],
      ["active", "network", "Network or TLS check needed"],
      ["active", "local", "Local storage needs attention"],
    ]) {
      await panel.evaluate(
        async ({ status, reason }) => {
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const open = indexedDB.open("paperbridge");
            open.onsuccess = () => resolve(open.result);
            open.onerror = () => reject(open.error);
          });
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction("hubConnections", "readwrite");
            tx.objectStore("hubConnections").put({
              id: "active",
              connectionId: "diagnostic-fixture",
              origin: "https://hub.example.invalid",
              deviceId: "5e87971d-7945-4b40-97db-faf83548129c",
              displayName: "Synthetic test",
              token: "PRIVATE-FIXTURE-TOKEN",
              tokenExpiresAt: "2099-01-01T00:00:00.000Z",
              status,
              initialized: true,
              cursor: "0",
              hasMore: false,
              attempts: 1,
              retryAt: Date.now() + 3600000,
              ...(reason ? { retryReason: reason } : {}),
            });
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
          db.close();
        },
        { status, reason },
      );
      await panel.reload();
      await panel
        .getByRole("button", { name: "Settings", exact: true })
        .click();
      await panel.getByRole("button", { name: "Device sync", exact: true }).click();
      await expect(
        panel
          .getByRole("region", { name: "Connection help" })
          .getByRole("heading", { name: heading, exact: true }),
      ).toBeVisible();
      await expect(panel.locator("body")).not.toContainText(
        "PRIVATE-FIXTURE-TOKEN",
      );
      if (reason) await expect(panel.locator("time")).toHaveCount(1);
      if (
        status === "disabled" ||
        status === "paused" ||
        status === "permission"
      )
        await expect(
          panel.getByRole("button", { name: "Enable Hub sync" }),
        ).toBeDisabled();
    }
    await panel.screenshot({ path: "tmp/hub-diagnostics.png", fullPage: true });
    expect(
      await panel.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(420);
    expect(remote).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});
