import { openSavedInfo, openWorkspace } from "../sidepanel-navigation";
import { test, expect, chromium } from "@playwright/test";
import { cp, mkdtemp, readFile, mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { PDFDocument } from "pdf-lib";
import { makeFillablePdf } from "../fixtures/fillable-pdf";

test("packaged PDF editor exports only explicit edits, preserves source and works offline", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "pb-pdf-form-"));
  const extension = path.join(folder, "extension");
  await cp("apps/extension/.output/chrome-mv3", extension, { recursive: true });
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
    const remote: string[] = [],
      errors: string[] = [],
      logs: string[] = [];
    context.on("console", (message) => logs.push(message.text()));
    await context.route(/^https?:/, (route) => route.abort());
    context.on("request", (request) => {
      if (/^https?:/.test(request.url())) remote.push(request.url());
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: 390, height: 850 });
    await page.goto(
      `chrome-extension://${new URL(worker.url()).host}/sidepanel.html`,
    );
    await openSavedInfo(page, "Add information", "Enter by hand");
    await page.getByLabel("Value", { exact: true }).fill("Ada Example");
    await page.getByRole("button", { name: "Save on this device" }).click();
    await expect(page.getByRole("status")).toContainText("Saved on this device.");
    await openWorkspace(page, "Fill");
    await page.getByRole("button", { name: "Fill a PDF", exact: true }).click();
    const source = Buffer.from(await makeFillablePdf());
    const snapshot = Buffer.from(source);
    await page.getByLabel("Fillable PDF file").setInputFiles({
      name: "application.pdf",
      mimeType: "application/pdf",
      buffer: source,
    });
    await expect(
      page.getByRole("heading", { name: "Review PDF fields" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create filled PDF copy" }),
    ).toBeDisabled();
    const values = {
      "Full name": "Ada Example",
      "Enrollment date": "2026-11-17",
      "Student code": "00123",
      Notes:
        "A longer note wraps across multiple lines while remaining readable.\nSecond line is preserved.",
    };
    for (const [name, value] of Object.entries(values)) {
      await page
        .getByLabel(`New value for ${name}`, { exact: true })
        .fill(value);
      await page
        .getByLabel(`Include ${name} in exported copy`, { exact: true })
        .check();
    }
    for (const [name, value] of [
      ["Program", "Engineering"],
      ["Consent", "true"],
      ["Attendance", "Campus"],
    ]) {
      await page
        .getByLabel(`New value for ${name}`, { exact: true })
        .selectOption(value);
      await page
        .getByLabel(`Include ${name} in exported copy`, { exact: true })
        .check();
    }
    await page
      .getByLabel("Use confirmed fact for Full name", { exact: true })
      .selectOption({ label: "name: Ada Example" });
    await expect(
      page.getByLabel("Include Full name in exported copy", { exact: true }),
    ).not.toBeChecked();
    await page
      .getByLabel("Include Full name in exported copy", { exact: true })
      .check();
    await page.getByRole("button", { name: "Create filled PDF copy" }).click();
    const link = page.getByRole("link", { name: "Download filled PDF copy" });
    await expect(page.getByRole("heading", { name: "PDF copy ready" })).toBeFocused();
    await expect(link).toBeVisible();
    await expect(page.getByLabel("New value for Full name")).toHaveCount(0);
    const downloadPromise = page.waitForEvent("download");
    await link.click();
    const download = await downloadPromise;
    await mkdir("tmp/pdfs", { recursive: true });
    await download.saveAs("tmp/pdfs/filled-e2e.pdf");
    await writeFile("tmp/pdfs/source-e2e.pdf", source);
    const output = await PDFDocument.load(
      await readFile("tmp/pdfs/filled-e2e.pdf"),
    );
    const form = output.getForm();
    for (const [name, value] of Object.entries(values))
      expect(form.getTextField(name).getText()).toBe(value);
    expect(form.getTextField("Reference").getText()).toBe("KEEP-ORIGINAL");
    expect(form.getDropdown("Program").getSelected()).toEqual(["Engineering"]);
    expect(form.getCheckBox("Consent").isChecked()).toBe(true);
    expect(form.getRadioGroup("Attendance").getSelected()).toBe("Campus");
    expect(source.equals(snapshot)).toBe(true);
    expect(
      (await PDFDocument.load(source))
        .getForm()
        .getTextField("Full name")
        .getText(),
    ).toBeUndefined();
    await page.screenshot({ path: "tmp/pdfs/editor-e2e.png", fullPage: true });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.getByRole("button", { name: "Edit fields" }).click();
    await expect(page.getByRole("heading", { name: "Review PDF fields" })).toBeFocused();
    await page
      .getByLabel("New value for Full name", { exact: true })
      .fill("Changed draft");
    await expect(link).toHaveCount(0);
    await expect(
      page.getByLabel("Include Full name in exported copy", { exact: true }),
    ).not.toBeChecked();
    await page
      .getByLabel("Use confirmed fact for Full name", { exact: true })
      .selectOption({ label: "name: Ada Example" });
    await page
      .getByLabel("Include Full name in exported copy", { exact: true })
      .check();
    const second = await context.newPage();
    await second.goto(page.url());
    await openWorkspace(second, "Saved info");
    await second.getByRole("button", { name: /Ada Example/ }).click();
    await second.getByLabel("Edit name").fill("Newer source");
    await second.getByLabel("Edit name").press("Tab");
    await expect(second.getByRole("status")).toContainText(
      "Changes saved.",
    );
    await page.getByRole("button", { name: "Create filled PDF copy" }).click();
    await expect(
      page.getByText(
        "A selected memory source changed or is no longer eligible. Choose and review the source again.",
      ),
    ).toBeVisible();
    await expect(link).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Create filled PDF copy" }),
    ).toBeDisabled();
    await second.close();
    await page
      .getByRole("button", { name: "Discard PDF", exact: true })
      .click();
    await expect(
      page.getByLabel("New value for Full name", { exact: true }),
    ).toHaveCount(0);
    expect(remote).toEqual([]);
    expect(errors).toEqual([]);
    expect(logs.join("\n")).not.toContain("987654321098765400");
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true });
  }
});
