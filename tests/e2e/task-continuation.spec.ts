import { test, expect, chromium, type Page } from "@playwright/test";
import { cp, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Task } from "../../packages/contracts/src";

async function currentTask(panel: Page): Promise<Task> {
  return panel.evaluate(async () => {
    const { chrome } = globalThis as unknown as {
      chrome: {
        runtime: {
          sendMessage: (message: unknown) => Promise<{ value: { task: Task } }>;
        };
      };
    };
    return (
      await chrome.runtime.sendMessage({
        channel: "paperbridge-ui",
        action: "state",
      })
    ).value.task;
  });
}

test("manual same-origin continuation retains task identity, rechecks fields and renews consent", async () => {
  const folder = await mkdtemp(
    path.join(tmpdir(), "paperbridge-continuation-"),
  );
  const extension = path.join(folder, "extension");
  await cp("apps/extension/.output/chrome-mv3", extension, { recursive: true });
  const manifest = JSON.parse(
    await readFile(path.join(extension, "manifest.json"), "utf8"),
  );
  expect(manifest.host_permissions).toBeUndefined();
  // Test-only access: real browser toolbar activeTab granting is a separate gate.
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
    const errors: string[] = [];
    const external: string[] = [];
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
    form.on("pageerror", (error) => errors.push(error.message));
    await form.goto("http://127.0.0.1:5173/step-one.html");
    const panel = await context.newPage();
    panel.on("pageerror", (error) => errors.push(error.message));
    await panel.goto(
      `chrome-extension://${new URL(worker.url()).host}/sidepanel.html`,
    );
    await panel.getByRole("button", { name: "Memory", exact: true }).click();
    await panel
      .getByText("Synthetic demonstration data", { exact: true })
      .click();
    await panel
      .getByRole("button", { name: "Load synthetic demo facts", exact: true })
      .click();
    await panel.getByRole("button", { name: "Task", exact: true }).click();
    await form.bringToFront();
    await panel
      .getByRole("button", { name: "Scan current page", exact: true })
      .click();
    await expect(
      panel.getByText("2 suggestions", { exact: true }),
    ).toBeVisible();
    const initial = await currentTask(panel);
    expect(initial.progress?.pageNumber).toBe(1);
    const fill = panel.getByRole("button", {
      name: "Fill approved fields",
      exact: true,
    });
    const consent = panel.getByRole("checkbox", {
      name: /I authorize these values/,
    });
    const next = panel.getByRole("button", {
      name: "Continue on current page",
      exact: true,
    });
    await expect(fill).toBeDisabled();
    await consent.check();
    await fill.click();
    await expect(panel.getByRole("status")).toContainText(
      "2 fields filled and read back",
    );
    await expect(form.getByLabel("Full name", { exact: true })).toHaveValue(
      "Alex Example",
    );
    await expect(
      panel.getByText("Filled in this pass and read back: 2", { exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByText("Page fill finished", { exact: true }),
    ).toBeVisible();
    const finished = await currentTask(panel);

    await form
      .getByRole("link", { name: "Next step (manual navigation)" })
      .click();
    await expect(
      form.getByRole("heading", { name: "Synthetic two-page form: step 2" }),
    ).toBeVisible();
    await form.bringToFront();
    await next.click();
    await expect(
      panel.getByRole("heading", { name: "Page 2: last inspection" }),
    ).toBeVisible();
    await expect(consent).not.toBeChecked();
    await expect(fill).toBeDisabled();
    const continued = await currentTask(panel);
    expect(continued.id).toBe(initial.id);
    expect(continued.epoch).toBeGreaterThan(finished.epoch);
    expect(continued.authorized).toBe(false);
    expect(continued.progress?.history).toHaveLength(1);
    expect(continued.progress?.history[0].filledCount).toBe(2);
    expect(continued.progress?.current.pendingCount).toBe(2);

    await form.getByLabel("Show conditional status field").check();
    await form.bringToFront();
    await next.click();
    await expect(
      panel.getByText("Missing information: 1", { exact: true }),
    ).toBeVisible();
    const rescanned = await currentTask(panel);
    expect(rescanned.id).toBe(initial.id);
    expect(rescanned.progress?.pageNumber).toBe(2);
    expect(rescanned.progress?.history).toHaveLength(1);
    expect(rescanned.progress?.current.fieldCount).toBe(3);
    expect(rescanned.progress?.current.pendingCount).toBe(2);
    expect(rescanned.progress?.current.readiness).toEqual({ filled: 0, missing: 2, lookup: 1 });
    const popup = panel.waitForEvent("popup");
    await panel.getByRole("link", { name: "Look up current student status" }).click();
    const publicLookup = await popup;
    await expect(publicLookup.getByRole("blockquote", { name: "Exact public prompt" })).toContainText("current student enrollment status");
    await expect(publicLookup.getByRole("button", { name: "Send public question" })).toBeDisabled();
    await publicLookup.close();
    await form.bringToFront();
    await panel.getByRole("button", { name: "Compare local facts" }).click();
    await expect(panel.getByRole("region", { name: "Local comparison results" })).toBeVisible();
    await expect(
      panel.getByText(
        "Not inspected: later pages and any newly revealed fields",
        { exact: true },
      ),
    ).toBeVisible();

    await consent.check();
    await fill.click();
    await expect(panel.getByRole("status")).toContainText(
      "2 fields filled and read back",
    );
    await expect(form.getByLabel("University", { exact: true })).toHaveValue(
      "Example University",
    );
    await expect(form.getByRole("combobox", { name: /^Major/ })).toHaveValue(
      "cs",
    );
    await expect(
      form.getByLabel("Current status", { exact: true }),
    ).toHaveValue("");
    await form.bringToFront();
    await next.click();
    await expect(
      panel.getByText("Filled in this pass and read back: 0", { exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByText("Preserved existing or user-edited fields: 2", {
        exact: true,
      }),
    ).toBeVisible();
    const afterFillRescan = await currentTask(panel);
    expect(afterFillRescan.progress?.history).toHaveLength(1);
    expect(afterFillRescan.progress?.current.pendingCount).toBe(0);
    // A fresh inspection does not discard conditional undo for this page.
    await form
      .getByLabel("University", { exact: true })
      .fill("User corrected school");
    await panel
      .getByRole("button", { name: "Undo last fill", exact: true })
      .click();
    await expect(panel.getByRole("status")).toContainText(
      "Restored 1; skipped 1",
    );
    await expect(form.getByLabel("University", { exact: true })).toHaveValue(
      "User corrected school",
    );
    await expect(form.getByRole("combobox", { name: /^Major/ })).toHaveValue(
      "",
    );

    // Same origin is insufficient: a different tab must not inherit the task.
    const otherTab = await context.newPage();
    await otherTab.goto("http://127.0.0.1:5173/step-one.html");
    await otherTab.bringToFront();
    await next.click();
    await expect(panel.getByRole("status")).toContainText("unavailable");
    await expect(fill).toBeDisabled();
    const rejected = await currentTask(panel);
    expect(rejected.authorized).toBe(false);
    expect(rejected.status).toBe("paused");
    await form.bringToFront();
    await next.click();
    await expect(panel.getByRole("status")).toContainText(
      "Continued this task on page 2",
    );
    const retry = await currentTask(panel);
    expect(retry.id).toBe(initial.id);
    expect(retry.epoch).toBeGreaterThan(rejected.epoch);
    expect(retry.progress?.history).toHaveLength(1);
    expect(retry.progress?.current.preservedCount).toBe(1);
    expect(retry.progress?.current.pendingCount).toBe(1);
    expect(retry.progress?.current.missingCount).toBe(1);
    expect(retry.progress?.current.readiness).toEqual({ filled: 1, missing: 1, lookup: 1 });
    await expect(consent).not.toBeChecked();
    await form.getByRole("link", { name: "Return to step 1" }).click();
    await form.getByLabel("Full name", { exact: true }).fill("User corrected name");
    await form.bringToFront();
    await next.click();
    await expect(panel.getByRole("heading", { name: "Page 1: last inspection" })).toBeVisible();
    const returned = await currentTask(panel);
    expect(returned.progress?.history.map(({ pageNumber }) => pageNumber)).toEqual([2]);
    expect(returned.progress?.current.readiness?.filled).toBeGreaterThan(0);
    await expect(consent).not.toBeChecked();
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true });
  }
});
