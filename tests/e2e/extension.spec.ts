import { openSavedInfo, openWorkspace, panelButton, startNewCheck } from "../sidepanel-navigation";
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
  await expect(
    panel.getByText("Open a form and see what PaperBridge can fill for you.", { exact: false }),
  ).toBeVisible();
  await panelButton(panel, "Add information").focus();
  await panel.keyboard.press("Enter");
  await expect(panel.getByRole("heading", { name: "Add information" })).toBeFocused();
  await panelButton(panel, "Enter by hand").focus();
  await panel.keyboard.press("Enter");
  await expect(panel.getByRole("heading", { name: "Enter by hand" })).toBeFocused();
  await expect(panel.getByLabel("Value", { exact: true })).toBeVisible();
  await openWorkspace(panel, "Fill");
  await expect(
    panel.getByRole("heading", { name: "Fill a web form" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Check this page", exact: true }),
  ).toBeEnabled();
  await expect(panel.getByRole("button", { name: "Check this page" })).toHaveClass("primary");
  expect(
    await panel.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await panel.screenshot({ path: "tmp/m1-first-use.png", fullPage: true });
  expect(errors).toEqual([]);
});

test("real packaged extension: memory → scan → disclosure → fill → conditional undo", async () => {
  await openSavedInfo(panel, "Manage saved info", "Practice data");
  await panel
    .getByRole("button", { name: "Load synthetic demo facts" })
    .click();
  await expect(panel.getByRole("status")).toContainText(
    "Synthetic demo facts saved",
  );
  await openWorkspace(panel, "Fill");
  await form.bringToFront();
  await panel
    .getByRole("button", { name: "Check this page", exact: true })
    .click();
  await expect(panel.getByRole("button", { name: /^View source for / })).toHaveCount(5);
  await expect(panel.getByRole("button", { name: "Fill this page" })).toHaveClass("primary");
  await expect(panel.getByRole("button", { name: /^(?:Check the next page|Recheck this page)$/ })).not.toHaveClass("primary");
  await panel.getByText(/^Needs your attention/).click();
  await expect(
    panel.getByText("Current status: missing or conflicting information"),
  ).toBeVisible();
  await panelButton(panel, "Back").click();
  await expect(
    panel.getByRole("button", { name: "Fill this page" }),
  ).toBeDisabled();
  await panel.getByRole("checkbox").check();
  await panel.getByRole("button", { name: "Fill this page" }).click();
  await expect(panel.getByText("5 filled", { exact: false })).toBeVisible();
  await expect(form.locator("[name=name]")).toHaveValue("Alex Example");
  await expect(form.locator("[name=major]")).toHaveValue("cs");
  await expect(form.locator("[name=enrollment]")).toHaveValue("2025-09-01");
  await expect(form.locator("[name=status]:checked")).toHaveCount(0);
  await form.locator("[name=name]").fill("User correction");
  await panel.getByRole("button", { name: "Undo last fill" }).click();
  await expect(panel.getByRole("status")).toContainText(
    "Restored 4 fields. Skipped 1 changed field.",
  );
  await expect(form.locator("[name=name]")).toHaveValue("User correction");
  await expect(form.locator("[name=email]")).toHaveValue("");
  await panel.screenshot({ path: "tmp/m1-verified.png", fullPage: true });
  expect(errors).toEqual([]);
});
test("independent form excludes private controls and invalidates stale page / edits", async () => {
  await form.goto("http://127.0.0.1:5173/independent.html");
  await form.bringToFront();
  await startNewCheck(panel);
  await expect(panel.getByRole("heading", { name: "Review this page", exact: true })).toBeVisible();
  await expect(panel.getByText("Custom controls are not supported.")).toBeVisible();
  await panel.getByRole("button", { name: /^Needs your attention/ }).click();
  await expect(panel.getByText("Name: existing value preserved", { exact: true })).toBeVisible();
  await panelButton(panel, "Back").click();
  await form.locator("#mail").fill("user@example.invalid");
  await panel.getByRole("checkbox").check();
  await panel.getByRole("button", { name: "Fill this page" }).click();
  await expect(panel.getByRole("status")).toContainText("stale");
  await expect(form.locator("#mail")).toHaveValue("user@example.invalid");
  await panelButton(panel, "Task actions").click();
  await panelButton(panel, "Pause").click();
  await expect(panel.getByRole("status")).toContainText("Paused");
  await expect(panel.getByRole("button", { name: "Fill this page" })).toHaveCount(0);
});
test("memory survives panel reload; editing invalidates persisted plans; unavailable AI is explicit", async () => {
  await panel.reload();
  await openWorkspace(panel, "Saved info");
  await panel.getByRole("button", { name: /Alex Example/ }).click();
  await panel
    .getByRole("textbox", { name: "Edit name", exact: true })
    .fill("Changed memory");
  await panel.getByRole("heading", { name: "Saved entry" }).click();
  await expect(panel.getByRole("status")).toContainText("Changes saved.");
  await openWorkspace(panel, "Fill");
  await expect(panel.getByText("Check the form to see what’s ready to fill.")).toBeVisible();
  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await panel.getByText("Automatic suggestions", { exact: true }).click();
  await expect(panel.getByRole("button", { name: "Prepare local model" })).toBeDisabled();
  expect(errors).toEqual([]);
});
test("task-only facts never enter durable notes or task proposals and disappear on restart", async () => {
  await openWorkspace(panel, "Fill");
  await form.goto("http://127.0.0.1:5173");
  await form.bringToFront();
  await startNewCheck(panel);
  await expect(panel.getByRole("button", { name: /^View source for / })).toHaveCount(5);
  await openSavedInfo(panel, "Add information", "Enter by hand");
  await panel.getByLabel("Field", { exact: true }).selectOption("status");
  await panel.getByLabel("Value", { exact: true }).fill("Student");
  await panel.getByRole("checkbox", { name: /Use only for this task/ }).check();
  await panel.getByRole("button", { name: "Confirm for this task" }).click();
  await expect(panel.getByRole("status")).toContainText("Added to this task");
  await openWorkspace(panel, "Fill");
  await form.bringToFront();
  await panel
    .getByRole("button", { name: /^(?:Check the next page|Recheck this page)$/, exact: true })
    .click();
  await expect(panel.getByRole("button", { name: /^View source for / })).toHaveCount(6);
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
  await openWorkspace(panel, "Saved info");
  await expect(panel.getByText("Student", { exact: true })).toHaveCount(0);
});

test("React controlled values are read back; rejected input is not reported as success", async () => {
  await openWorkspace(panel, "Fill");
  await form.goto("http://127.0.0.1:5173/controlled.html");
  await form.bringToFront();
  await startNewCheck(panel);
  await expect(panel.getByRole("button", { name: /^View source for / })).toHaveCount(2);
  await panel.getByRole("checkbox").check();
  await panel.getByRole("button", { name: "Fill this page" }).click();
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
