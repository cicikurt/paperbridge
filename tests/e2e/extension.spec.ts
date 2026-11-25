import {
  test,
  expect,
  chromium,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { cp, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Memory } from "@paperbridge/contracts";
let context: BrowserContext, panel: Page, form: Page, folder: string;
const errors: string[] = [];
const remoteRequests: string[] = [];
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "paperbridge-e2e-"));
  const extension = path.join(folder, "extension");
  await cp("apps/extension/.output/chrome-mv3", extension, { recursive: true });
  // Automation cannot click Chrome's action to grant activeTab. Grant ONLY localhost
  // in this disposable test copy. Production manifest must remain activeTab-only.
  const manifest = JSON.parse(
    await readFile(path.join(extension, "manifest.json"), "utf8"),
  );
  expect(manifest.host_permissions).toBeUndefined();
  manifest.host_permissions = ["http://127.0.0.1/*"];
  await writeFile(
    path.join(extension, "manifest.json"),
    JSON.stringify(manifest),
  );
  context = await chromium.launchPersistentContext(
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
  context.on("request", (r) => {
    if (
      /^https?:/.test(r.url()) &&
      !r.url().startsWith("http://127.0.0.1:5173/")
    )
      remoteRequests.push(new URL(r.url()).origin);
  });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).host;
  form = await context.newPage();
  await form.goto("http://127.0.0.1:5173");
  panel = await context.newPage();
  panel.on("pageerror", (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${id}/sidepanel.html`);
  await expect(
    panel.getByRole("heading", { name: "PaperBridge", exact: true }),
  ).toBeVisible();
});
test.afterAll(async () => {
  await context?.close();
  if (folder) await rm(folder, { recursive: true, force: true });
});
test("first use offers an accessible path to add facts without AI setup", async () => {
  await panel.setViewportSize({ width: 390, height: 844 });
  await panel.screenshot({ path: "tmp/first-use-entry.png", fullPage: false });
  await expect(
    panel.getByText("No facts saved yet.", { exact: false }),
  ).toBeVisible();
  await panel
    .getByRole("button", { name: "Add information", exact: true })
    .focus();
  await panel.keyboard.press("Enter");
  await expect(
    panel.getByRole("heading", { name: "Your local memory" }),
  ).toBeVisible();
  await expect(panel.getByLabel("Value", { exact: true })).toBeFocused();
  await panel.getByLabel("Value", { exact: true }).fill("First-time User");
  await panel.screenshot({ path: "tmp/first-use-entry-form.png", fullPage: false });
  await panel.keyboard.press("Enter");
  await expect(panel.getByText("First-time User", { exact: true })).toBeVisible();
  await expect(panel.getByText(/Entered and confirmed by you/)).toBeVisible();
  await panel.getByRole("article").filter({ hasText: "First-time User" }).screenshot({ path: "tmp/first-use-memory.png" });
  await panel.getByRole("button", { name: "Forget this note" }).click();
  await panel.getByRole("button", { name: "Keep note" }).click();
  await expect(panel.getByText("First-time User", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Forget this note" }).click();
  await panel.getByRole("button", { name: "Delete note" }).click();
  await expect(panel.getByText("First-time User", { exact: true })).toHaveCount(0);
  await panel
    .getByRole("button", { name: "Back to task", exact: true })
    .click();
  await expect(
    panel.getByRole("heading", { name: "Work on this page" }),
  ).toBeFocused();
  await expect(
    panel.getByRole("button", { name: "Scan current page", exact: true }),
  ).toBeEnabled();
  await panel.getByText("Page access and finishing your form", { exact: true }).click();
  await expect(
    panel.getByText("You can still add information, review matches and fill.", {
      exact: false,
    }),
  ).toBeVisible();
  expect(
    await panel.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await panel.screenshot({ path: "tmp/m1-first-use.png", fullPage: true });
  expect(errors).toEqual([]);
});

test("real packaged extension: memory → scan → disclosure → fill → conditional undo", async () => {
  await panel.getByRole("button", { name: "Memory", exact: true }).click();
  await panel
    .getByText("Synthetic demonstration data", { exact: true })
    .click();
  await panel
    .getByRole("button", { name: "Load synthetic demo facts" })
    .click();
  await expect(panel.getByRole("status")).toContainText(
    "Synthetic demo facts saved",
  );
  await panel.getByRole("button", { name: "Task", exact: true }).click();
  await form.bringToFront();
  await panel
    .getByRole("button", { name: "Scan current page", exact: true })
    .click();
  await expect(panel.getByText("5 suggestions", { exact: true })).toBeVisible();
  await expect(
    panel.getByRole("button", {
      name: "Continue on current page",
      exact: true,
    }),
  ).not.toHaveClass("primary");
  await expect(panel.getByRole("heading", { name: "Review suggested details" })).toBeFocused();
  await expect(
    panel.getByRole("button", { name: "Scan current page", exact: true }),
  ).not.toHaveClass("primary");
  await expect(
    panel.getByText("Current status: missing or conflicting information"),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Fill approved fields" }),
  ).toBeDisabled();
  await panel.getByRole("checkbox", { name: /I authorize these values/ }).check();
  await panel.getByRole("button", { name: "Fill approved fields" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "5 fields filled and read back",
  );
  await expect(form.locator("[name=name]")).toHaveValue("Alex Example");
  await expect(form.locator("[name=major]")).toHaveValue("cs");
  await expect(form.locator("[name=enrollment]")).toHaveValue("2025-09-01");
  await expect(form.locator("[name=status]:checked")).toHaveCount(0);
  await form.locator("[name=name]").fill("User correction");
  await panel.getByRole("button", { name: "Undo last fill" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Restored 4; skipped 1",
  );
  await expect(form.locator("[name=name]")).toHaveValue("User correction");
  await expect(form.locator("[name=email]")).toHaveValue("");
  await panel.screenshot({ path: "tmp/m1-verified.png", fullPage: true });
  expect(errors).toEqual([]);
});
test("review can skip one field and undo only a later fill batch", async () => {
  await form.reload();
  await form.bringToFront();
  await panel.getByRole("button", { name: "Scan current page", exact: true }).click();
  const major = panel.getByRole("checkbox", { name: "Include Major", exact: true });
  const disclosure = panel.getByRole("checkbox", { name: /I authorize these values/ });
  const fill = panel.getByRole("button", { name: "Fill approved fields" });
  await disclosure.check();
  await major.uncheck();
  await expect(disclosure).not.toBeChecked();
  await expect(fill).toBeDisabled();
  await expect(panel.getByText(/4 of 5 fields selected/)).toBeVisible();
  await expect(panel.getByText("Computer Science", { exact: true })).toBeVisible();
  await expect(panel.getByText("cs", { exact: true })).toHaveCount(0);
  await panel.screenshot({ path: "tmp/first-use-selection.png", fullPage: false });
  await disclosure.check();
  await form.bringToFront();
  await fill.click();
  await expect(panel.getByRole("status")).toContainText("4 fields filled and read back");
  await expect(form.locator("[name=major]")).toHaveValue("");
  await expect(form.locator("[name=email]")).toHaveValue("alex@example.invalid");

  await panel.getByRole("button", { name: "Continue on current page" }).click();
  await expect(panel.getByText("1 suggestion", { exact: true })).toBeVisible();
  await disclosure.check();
  await form.bringToFront();
  await fill.click();
  await expect(panel.getByRole("status")).toContainText("1 field filled and read back");
  await expect(form.locator("[name=major]")).toHaveValue("cs");
  await panel.getByRole("button", { name: "Undo last fill" }).click();
  await expect(form.locator("[name=major]")).toHaveValue("");
  await expect(form.locator("[name=email]")).toHaveValue("alex@example.invalid");
});

test("a different active tab cannot trigger a fill on the original form", async () => {
  await form.reload();
  await form.bringToFront();
  await panel.getByRole("button", { name: "Scan current page", exact: true }).click();
  await panel.getByRole("checkbox", { name: /I authorize these values/ }).check();
  const other = await context.newPage();
  try {
    await other.goto(form.url());
    await other.bringToFront();
    await panel.getByRole("button", { name: "Fill approved fields" }).click();
    await expect(panel.getByRole("status")).toContainText("stale");
    await expect(other.locator("[name=email]")).toHaveValue("");
    await expect(form.locator("[name=email]")).toHaveValue("");
  } finally {
    await other.close();
    await form.bringToFront();
  }
});

test("independent form excludes private controls and invalidates stale page / edits", async () => {
  await form.goto("http://127.0.0.1:5173/independent.html");
  await form.bringToFront();
  await panel
    .getByRole("button", { name: "Scan current page", exact: true })
    .click();
  await expect(panel.getByRole("status")).toContainText("Inspected 5 fields");
  await expect(panel.getByText("Name: existing value preserved")).toBeVisible();
  await expect(
    panel.getByText("Custom controls are not supported."),
  ).toBeVisible();
  await form.locator("#mail").fill("user@example.invalid");
  await panel.getByRole("checkbox", { name: /I authorize these values/ }).check();
  await panel.getByRole("button", { name: "Fill approved fields" }).click();
  await expect(panel.getByRole("status")).toContainText("stale");
  await expect(form.locator("#mail")).toHaveValue("user@example.invalid");
  await panel.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(panel.getByRole("status")).toContainText("Paused");
  await expect(
    panel.getByRole("button", { name: "Fill approved fields" }),
  ).toBeDisabled();
});
test("memory survives panel reload; editing invalidates persisted plans; unavailable AI is explicit", async () => {
  await panel.reload();
  await panel.getByRole("button", { name: "Memory", exact: true }).click();
  await expect(panel.getByText("Alex Example", { exact: true })).toBeVisible();
  await panel
    .getByRole("textbox", { name: "Edit name", exact: true })
    .fill("Changed memory");
  await panel.getByRole("heading", { name: "Your local memory" }).click();
  await expect(panel.getByText("Alex Example", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Save changes to full name" }).click();
  await expect(panel.getByRole("status")).toContainText("Updated");
  await expect(panel.getByText(/Edited by you/)).toBeVisible();
  await panel.getByRole("button", { name: "Task", exact: true }).click();
  await expect(panel.getByText("0 suggestions", { exact: true })).toBeVisible();
  await expect(
    panel.getByRole("button", {
      name: "Resolve ambiguous fields with local AI",
    }),
  ).toBeDisabled();
  expect(errors).toEqual([]);
});
test("task-only facts never enter durable notes or task proposals and disappear on restart", async () => {
  await form.goto("http://127.0.0.1:5173");
  await form.bringToFront();
  await panel
    .getByRole("button", { name: "Scan current page", exact: true })
    .click();
  await expect(panel.getByText("5 suggestions", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Memory", exact: true }).click();
  await panel.getByLabel("Field", { exact: true }).selectOption("status");
  await panel.getByLabel("Value", { exact: true }).fill("Student");
  await panel.getByRole("checkbox", { name: /Only this task/ }).check();
  await panel.getByRole("button", { name: "Confirm for this task" }).click();
  await expect(panel.getByRole("status")).toContainText("Kept only");
  await panel.getByRole("button", { name: "Task", exact: true }).click();
  await form.bringToFront();
  await panel
    .getByRole("button", { name: "Continue on current page", exact: true })
    .click();
  await expect(panel.getByText("6 suggestions", { exact: true })).toBeVisible();
  const durable = await panel.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("paperbridge");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const result = await Promise.all(
      ["notes", "tasks"].map(
        (name) =>
          new Promise((resolve) => {
            const r = db.transaction(name).objectStore(name).getAll();
            r.onsuccess = () => resolve(r.result);
          }),
      ),
    );
    db.close();
    return JSON.stringify(result);
  });
  expect(durable).not.toContain("Student");
  expect(durable).not.toContain("temporary-");
  await panel.reload();
  await panel.getByRole("button", { name: "Memory", exact: true }).click();
  await expect(panel.getByText("Student", { exact: true })).toHaveCount(0);
});

test("React controlled values are read back; rejected input is not reported as success", async () => {
  await panel.getByRole("button", { name: "Task", exact: true }).click();
  await form.goto("http://127.0.0.1:5173/controlled.html");
  await form.bringToFront();
  await panel
    .getByRole("button", { name: "Scan current page", exact: true })
    .click();
  await expect(panel.getByText("2 suggestions", { exact: true })).toBeVisible();
  await panel.getByRole("checkbox", { name: /I authorize these values/ }).check();
  await panel.getByRole("button", { name: "Fill approved fields" }).click();
  await expect(panel.getByRole("status")).toContainText("unavailable or stale");
  await expect(form.locator("[name=name]")).toHaveValue("Changed memory");
  await expect(form.locator("[name=email]")).toHaveValue("");
  await expect(form.getByLabel("React state")).toContainText("Changed memory");
  await panel.getByRole("button", { name: "Undo last fill" }).click();
  await expect(form.locator("[name=name]")).toHaveValue("");
  await panel.setViewportSize({ width: 390, height: 844 });
  await panel.screenshot({ path: "tmp/m1-narrow.png", fullPage: true });
  expect(
    await panel.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(remoteRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test("editing one memory does not affect another note with the same fact ID", async () => {
  const notes: Memory[] = ["First record", "Second record"].map((value, index) => ({
    schemaVersion: 1,
    id: `duplicate-id-note-${index}`,
    revision: 0,
    markdown: "",
    deleted: false,
    updatedAt: "2026-11-25T00:00:00Z",
    facts: [{
      id: "x".repeat(128), key: "name", value, subject: "self", confirmed: true,
      conflict: false, sensitive: false, context: "general", validUntil: "",
      source: { id: `sample-document-${index}`, label: "Example document", revision: 1, available: true },
    }],
  }));
  for (const note of notes) {
    const result = await panel.evaluate((value) => {
      const runtime = (globalThis as typeof globalThis & {
        chrome: { runtime: { sendMessage(message: unknown): Promise<{ value?: Memory; error?: string }> } };
      }).chrome.runtime;
      return runtime.sendMessage({
        channel: "paperbridge-ui", action: "save", payload: { note: value, expected: 0 },
      });
    }, note);
    expect(result.error).toBeUndefined();
  }
  await panel.reload();
  await panel.getByRole("button", { name: "Memory", exact: true }).click();
  const first = panel.getByRole("article").filter({ hasText: "First record" });
  const second = panel.getByRole("article").filter({ hasText: "Second record" });
  await first.getByLabel("Edit name").fill("Changed first record");
  await expect(second.getByLabel("Edit name")).toHaveValue("Second record");
  await expect(second.getByRole("button", { name: /Save changes/ })).toHaveCount(0);
  await first.getByRole("button", { name: "Save changes to full name" }).click();
  await expect(panel.getByText("Changed first record", { exact: true })).toBeVisible();
  await expect(panel.getByText("Second record", { exact: true })).toBeVisible();
  await expect(errors).toEqual([]);
});
