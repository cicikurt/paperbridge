import { mkdir } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { argv } from "node:process";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const [chrome, output, ...files] = argv.slice(2);
if (!files.length) throw new Error("Usage: node chrome-readback.mjs CHROME OUTPUT PDF ...");
await mkdir(output, { recursive: true });
const browser = await chromium.launchPersistentContext(join(output, "profile"), {
  executablePath: chrome,
  headless: true,
  viewport: { width: 1180, height: 1100 },
  ignoreDefaultArgs: ["--disable-extensions", "--disable-component-extensions-with-background-pages"],
  args: ["--disable-background-networking", "--no-first-run"],
});
try {
  const page = browser.pages()[0];
  for (const [index, file] of files.entries()) {
    await page.goto(pathToFileURL(resolve(file)).href + "#zoom=100", { waitUntil: "commit" });
    // The native viewer paints in a separate process after the file navigation completes.
    await page.waitForTimeout(index === 0 ? 5000 : 2200);
    const name = `${basename(resolve(file, "..")).replaceAll(" ", "-")}-${basename(file, ".pdf")}`;
    await page.screenshot({ path: join(output, name + ".png") });
  }
} finally {
  await browser.close();
}
