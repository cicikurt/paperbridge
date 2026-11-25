import { test, expect, chromium } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("public catalog previews exact localized text and refuses unsupported queries without outbound requests", async () => {
  const profile = await mkdtemp(path.join(tmpdir(), "paperbridge-public-"));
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
    const outbound: string[] = [];
    const errors: string[] = [];
    context.on("request", (request) => {
      if (/^https?:/.test(request.url()))
        outbound.push(new URL(request.url()).origin);
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(
      `chrome-extension://${new URL(worker.url()).host}/public-lookup.html`,
    );
    const catalog = page.getByRole("combobox", {
      name: "Public question catalog",
    });
    const language = page.getByRole("combobox", { name: "Question language" });
    const prompt = page.getByRole("blockquote", {
      name: "Exact public prompt",
    });
    const send = page.getByRole("button", { name: "Send public question" });
    await expect(catalog).toHaveValue("");
    await expect(prompt).toHaveCount(0);
    await expect(send).toBeDisabled();
    await catalog.selectOption("demo-admissions:status-definition");
    await expect(prompt).toHaveText(
      "Explain how universities generally define current student enrollment status on public forms. Cite publicly available sources. Do not make an eligibility decision.",
    );
    await expect(
      page.getByText(/The provider can see the question shown here/),
    ).toBeVisible();
    await language.selectOption("zh");
    await expect(prompt).toHaveText(
      "请说明高校在公开表单中通常如何定义当前在读学生身份。请引用公开来源，不判断任何人的申请资格。",
    );
    await expect(send).toBeDisabled();
    await expect(page.getByRole("status")).toContainText(
      "unavailable in this build",
    );
    await catalog.selectOption("irs-w9:federal-tax-classification");
    await expect(prompt).toContainText("W-9 表第 3a 行");
    await language.selectOption("en");
    await expect(prompt).toContainText("line 3a of IRS Form W-9");
    await expect(page.getByRole("link", { name: "IRS Form W-9 instructions" })).toHaveAttribute(
      "href", "https://www.irs.gov/forms-pubs/about-form-w-9",
    );
    await expect(send).toBeDisabled();
    await catalog.selectOption("unsupported");
    await expect(
      page.getByText("Unsupported question. Nothing will be sent."),
    ).toBeVisible();
    await expect(prompt).toHaveCount(0);
    await expect(send).toBeDisabled();
    // A DOM-injected selection is not a catalog entry and cannot become a query.
    await catalog.evaluate((element) => {
      const select = element as HTMLSelectElement;
      select.add(new Option("Unreviewed private question", "unreviewed"));
    });
    await catalog.selectOption("unreviewed");
    await expect(prompt).toHaveCount(0);
    await expect(send).toBeDisabled();
    await catalog.selectOption("demo-admissions:status-definition");
    await language.selectOption("en");
    await expect(prompt).toContainText("Do not make an eligibility decision.");
    await page.getByText("Service details", { exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Check App Check" }),
    ).toBeDisabled();
    expect(outbound).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});
