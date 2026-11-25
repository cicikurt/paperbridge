import { openSavedInfo, openWorkspace } from "../sidepanel-navigation";
import {
  expect,
  test,
  chromium,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTextPdf } from "../fixtures/text-pdf";

test("upgrades an existing Chrome profile, locks and recovers protected data", async () => {
  await mkdir("tmp", { recursive: true });
  const directory = path.resolve(await mkdtemp("tmp/pb042-chrome-"));
  const extension = path.join(directory, "extension");
  const profile = path.join(directory, "profile");
  const passphrase = "Synthetic PB-042 passphrase only";
  const marker = "PB042_SAMPLE_CONFIRMED_D619";
  const discarded = "PB042_SAMPLE_UNAPPROVED_FE24";
  const updated = "PB042_SAMPLE_EDITED_130C";
  const retained = "PB042_SAMPLE_RETAINED_8DDC";
  const requests: string[] = [];
  const logs: string[] = [];
  const downloads: string[] = [];

  async function start(profilePath: string) {
    const context = await chromium.launchPersistentContext(profilePath, {
      channel: "chromium",
      headless: true,
      timeout: 15000,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    });
    await context.route(/^https?:/, (route) => route.abort());
    context.on("request", (request) => {
      if (/^https?:/.test(request.url()))
        requests.push(request.url(), request.postData() ?? "");
    });
    context.on("console", (message) => logs.push(message.text()));
    return context;
  }

  async function open(context: BrowserContext, url: string) {
    const panel = await context.newPage();
    panel.on("pageerror", (error) => logs.push(error.message));
    panel.on("download", (download) =>
      downloads.push(download.suggestedFilename()),
    );
    await panel.goto(url);
    return panel;
  }

  const visitMemory = (page: Page) => openWorkspace(page, "Saved info");
  async function importName(page: Page, value: string, second: string) {
    await openSavedInfo(page, "Add information", "Add from a file");
    await page
      .getByLabel("Document or image file", { exact: true })
      .setInputFiles({
        name: "synthetic-pb042.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from(
          makeTextPdf([[`Name: ${value}`, `School: ${second}`]]),
        ),
      });
    await page
      .getByRole("checkbox", { name: "Select name from page 1, line 1" })
      .check();
    await page.getByLabel("Whose information?").selectOption("self");
    await page.getByLabel("Where to save").selectOption("permanent");
    await page
      .getByRole("button", { name: "Save selected details", exact: true })
      .click();
    await visitMemory(page);
    await expect(page.getByText(value, { exact: true })).toBeVisible();
  }

  async function downloadBackup(panel: Page, target: string) {
    const download = panel.waitForEvent("download");
    await panel
      .getByRole("button", { name: "Download encrypted backup" })
      .click();
    await (await download).saveAs(target);
    const contents = await readFile(target, "utf8");
    expect(contents).not.toContain(updated);
    expect(contents).not.toContain(retained);
    expect(contents).not.toContain(passphrase);
    return contents;
  }
  async function rawRows(panel: Page) {
    return panel.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open("paperbridge");
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const values = await Promise.all(
          [...db.objectStoreNames].map(
            (name) =>
              new Promise((resolve, reject) => {
                const request = db.transaction(name).objectStore(name).getAll();
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
              }),
          ),
        );
        return JSON.stringify(values, (_key, value) =>
          value instanceof Uint8Array
            ? `ciphertext:${value.byteLength}`
            : value,
        );
      } finally {
        db.close();
      }
    });
  }

  await cp("apps/extension/.output/chrome-mv3", extension, { recursive: true });
  const old = await start(path.join(directory, "legacy-profile"));
  const worker =
    old.serviceWorkers()[0] ??
    (await old.waitForEvent("serviceworker", { timeout: 15000 }));
  const url = `chrome-extension://${new URL(worker.url()).host}/sidepanel.html`;
  try {
    const panel = await open(old, url);
    await visitMemory(panel);
    await importName(panel, marker, discarded);
    expect(await rawRows(panel)).toContain(marker);
  } finally {
    await old.close();
  }

  // Carry the old persistent data and extension ID across, without Chrome's cached worker script.
  await mkdir(path.join(profile, "Default"), { recursive: true });
  await cp(
    path.join(directory, "legacy-profile", "Default", "IndexedDB"),
    path.join(profile, "Default", "IndexedDB"),
    { recursive: true },
  );
  await cp("apps/extension/.output/chrome-mv3-pb042", extension, {
    recursive: true,
  });
  const manifest = JSON.parse(
    await readFile(path.join(extension, "manifest.json"), "utf8"),
  );
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.permissions).toEqual([
    "sidePanel",
    "activeTab",
    "scripting",
    "alarms",
  ]);
  expect(manifest.optional_host_permissions).toEqual(["https://*/*"]);

  let recovery: string;
  const candidate = await start(profile);
  try {
    const panel = await open(candidate, url);
    await expect(
      panel.getByRole("heading", { name: "Protected storage", exact: true }),
    ).toBeVisible();
    const state = await panel.evaluate(
      () =>
        new Promise((resolve) => {
          chrome.runtime.sendMessage(
            { channel: "paperbridge-ui", action: "vault-status" },
            (reply) =>
              resolve(reply ?? { error: chrome.runtime.lastError?.message }),
          );
        }),
    );
    expect(state).toEqual({ value: { configured: false, unlocked: false } });
    await panel.getByLabel("Passphrase", { exact: true }).fill(passphrase);
    await panel
      .getByLabel("Repeat passphrase", { exact: true })
      .fill(passphrase);
    await panel.getByRole("button", { name: "Set up protection" }).click();
    await expect(
      panel.getByRole("heading", { name: "Save your recovery code" }),
    ).toBeVisible();
    recovery = await panel.locator("output").innerText();
    expect(recovery).toMatch(/^[a-f0-9]{64}$/);
    await panel.getByRole("button", { name: "I saved the code" }).click();
    await visitMemory(panel);
    await expect(panel.getByText(marker, { exact: true })).toBeVisible();
    const rows = await rawRows(panel);
    expect(rows).toContain("ciphertext:");
    expect(rows).not.toContain(marker);
    expect(rows).not.toContain(discarded);
    expect(rows).not.toContain("synthetic-pb042.pdf");
    await panel.getByRole("button", { name: new RegExp(marker) }).click();
    await panel.getByLabel("Edit name").fill(updated);
    await panel.getByRole("heading", { name: "Saved entry" }).click();
    await expect(panel.getByRole("status")).toContainText("Changes saved.");
    await visitMemory(panel);
    await expect(panel.getByText(updated, { exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Lock protected storage" }).click();
    await expect(
      panel.getByRole("heading", { name: "Unlock protected storage" }),
    ).toBeVisible();
    await expect(panel.getByText(updated, { exact: true })).toHaveCount(0);
  } finally {
    await candidate.close();
  }

  const reopened = await start(profile);
  const beforeDelete = path.join(directory, "before-delete.json");
  const afterDelete = path.join(directory, "after-delete.json");
  const damaged = path.join(directory, "damaged.json");
  let checkpoint: string;
  try {
    const panel = await open(reopened, url);
    await panel
      .getByLabel("Passphrase", { exact: true })
      .fill("incorrect synthetic passphrase");
    await panel.getByRole("button", { name: "Unlock", exact: true }).click();
    await expect(panel.getByRole("status")).toContainText("could not unlock");
    await panel.getByRole("button", { name: "Use recovery code" }).click();
    await panel.getByLabel("Recovery code").fill(recovery);
    await panel.getByRole("button", { name: "Unlock", exact: true }).click();
    await visitMemory(panel);
    await expect(panel.getByText(updated, { exact: true })).toBeVisible();
    await panel.getByText("Encrypted backup", { exact: true }).click();
    await downloadBackup(panel, beforeDelete);
    await panel.getByRole("button", { name: new RegExp(updated) }).click();
    await panel.getByRole("button", { name: "Delete saved entry" }).click();
    await expect(
      panel.getByText("Entry deleted.", { exact: true }),
    ).toBeVisible();
    await panel.reload();
    await visitMemory(panel);
    await expect(panel.getByText(updated, { exact: true })).toHaveCount(0);
    expect(await rawRows(panel)).not.toContain(updated);
    await importName(panel, retained, discarded);
    await panel.getByText("Encrypted backup", { exact: true }).click();
    const archive = await downloadBackup(panel, afterDelete);
    expect(archive).not.toContain(recovery);
    const altered = JSON.parse(archive);
    altered.sealed = altered.sealed.slice(0, -2);
    await writeFile(damaged, JSON.stringify(altered));
    await panel
      .getByRole("button", { name: "Show current restore checkpoint" })
      .click();
    checkpoint = await panel
      .getByLabel("Current restore checkpoint")
      .innerText();
  } finally {
    await reopened.close();
  }

  const target = await start(path.join(directory, "replacement-profile"));
  try {
    const panel = await open(target, url);
    await panel
      .getByLabel("Passphrase", { exact: true })
      .fill("Synthetic replacement profile passphrase");
    await panel
      .getByLabel("Repeat passphrase", { exact: true })
      .fill("Synthetic replacement profile passphrase");
    await panel.getByRole("button", { name: "Set up protection" }).click();
    await panel.getByRole("button", { name: "I saved the code" }).click();
    await panel.getByText("Encrypted backup", { exact: true }).click();
    const restore = async (file: string, code: string) => {
      await panel.getByLabel("Encrypted backup file").setInputFiles(file);
      await panel.getByLabel("Source recovery code").fill(code);
      await panel.getByLabel("Current source checkpoint").fill(checkpoint);
      await panel
        .getByRole("button", { name: "Verify and restore backup" })
        .click();
    };
    for (const [file, code] of [
      [beforeDelete, recovery],
      [damaged, recovery],
      [afterDelete, "0".repeat(64)],
    ]) {
      await restore(file!, code!);
      await expect(panel.getByText(/Backup stayed isolated/)).toBeVisible();
      expect(await rawRows(panel)).not.toContain("sealed");
    }
    await restore(afterDelete, recovery);
    await expect(panel.getByText(/Restored 1 active memories/)).toBeVisible();
    await visitMemory(panel);
    await expect(panel.getByText(retained, { exact: true })).toBeVisible();
    await expect(panel.getByText(updated, { exact: true })).toHaveCount(0);
    expect(await rawRows(panel)).not.toContain(retained);
  } finally {
    await target.close();
  }

  expect(downloads).toEqual([
    "paperbridge-encrypted-backup.json",
    "paperbridge-encrypted-backup.json",
  ]);
  for (const value of [
    marker,
    discarded,
    updated,
    retained,
    passphrase,
    recovery,
  ]) {
    expect(requests.join("\n")).not.toContain(value);
    expect(logs.join("\n")).not.toContain(value);
  }
});
