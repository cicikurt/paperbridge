import { test, expect, chromium } from "@playwright/test";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";

test("validated suggestions: measurement blocks scripts and display has opaque origin without external resources", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "paperbridge-grounding-"));
  const extension = path.join(root, "extension");
  // Only this disposable copy gets a synthetic harness; no production entry point.
  await cp("apps/extension/.output/chrome-mv3", extension, { recursive: true });
  const source = await readFile(
    "apps/extension/lib/public-suggestions.ts",
    "utf8",
  );
  await writeFile(
    path.join(extension, "suggestions-test.js"),
    ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ES2022,
      },
    }).outputText,
  );
  await writeFile(
    path.join(extension, "grounding-test.html"),
    '<!doctype html><title>Synthetic isolation test</title><script type="module" src="grounding-test.js"></script>',
  );
  await writeFile(
    path.join(extension, "grounding-test.js"),
    `
import { suggestionDocument, MEASUREMENT_SANDBOX, SUGGESTIONS_SANDBOX } from './suggestions-test.js';
localStorage.setItem('private-test-secret', 'PRIVATE_SENTINEL');
const html = '<style>div { color:blue; }</style><div><a href="https://www.google.com/search?q=public" target="_blank" rel="noopener noreferrer">Public search</a></div>';
const doc = suggestionDocument(html);
if (!doc) throw new Error('Synthetic markup unexpectedly rejected');
for (const [id, sandbox] of [['measurement', MEASUREMENT_SANDBOX], ['display', SUGGESTIONS_SANDBOX]]) {
  const frame = document.createElement('iframe');
  frame.id = id;
  frame.setAttribute('sandbox', sandbox);
  frame.style.width = '600px';
  if (id === 'measurement') { frame.inert = true; frame.style.visibility = 'hidden'; frame.style.pointerEvents = 'none'; }
  frame.srcdoc = doc;
  document.body.append(frame);
}
`,
  );
  const context = await chromium.launchPersistentContext(
    path.join(root, "profile"),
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
    const remote: string[] = [];
    const responses: string[] = [];
    const failed: string[] = [];
    context.on("request", (request) => {
      if (/^https?:/.test(request.url())) remote.push(request.url());
    });
    context.on("response", (response) => {
      if (/^https?:/.test(response.url())) responses.push(response.url());
    });
    context.on("requestfailed", (request) => {
      if (/^https?:/.test(request.url()))
        failed.push(request.failure()?.errorText ?? "unknown");
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const page = await context.newPage();
    await page.goto(
      `chrome-extension://${new URL(worker.url()).host}/grounding-test.html`,
    );
    for (const id of ["measurement", "display"]) {
      const frame = await (await page
        .locator(`#${id}`)
        .elementHandle())!.contentFrame();
      await expect(frame!.getByRole("link")).toHaveText("Public search");
      if (id === "measurement") expect(remote).toEqual([]);
      // DevTools evaluates this insertion; execution of the inserted script must
      // still be blocked by the actual frame sandbox and CSP.
      await frame!.evaluate(() => {
        const script = document.createElement("script");
        script.textContent = "globalThis.__groundingScriptRan = true";
        document.body.append(script);
        // The production markup gate rejects resource CSS. This insertion tests
        // the frame's independent CSP defense, not an accepted provider payload.
        const style = document.createElement("style");
        style.textContent =
          '@import url("https://blocked.example.test/style.css"); div { background-image:url("https://blocked.example.test/image"); }';
        document.head.append(style);
      });
      expect(
        await frame!.evaluate(() =>
          Reflect.get(globalThis, "__groundingScriptRan"),
        ),
      ).toBeUndefined();
    }
    const display = await (await page
      .locator("#display")
      .elementHandle())!.contentFrame();
    expect(
      await display!.evaluate(() => {
        const blocked = (run: () => unknown) => {
          try {
            run();
            return false;
          } catch {
            return true;
          }
        };
        return {
          parent: blocked(() => parent.document.body),
          storage: blocked(() => localStorage.getItem("private-test-secret")),
          runtime: !!Reflect.get(globalThis, "chrome")?.runtime?.id,
        };
      }),
    ).toEqual({ parent: true, storage: true, runtime: false });
    expect(await page.locator("#measurement").getAttribute("sandbox")).toBe(
      "allow-same-origin",
    );
    expect(
      await page.locator("#display").getAttribute("sandbox"),
    ).not.toContain("allow-same-origin");
    await expect.poll(() => failed.length).toBe(4);
    for (const reason of failed)
      expect(["csp", "net::ERR_BLOCKED_BY_CSP"]).toContain(reason);
    expect(responses).toEqual([]);
  } finally {
    await context.close();
    await rm(root, { recursive: true, force: true });
  }
});
