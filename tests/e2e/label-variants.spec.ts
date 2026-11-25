import { test, expect, chromium } from "@playwright/test";
import { cp, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("exact label variants fill with review; different meanings and ambiguous options remain blank", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "pb-labels-"));
  const extension = path.join(folder, "extension");
  await cp("apps/extension/.output/chrome-mv3", extension, { recursive: true });
  const manifest = JSON.parse(
    await readFile(path.join(extension, "manifest.json"), "utf8"),
  );
  expect(manifest.host_permissions).toBeUndefined();
  // Test-only toolbar activeTab substitute, never shipped.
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
    const remote: string[] = [],
      errors: string[] = [];
    await context.route(/^https?:/, async (route) => {
      if (new URL(route.request().url()).origin === "http://127.0.0.1:5173")
        await route.continue();
      else {
        remote.push(route.request().url());
        await route.abort();
      }
    });
    context.on("page", (page) =>
      page.on("pageerror", (error) => errors.push(error.message)),
    );
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const form = await context.newPage();
    await form.goto("http://127.0.0.1:5173/label-variants.html");
    const panel = await context.newPage();
    await panel.goto(
      `chrome-extension://${new URL(worker.url()).host}/sidepanel.html`,
    );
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
    await expect(
      panel.getByText("6 suggestions", { exact: true }),
    ).toBeVisible();
    const expected = {
      programme: "CS",
      "email-tw": "alex@example.invalid",
      "school-tw": "Example University",
      "date-uk": "2025-09-01",
      "major-tw": "Computer Science",
      "email-en": "alex@example.invalid",
    };
    for (const id of Object.keys(expected))
      await expect(form.locator(`#${id}`)).toHaveValue("");
    await expect(
      panel.getByRole("button", { name: "Fill approved fields" }),
    ).toBeDisabled();
    await panel.getByRole("checkbox", { name: /I authorize these values/ }).check();
    await panel.getByRole("button", { name: "Fill approved fields" }).click();
    await expect(panel.getByRole("status")).toContainText(
      "6 fields filled and read back",
    );
    for (const [id, value] of Object.entries(expected))
      await expect(form.locator(`#${id}`)).toHaveValue(value);
    for (const id of [
      "legal-name",
      "guardian-email",
      "programme-code",
      "former-school",
      "ambiguous-major",
    ])
      await expect(form.locator(`#${id}`)).toHaveValue("");
    await form.locator("#school-tw").fill("User correction");
    await panel.getByRole("button", { name: "Undo last fill" }).click();
    await expect(panel.getByRole("status")).toContainText(
      "Restored 5; skipped 1",
    );
    await expect(form.locator("#school-tw")).toHaveValue("User correction");
    for (const id of Object.keys(expected).filter((id) => id !== "school-tw"))
      await expect(form.locator(`#${id}`)).toHaveValue("");
    await form.screenshot({ path: "tmp/label-variants.png", fullPage: true });
    expect(remote).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true });
  }
});
