import { openSavedInfo, openWorkspace } from "../sidepanel-navigation";
import { test, expect, chromium } from "@playwright/test";
import { cp, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import type { Memory } from "../../packages/contracts/src";

test("packaged image OCR is local, cancellable, opt-in and stores only confirmed region provenance", async () => {
  test.setTimeout(120000);
  const profile = await mkdtemp(path.join(tmpdir(), "paperbridge-image-"));
  const extension = path.join(profile, "extension");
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
    path.join(profile, "browser"),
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
    const requests: string[] = [];
    const errors: string[] = [];
    context.on("request", (request) => {
      if (
        /^https?:/.test(request.url()) &&
        !request.url().startsWith("http://127.0.0.1:5173/")
      )
        requests.push(request.url());
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const panel = await context.newPage();
    const form = await context.newPage();
    await form.goto("http://127.0.0.1:5173/");
    panel.on("pageerror", (error) => errors.push(error.message));
    await panel.goto(
      `chrome-extension://${new URL(worker.url()).host}/sidepanel.html`,
    );
    const images = await panel.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 260;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, 1200, 260);
      ctx.fillStyle = "black";
      ctx.font = "40px Arial";
      ctx.fillText("Name: Alex Example", 40, 75);
      ctx.fillText("School: Example University", 40, 145);
      ctx.fillText("Unselected private text", 40, 215);
      const cancellation = document.createElement("canvas");
      cancellation.width = 2000;
      cancellation.height = 1900;
      const draw = cancellation.getContext("2d")!;
      draw.fillStyle = "white";
      draw.fillRect(0, 0, 2000, 1900);
      draw.fillStyle = "black";
      draw.font = "36px Arial";
      for (let y = 50; y < 1900; y += 45)
        draw.fillText("Name: Synthetic cancellation workload", 40, y);
      return {
        png: canvas.toDataURL("image/png").split(",")[1],
        jpeg: canvas.toDataURL("image/jpeg", 0.95).split(",")[1],
        cancellation: cancellation.toDataURL("image/png").split(",")[1],
      };
    });
    const png = {
      name: "synthetic.png",
      mimeType: "image/png",
      buffer: Buffer.from(images.png, "base64"),
    };
    const jpeg = {
      name: "synthetic.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(images.jpeg, "base64"),
    };
    await form.bringToFront();
    await panel
      .getByRole("button", { name: "Check this page", exact: true })
      .click();
    await expect(
      panel.getByText(/There are no new values ready to fill/),
    ).toBeVisible();
    await openSavedInfo(panel, "Add information", "Add from a file");
    const upload = panel.getByLabel("Document or image file", { exact: true });
    const confirm = panel.getByRole("button", {
      name: "Save selected details",
      exact: true,
    });
    await upload.setInputFiles(png);
    await expect(
      panel.getByRole("img", {
        name: "Selected image for checking OCR candidates",
      }),
    ).toBeVisible({ timeout: 60000 });
    await expect(
      panel.getByLabel("Candidate value (name)", { exact: true }),
    ).toHaveValue("Alex Example");
    await expect(
      panel.getByLabel("Candidate value (school)", { exact: true }),
    ).toHaveValue("Example University");
    const name = panel.getByRole("checkbox", {
      name: /Select name from image OCR/,
    });
    await expect(name).not.toBeChecked();
    await expect(confirm).toBeDisabled();
    await panel
      .getByRole("button", { name: "Show name source region", exact: true })
      .click();
    await expect(
      panel.locator('svg[aria-label="Selected source region"] rect'),
    ).toHaveCount(1);
    await expect(
      panel.getByText(
        /OCR confidence measures recognition, not factual accuracy/,
      ),
    ).toBeVisible();
    const before = await panel.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open("paperbridge");
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const notes = await new Promise<unknown[]>((resolve) => {
        const read = db.transaction("notes").objectStore("notes").getAll();
        read.onsuccess = () => resolve(read.result);
      });
      db.close();
      return notes;
    });
    expect(before).toEqual([]);
    await name.check();
    await panel.getByLabel("Whose information?").selectOption("self");
    await panel.getByLabel("Where to save").selectOption("task");
    await confirm.click();
    await expect(panel.getByText(/Added to this task/)).toBeVisible();
    const durable = await panel.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open("paperbridge");
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const data = await Promise.all(
        ["notes", "tasks"].map(
          (store) =>
            new Promise((resolve) => {
              const read = db.transaction(store).objectStore(store).getAll();
              read.onsuccess = () => resolve(read.result);
            }),
        ),
      );
      db.close();
      return JSON.stringify(data);
    });
    expect(durable).not.toContain("Alex Example");
    expect(durable).not.toContain("synthetic.png");
    expect(durable).not.toContain("image OCR region");
    await panel.reload();
    await openWorkspace(panel, "Saved info");
    await expect(panel.getByText("Alex Example", { exact: true })).toHaveCount(
      0,
    );
    await openSavedInfo(panel, "Add information", "Add from a file");
    // Actual JPEG OCR is also checked, with a fresh worker and no cloud fallback.
    await upload.setInputFiles(jpeg);
    await expect(
      panel.getByLabel("Candidate value (name)", { exact: true }),
    ).toHaveValue("Alex Example", { timeout: 60000 });
    await expect(panel.getByText(/synthetic.jpg/)).toBeVisible();
    await panel
      .getByRole("button", { name: "Discard image preview", exact: true })
      .click();
    // A bounded 3.8 MP fixture keeps real OCR work observable for cancellation.
    await upload.setInputFiles({
      name: "cancel.png",
      mimeType: "image/png",
      buffer: Buffer.from(images.cancellation, "base64"),
    });

    await panel
      .getByRole("button", { name: "Cancel import", exact: true })
      .click({ timeout: 5000 });
    await expect(panel.getByText(/Import cancelled/)).toBeVisible();
    await expect(
      panel.getByLabel("Candidate value (name)", { exact: true }),
    ).toHaveCount(0);
    await upload.setInputFiles(png);
    await expect(
      panel.getByLabel("Candidate value (name)", { exact: true }),
    ).toHaveValue("Alex Example", { timeout: 60000 });
    await name.check();
    await expect(confirm).toBeDisabled();
    await panel.getByLabel("Whose information?").selectOption("self");
    await expect(confirm).toBeDisabled();
    await panel.getByLabel("Where to save").selectOption("permanent");
    await confirm.click();
    await expect(
      panel.getByText(
        "Selected facts and source excerpts saved locally. Rescan before filling.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      panel.getByRole("img", {
        name: "Selected image for checking OCR candidates",
      }),
    ).toHaveCount(0);
    const stored = await panel.evaluate(async () => {
      const { chrome } = globalThis as unknown as {
        chrome: {
          runtime: {
            sendMessage: (
              message: unknown,
            ) => Promise<{ value: { notes: Memory[] } }>;
          };
        };
      };
      return (
        await chrome.runtime.sendMessage({
          channel: "paperbridge-ui",
          action: "state",
        })
      ).value.notes;
    });
    expect(stored).toHaveLength(1);
    expect(stored[0].facts).toHaveLength(1);
    expect(stored[0].facts[0].value).toBe("Alex Example");
    expect(stored[0].facts[0].source.id).toMatch(/^image:[a-f0-9]{64}$/);
    expect(stored[0].facts[0].source.label).toContain("image OCR region");
    expect(stored[0].facts[0].source.label).toContain("not factual accuracy");
    expect(JSON.stringify(stored)).not.toContain("Example University");
    expect(JSON.stringify(stored)).not.toContain("Unselected private text");
    expect(JSON.stringify(stored)).not.toContain("data:image");
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});
