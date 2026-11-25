import { test, expect, chromium } from "@playwright/test";
import { cp, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { makeTextPdf } from "../fixtures/text-pdf";

test("packaged PDF worker: preview, explicit confirmation, source provenance and task-only persistence", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "paperbridge-pdf-"));
  const extension = path.join(folder, "extension");
  await cp("apps/extension/.output/chrome-mv3", extension, { recursive: true });
  const manifest = JSON.parse(
    await readFile(path.join(extension, "manifest.json"), "utf8"),
  );
  expect(manifest.host_permissions).toBeUndefined();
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
  try {
    const external: string[] = [];
    const errors: string[] = [];
    context.on("request", (request) => {
      if (
        /^https?:/.test(request.url()) &&
        !request.url().startsWith("http://127.0.0.1:5173/")
      )
        external.push(new URL(request.url()).origin);
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const form = await context.newPage();
    await form.goto("http://127.0.0.1:5173/");
    const panel = await context.newPage();
    panel.on("pageerror", (error) => errors.push(error.message));
    await panel.goto(
      `chrome-extension://${new URL(worker.url()).host}/sidepanel.html`,
    );
    await form.bringToFront();
    await panel
      .getByRole("button", { name: "Scan current page", exact: true })
      .click();
    await panel.getByRole("button", { name: "Memory", exact: true }).click();
    const reviewFile = panel.getByLabel("Document or image file", { exact: true });
    const autoSave = panel.getByText("Automatic saving with local AI", { exact: true });
    const autoFile = panel.getByLabel("Extract and save my document locally", { exact: true });
    await expect(reviewFile).toBeVisible();
    await expect(autoFile).toBeHidden();
    await autoSave.press("Enter");
    await expect(autoFile).toBeVisible();
    await expect(autoFile).toHaveAccessibleDescription(/Selecting a file here saves new details/);
    await autoSave.press("Enter");
    await expect(autoFile).toBeHidden();
    const file = {
      name: "synthetic.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(makeTextPdf([["Current status: Student"], []])),
    };
    await reviewFile.setInputFiles(file);
    await expect(
      panel.getByText("2 pages inspected.", { exact: true }),
    ).toBeVisible();
    await expect(panel.getByText(/Page 2: no embedded text/)).toBeVisible();
    const confirm = panel.getByRole("button", {
      name: "Confirm selected PDF facts",
      exact: true,
    });
    await expect(confirm).toBeDisabled();
    await panel
      .getByRole("checkbox", { name: "Select status from page 1, line 1" })
      .check();
    await expect(confirm).toBeDisabled();
    await panel.getByLabel("Whose imported information?").selectOption("self");
    await panel.getByLabel("Keep confirmed facts").selectOption("task");
    await confirm.click();
    await expect(
      panel.getByText(
        "Confirmed for this task only. Use Continue on current page to use these facts.",
        { exact: true },
      ),
    ).toBeVisible();
    await panel.getByRole("button", { name: "Task", exact: true }).click();
    await form.bringToFront();
    await panel
      .getByRole("button", { name: "Continue on current page", exact: true })
      .click();
    await expect(
      panel.getByText("1 suggestion", { exact: true }),
    ).toBeVisible();
    // Only the confirmed source excerpt exists in worker memory; the file and
    // temporary proposal are absent from durable IndexedDB.
    const stored = await panel.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open("paperbridge");
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const contents = await Promise.all(
        ["notes", "tasks"].map(
          (name) =>
            new Promise((resolve, reject) => {
              const request = db.transaction(name).objectStore(name).getAll();
              request.onsuccess = () => resolve(request.result);
              request.onerror = () => reject(request.error);
            }),
        ),
      );
      db.close();
      return JSON.stringify(contents);
    });
    expect(stored).not.toContain("Student");
    expect(stored).not.toContain("synthetic.pdf");
    await panel.reload();
    await panel.getByRole("button", { name: "Memory", exact: true }).click();
    await expect(panel.getByText("Student", { exact: true })).toHaveCount(0);
    await panel
      .getByLabel("Document or image file", { exact: true })
      .setInputFiles(file);
    await panel
      .getByRole("checkbox", { name: "Select status from page 1, line 1" })
      .check();
    await panel
      .getByLabel("Whose imported information?")
      .selectOption("example");
    await panel.getByLabel("Keep confirmed facts").selectOption("permanent");
    await confirm.click();
    await expect(
      panel.getByText(
        "Selected facts and source excerpts saved locally. Rescan before filling.",
        { exact: true },
      ),
    ).toBeVisible();
    await panel.reload();
    await panel.getByRole("button", { name: "Memory", exact: true }).click();
    await expect(panel.getByText(/SHA-256 .*page 1, line 1/)).toBeVisible();
    await panel.getByRole("button", { name: "Task", exact: true }).click();
    await form.bringToFront();
    await panel
      .getByRole("button", { name: "Scan current page", exact: true })
      .click();
    await expect(
      panel.getByText("0 suggestions", { exact: true }),
    ).toBeVisible();
    expect(external).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true });
  }
});
