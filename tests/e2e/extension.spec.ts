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
    panel.getByText("No facts saved yet.", { exact: false }),
  ).toBeVisible();
  await panel
    .getByRole("button", { name: "Add information", exact: true })
    .focus();
  await panel.keyboard.press("Enter");
  const memoryHeading = panel.getByRole("heading", {
    name: "Your local memory",
  });
  await expect(memoryHeading).toBeFocused();
  await expect(memoryHeading).toHaveCSS("outline-style", "solid");
  await panel.keyboard.press("Tab");
  await expect(
    panel.getByText("Review dates and sources", { exact: true }),
  ).toBeFocused();
  await panel
    .getByRole("button", { name: "Add a fact", exact: true })
    .press("Enter");
  await expect(panel.getByLabel("Value", { exact: true })).toBeFocused();
  await panel
    .getByRole("button", { name: "Back to task", exact: true })
    .press("Enter");
  const taskHeading = panel.getByRole("heading", {
    name: "Work on this page",
  });
  await expect(taskHeading).toBeFocused();
  await panel.keyboard.press("Tab");
  await expect(
    panel.getByRole("button", { name: "Add information", exact: true }),
  ).toBeFocused();
  const memoryNav = panel.getByRole("button", { name: "Memory", exact: true });
  await memoryNav.press("Enter");
  await expect(memoryNav).toBeFocused();
  await panel.getByRole("button", { name: "Task", exact: true }).press("Enter");
  await expect(
    panel.getByRole("button", { name: "Scan current page", exact: true }),
  ).toBeEnabled();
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
  ).toHaveClass("primary");
  await expect(
    panel.getByRole("button", { name: "Scan current page", exact: true }),
  ).not.toHaveClass("primary");
  await expect(
    panel.getByText("Current status: missing or conflicting information"),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Fill approved fields" }),
  ).toBeDisabled();
  await panel.getByRole("checkbox").check();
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
  await panel.getByRole("checkbox").check();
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
  await expect(panel.getByRole("status")).toContainText("Updated");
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

test("ending a task immediately removes its temporary facts from Memory", async () => {
  await form.goto("http://127.0.0.1:5173");
  for (const endTask of ["Scan current page", "Cancel"]) {
    await panel.getByRole("button", { name: "Task", exact: true }).click();
    await form.bringToFront();
    await panel.getByRole("button", { name: "Scan current page", exact: true }).click();
    await expect(panel.getByRole("status")).toContainText("Inspected");
    await panel.getByRole("button", { name: "Memory", exact: true }).click();
    await panel.getByLabel("Field", { exact: true }).selectOption("status");
    await panel.getByLabel("Value", { exact: true }).fill("Student");
    await panel.getByRole("checkbox", { name: /Only this task/ }).check();
    await panel.getByRole("button", { name: "Confirm for this task" }).click();
    await expect(panel.getByText("Student", { exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Task", exact: true }).click();
    await form.bringToFront();
    await panel.getByRole("button", { name: endTask, exact: true }).click();
    await expect(panel.getByRole("status")).toContainText(endTask === "Cancel" ? "Cancelled" : "Inspected");
    await panel.getByRole("button", { name: "Memory", exact: true }).click();
    await expect(panel.getByText("Student", { exact: true })).toHaveCount(0);
  }
});

test("React controlled values are read back; rejected input is not reported as success", async () => {
  await panel.getByRole("button", { name: "Task", exact: true }).click();
  await form.goto("http://127.0.0.1:5173/controlled.html");
  await form.bringToFront();
  await panel
    .getByRole("button", { name: "Scan current page", exact: true })
    .click();
  await expect(panel.getByText("2 suggestions", { exact: true })).toBeVisible();
  await panel.getByRole("checkbox").check();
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
