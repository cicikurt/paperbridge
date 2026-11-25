import { test, expect, chromium } from "@playwright/test";
import { cp, readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Server } from "node:http";

test("distributed offline package runs its own demo and extension with no external requests", async () => {
  if (!process.env.PB_PACKAGE_DIR)
    throw new Error("Set PB_PACKAGE_DIR to the generated package directory.");
  const release = path.resolve(process.env.PB_PACKAGE_DIR);
  const { createDemoServer } = await import(
    pathToFileURL(path.join(release, "serve-demo.mjs")).href
  );
  const server: Server = await createDemoServer(path.join(release, "demo"));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(5173, "127.0.0.1", resolve);
  });
  const folder = await mkdtemp(path.join(tmpdir(), "pb-distributed-"));
  const extension = path.join(folder, "extension");
  await cp(path.join(release, "extension"), extension, { recursive: true });
  const manifest = JSON.parse(
    await readFile(path.join(extension, "manifest.json"), "utf8"),
  );
  expect(manifest.permissions).toEqual(["sidePanel", "activeTab", "scripting"]);
  expect(manifest.host_permissions).toBeUndefined();
  // Only this disposable automation copy grants localhost; the distributed manifest stays unchanged.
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
    const external: string[] = [],
      errors: string[] = [];
    await context.route(/^https?:/, async (route) => {
      if (new URL(route.request().url()).origin === "http://127.0.0.1:5173")
        await route.continue();
      else {
        external.push(route.request().url());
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
    await form.goto("http://127.0.0.1:5173/");
    const panel = await context.newPage();
    await panel.setViewportSize({ width: 390, height: 850 });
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
      panel.getByText("5 suggestions", { exact: true }),
    ).toBeVisible();
    await panel.getByRole("checkbox", { name: /I authorize these values/ }).check();
    await panel.getByRole("button", { name: "Fill approved fields" }).click();
    await expect(panel.getByRole("status")).toContainText(
      "5 fields filled and read back",
    );
    await expect(form.locator("[name=name]")).toHaveValue("Alex Example");
    await panel.getByRole("button", { name: "Undo last fill" }).click();
    await expect(form.locator("[name=name]")).toHaveValue("");
    await panel
      .getByRole("button", { name: "Fill a PDF", exact: true })
      .click();
    await expect(panel.getByLabel("Fillable PDF file")).toBeVisible();
    await panel.screenshot({
      path: "tmp/offline-package-panel.png",
      fullPage: true,
    });
    expect(external).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(folder, { recursive: true, force: true });
  }
});
