import { openSavedInfo, openWorkspace } from "../sidepanel-navigation";
import { test, expect, chromium } from "@playwright/test";
import { cp, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { makeTextPdf } from "../fixtures/text-pdf";

test("release PDF memory canaries stay out of network, logs and automatic exports", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "paperbridge-privacy-"));
  const extension = path.join(folder, "extension");
  await cp("apps/extension/.output/chrome-mv3", extension, { recursive: true });
  const manifest = JSON.parse(
    await readFile(path.join(extension, "manifest.json"), "utf8"),
  );
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.permissions).toEqual(["sidePanel", "activeTab", "scripting", "alarms"]);
  expect(manifest.optional_host_permissions).toEqual(["https://*/*"]);
  // Test-only host grant replaces the browser toolbar's activeTab gesture.
  manifest.host_permissions = ["http://127.0.0.1/*"];
  await writeFile(
    path.join(extension, "manifest.json"),
    JSON.stringify(manifest),
  );
  const context = await chromium.launchPersistentContext(
    path.join(folder, "profile"),
    {
      channel: "chromium",
      headless: true,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    },
  );
  const selected = "PB_PRIVATE_CONFIRMED_7E31";
  const unselected = "PB_PRIVATE_RAW_9B42";
  const wire: string[] = [];
  const remote: string[] = [];
  const logs: string[] = [];
  const downloads: string[] = [];
  const headerReads: Promise<void>[] = [];
  try {
    // Block external requests before opening the app; never send canaries to a server.
    await context.route(/^https?:/, async (route) => {
      if (new URL(route.request().url()).origin === "http://127.0.0.1:5173")
        await route.continue();
      else await route.abort("blockedbyclient");
    });
    context.on("request", (request) => {
      if (!/^https?:/.test(request.url())) return;
      wire.push(request.url(), request.postData() ?? "");
      headerReads.push(
        request.allHeaders().then((headers) => {
          wire.push(JSON.stringify(headers));
        }),
      );
      if (new URL(request.url()).origin !== "http://127.0.0.1:5173")
        remote.push(request.url());
    });
    context.on("console", (message) => logs.push(message.text()));
    context.on("page", (page) => {
      page.on("pageerror", (error) => logs.push(error.message));
      page.on("download", (download) =>
        downloads.push(download.suggestedFilename()),
      );
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const base = `chrome-extension://${new URL(worker.url()).host}`;
    const form = await context.newPage();
    await form.goto("http://127.0.0.1:5173/");
    const panel = await context.newPage();
    await panel.goto(`${base}/sidepanel.html`);
    await form.bringToFront();
    await panel
      .getByRole("button", { name: "Check this page", exact: true })
      .click();
    await openSavedInfo(panel, "Add information", "Add from a file");
    await panel
      .getByLabel("Document or image file", { exact: true })
      .setInputFiles({
        name: "synthetic-private-canaries.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from(
          makeTextPdf([[`Name: ${selected}`, `School: ${unselected}`]]),
        ),
      });
    await panel
      .getByRole("checkbox", { name: "Select name from page 1, line 1" })
      .check();
    await panel.getByLabel("Whose information?").selectOption("self");
    await panel.getByLabel("Where to save").selectOption("permanent");
    await panel
      .getByRole("button", { name: "Save selected details", exact: true })
      .click();
    await expect(
      panel.getByText(
        "Selected facts and source excerpts saved locally. Rescan before filling.",
        { exact: true },
      ),
    ).toBeVisible();
    await panel.reload();
    await openWorkspace(panel, "Saved info");
    await expect(panel.getByText(selected, { exact: true })).toBeVisible();
    await expect(panel.getByText(unselected, { exact: true })).toHaveCount(0);
    const durable = await panel.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("paperbridge");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        return JSON.stringify(
          await Promise.all(
            Array.from(db.objectStoreNames).map(
              (name) =>
                new Promise((resolve, reject) => {
                  const request = db
                    .transaction(name)
                    .objectStore(name)
                    .getAll();
                  request.onsuccess = () => resolve(request.result);
                  request.onerror = () => reject(request.error);
                }),
            ),
          ),
        );
      } finally {
        db.close();
      }
    });
    expect(durable).toContain(selected);
    expect(durable).not.toContain(unselected);
    // Do not consent to website disclosure. Merely storing/previewing is not consent.
    expect(
      await form
        .locator("input")
        .evaluateAll((inputs) =>
          inputs.map((input) => (input as HTMLInputElement).value).join(" "),
        ),
    ).not.toContain(selected);
    const publicPage = await context.newPage();
    await publicPage.goto(`${base}/public-lookup.html`);
    await expect(
      publicPage.getByText(/Production App Check has not been verified/),
    ).toBeVisible();
    expect(await publicPage.locator("body").innerText()).not.toContain(
      selected,
    );
    await Promise.all(headerReads);
    for (const canary of [selected, unselected]) {
      expect(wire.join("\n")).not.toContain(canary);
      expect(logs.join("\n")).not.toContain(canary);
    }
    expect(remote).toEqual([]);
    expect(downloads).toEqual([]);
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true });
  }
});
