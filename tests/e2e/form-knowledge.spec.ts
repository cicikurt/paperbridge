import { openSavedInfo } from "../sidepanel-navigation";
import { test, expect, chromium, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

async function state(page: Page) {
  return page.evaluate(async () => {
    const { chrome } = globalThis as unknown as {
      chrome: {
        runtime: {
          sendMessage: (message: unknown) => Promise<{ value: unknown }>;
        };
      };
    };
    return (
      await chrome.runtime.sendMessage({
        channel: "paperbridge-ui",
        action: "state",
      })
    ).value;
  });
}

test("packaged synthetic rules compare locally and invalidate results when memory or rule selection changes", async () => {
  const profile = await mkdtemp(path.join(tmpdir(), "paperbridge-rules-"));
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
    const requests: string[] = [];
    const errors: string[] = [];
    context.on("request", (request) => {
      if (/^https?:/.test(request.url())) requests.push(request.url());
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    // Synthetic test clock stays within the explicitly fictional fixture's validity.
    await page.clock.install({ time: new Date("2026-11-16T23:59:58Z") });
    await page.clock.pauseAt(new Date("2026-11-16T23:59:59Z"));
    await page.goto(
      `chrome-extension://${new URL(worker.url()).host}/sidepanel.html`,
    );
    const openComparison = () => openSavedInfo(page, "Manage saved info", "Compare synthetic rules locally");
    await openComparison();
    const comparison = page.getByRole("region", {
      name: "Synthetic rule comparison",
    });
    const results = page.getByRole("region", {
      name: "Local comparison results",
    });
    await expect(
      comparison.getByText(/Check official requirements/),
    ).toBeVisible();
    const choose = comparison.getByRole("combobox", { name: "Rule set" });
    const compare = comparison.getByRole("button", {
      name: "Compare local facts",
    });
    await expect(compare).toBeDisabled();
    await choose.selectOption("synthetic-admissions");
    await comparison.getByText("Rule details", { exact: true }).click();
    await expect(comparison.getByText(/Version 1/)).toBeVisible();
    const emptyState = await state(page);
    await compare.click();
    await expect(results.getByText("Unknown", { exact: true })).toHaveCount(2);
    expect(await state(page)).toEqual(emptyState);
    await openSavedInfo(page, "Manage saved info", "Practice data");
    await page.getByRole("button", { name: "Load synthetic demo facts", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Synthetic demo facts saved");
    await openComparison();
    await expect(results).toHaveCount(0);
    await choose.selectOption("synthetic-admissions");
    const loadedState = await state(page);
    await compare.click();
    await expect(results.getByText("Matched", { exact: true })).toHaveCount(2);
    for (const details of await results.getByText("Evidence", { exact: true }).all()) await details.click();
    await expect(results.getByText(/Source revision 1/).first()).toBeVisible();
    await expect(results.getByText(/Source revision 1/)).toHaveCount(2);
    expect(await state(page)).toEqual(loadedState);
    // Time rollover hides the old result without changing or submitting a fact.
    await page.clock.fastForward(2000);
    await expect(results).toHaveCount(0);
    await expect(
      comparison.getByText(/Previous results are hidden/),
    ).toBeVisible();
    await compare.click();
    await expect(results.getByText("Matched", { exact: true })).toHaveCount(2);
    await choose.selectOption("");
    await expect(results).toHaveCount(0);
    await choose.selectOption("synthetic-admissions");
    await expect(results).toHaveCount(0);
    await compare.click();
    await expect(results.getByText("Matched", { exact: true })).toHaveCount(2);
    await openSavedInfo(page);
    await page.getByRole("button", { name: /Alex Example/ }).click();
    await page.getByRole("textbox", { name: "Edit major", exact: true }).fill("Art");
    await page.getByRole("heading", { name: "Saved entry" }).click();
    await expect(page.getByRole("status")).toContainText("Changes saved.");
    await openComparison();
    await expect(results).toHaveCount(0);
    await choose.selectOption("synthetic-admissions");
    await compare.click();
    await expect(results.getByText("Not matched", { exact: true })).toHaveCount(
      1,
    );
    await expect(results.getByText("Matched", { exact: true })).toHaveCount(1);
    await openSavedInfo(page);
    await page.getByRole("button", { name: /Alex Example/ }).click();
    await page.getByRole("button", { name: "Delete saved entry", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Entry deleted.");
    await openComparison();
    await expect(results).toHaveCount(0);
    await choose.selectOption("synthetic-admissions");
    await compare.click();
    await expect(results.getByText("Unknown", { exact: true })).toHaveCount(2);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});
