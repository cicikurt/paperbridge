import { test, expect, chromium } from "@playwright/test";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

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
    await expect(page.getByText("Google Search · Off")).toBeVisible();
    await catalog.selectOption("demo-admissions:status-definition");
    await expect(prompt).toHaveText(
      "Explain how universities generally define current student enrollment status on public forms. Cite publicly available sources. Do not make an eligibility decision.",
    );
    await expect(
      page.getByText(/Even a public question reveals your topic and intent/),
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
    await expect(
      page.getByRole("link", { name: "IRS Form W-9 instructions" }),
    ).toHaveAttribute("href", "https://www.irs.gov/forms-pubs/about-form-w-9");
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
    await expect(
      page.getByRole("button", { name: "Check App Check" }),
    ).toHaveCount(0);
    expect(outbound).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});

test("development lookup separates App Check from sending an approved catalog question", async () => {
  const folder = await mkdtemp(
    path.join(tmpdir(), "paperbridge-public-debug-"),
  );
  const extension = path.join(folder, "extension");
  try {
    await cp("apps/extension/.output/chrome-mv3", extension, {
      recursive: true,
    });
    const resolveApp = createRequire(
      path.resolve("apps/extension/package.json"),
    );
    const { build } = await import(
      pathToFileURL(resolveApp.resolve("vite")).href
    );
    const fixture = path.join(folder, "mock-public-cloud.ts");
    await writeFile(
      fixture,
      `
export const debugBuild = true;
export const publicCloudNotice = undefined;
export const publicBackendLabel = "Mock backend";
export const publicModel = "mock-model";
export async function checkPublicApp() {}
export async function sendPublicQuery(query, search) {
  return {text: "Synthetic " + query.questionRef + " answer; Search " + search,
    retrievedAt: "2026-11-25T05:58:07.320Z"};
}
export function publicCloudError(error) { return String(error); }
`,
    );
    await build({
      configFile: false,
      root: folder,
      logLevel: "error",
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
      resolve: { alias: { "../../lib/public-cloud": fixture } },
      esbuild: { jsx: "automatic" },
      build: {
        outDir: extension,
        emptyOutDir: false,
        lib: {
          entry: path.resolve(
            "apps/extension/entrypoints/public-lookup/main.tsx",
          ),
          formats: ["es"],
          fileName: () => "lookup-test.js",
          cssFileName: "lookup-test",
        },
      },
    });
    await writeFile(
      path.join(extension, "lookup-test.html"),
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="lookup-test.css"><div id="root"></div><script type="module" src="lookup-test.js"></script>',
    );
    const context = await chromium.launchPersistentContext(
      path.join(folder, "profile"),
      {
        channel: "chromium",
        headless: true,
        viewport: { width: 320, height: 800 },
        args: [
          `--disable-extensions-except=${extension}`,
          `--load-extension=${extension}`,
        ],
      },
    );
    try {
      const worker =
        context.serviceWorkers()[0] ??
        (await context.waitForEvent("serviceworker"));
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(
        `chrome-extension://${new URL(worker.url()).host}/lookup-test.html`,
      );
      await expect(
        page.getByRole("main"),
        JSON.stringify(errors),
      ).toBeVisible();
      const send = page.getByRole("button", { name: "Send public question" });
      const check = page.getByRole("button", { name: "Check App Check" });
      const diagnostics = page.getByText("Developer diagnostics", {
        exact: true,
      });
      await expect(send).toBeDisabled();
      await expect(check).toHaveCount(0);
      await diagnostics.focus();
      await page.keyboard.press("Enter");
      await expect(check).toBeEnabled();
      await check.click();
      await expect(
        page.getByText("App Check token obtained. No public question sent."),
      ).toBeVisible();
      await expect(page.getByRole("heading", { name: "Result" })).toHaveCount(
        0,
      );
      await expect(send).toBeDisabled();
      await page.getByText("Google Search · Off", { exact: true }).click();
      const search = page.getByRole("checkbox", {
        name: "Enable Google Search Grounding",
      });
      await expect(search).not.toBeChecked();
      await page
        .getByRole("combobox", { name: "Public question catalog" })
        .selectOption("demo-admissions:status-definition");
      await expect(send).toBeEnabled();
      await send.click();
      const answer = page.getByText(
        "Synthetic status-definition answer; Search false",
      );
      await expect(answer).toBeVisible();
      await check.click();
      await expect(answer).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(320);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
