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
    await page.getByRole("button", { name: "Memory", exact: true }).click();
    await page
      .getByText("Compare synthetic rules locally", { exact: true })
      .click();
    const comparison = page.getByRole("region", {
      name: "Synthetic rule comparison",
    });
    const results = page.getByRole("region", {
      name: "Local comparison results",
    });
    await expect(
      comparison.getByText(/not real admissions requirements/),
    ).toBeVisible();
    const choose = comparison.getByRole("combobox", { name: "Rule set" });
    const compare = comparison.getByRole("button", {
      name: "Compare local facts",
    });
    await expect(compare).toBeDisabled();
    await choose.selectOption("synthetic-admissions");
    await expect(comparison.getByText(/Version 1/)).toBeVisible();
    const emptyState = await state(page);
    await compare.click();
    await expect(results.getByText("Unknown", { exact: true })).toHaveCount(2);
    expect(await state(page)).toEqual(emptyState);
    await page
      .getByText("Synthetic demonstration data", { exact: true })
      .click();
    await page
      .getByRole("button", { name: "Load synthetic demo facts", exact: true })
      .click();
    await expect(results).toHaveCount(0);
    await expect(
      comparison.getByText(/Previous results are hidden/),
    ).toBeVisible();
    const loadedState = await state(page);
    await compare.click();
    await expect(results.getByText("Matched", { exact: true })).toHaveCount(2);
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
    await page
      .getByRole("textbox", { name: "Edit major", exact: true })
      .fill("Art");
    await page.getByRole("button", { name: "Save changes to field of study" }).click();
    await expect(results).toHaveCount(0);
    await compare.click();
    await expect(results.getByText("Not matched", { exact: true })).toHaveCount(
      1,
    );
    await expect(results.getByText("Matched", { exact: true })).toHaveCount(1);
    await page
      .getByRole("button", { name: "Forget this note", exact: true })
      .click();
    await page.getByRole("button", { name: "Delete note", exact: true }).click();
    await expect(results).toHaveCount(0);
    await compare.click();
    await expect(results.getByText("Unknown", { exact: true })).toHaveCount(2);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});
