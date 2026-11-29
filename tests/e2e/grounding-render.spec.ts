import { test, expect, chromium } from "@playwright/test";
import { cp, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

test("synthetic grounded answers keep citations and complete same-width suggestions, withholding unsafe layouts", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "paperbridge-render-"));
  const extension = path.join(folder, "extension");
  await cp("apps/extension/.output/chrome-mv3", extension, { recursive: true });
  const requireApp = createRequire(path.resolve("apps/extension/package.json"));
  const { build } = await import(
    pathToFileURL(requireApp.resolve("vite")).href
  );
  const entry = path.join(folder, "render.tsx");
  const component = path
    .resolve("apps/extension/entrypoints/public-lookup/grounding.tsx")
    .replaceAll("\\", "/");
  const css = path
    .resolve("apps/extension/entrypoints/public-lookup/style.css")
    .replaceAll("\\", "/");
  await writeFile(
    entry,
    `
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {GroundedAnswer} from ${JSON.stringify(component)};
import ${JSON.stringify(css)};
const text='Synthetic public definition.';
const base={groundingChunks:[{web:{uri:'https://example.org/source',title:'Synthetic source'}}],groundingSupports:[{segment:{startIndex:0,endIndex:new TextEncoder().encode(text).length,text},groundingChunkIndices:[0]}]};
function Demo(){
 const [mode,setMode]=useState('normal');
 const [narrow,setNarrow]=useState(false);
 const links=Array.from({length:8},(_,i)=>'<a href="https://www.google.com/search?q=synthetic'+i+'" target="_blank">Synthetic search suggestion '+i+'</a>').join('');
 const markup='<style>body{margin:8px}a{display:block;padding:10px;line-height:20px}'+(mode==='tall'?'a{height:400px}':mode==='overflow'?'a{width:2000px}':mode==='heightmedia'?'@media(min-height:100px){a{height:400px}}':'')+'</style><div>'+links+'</div>';
 const grounding=mode==='empty'?{}:mode==='missing'?base:{...base,searchEntryPoint:{renderedContent:mode==='unsafe'?'<script>alert(1)</script>':markup}};
 return <main style={{boxSizing:'content-box',width:narrow?240:600,maxWidth:'100%',margin:'0 auto'}}>
 <label>Scenario<select value={mode} onChange={e=>setMode(e.target.value)}>{['normal','tall','overflow','heightmedia','unsafe','missing','empty'].map(m=><option key={m}>{m}</option>)}</select></label>
 <button onClick={()=>setNarrow(!narrow)}>Toggle narrow</button>
 <GroundedAnswer key={mode} text={text} grounding={grounding} searchRequested/>
 </main>
}
createRoot(document.getElementById('root')).render(<Demo/>);
`,
  );
  await build({
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    configFile: false,
    root: folder,
    logLevel: "error",
    resolve: {
      alias: {
        react: path.dirname(requireApp.resolve("react/package.json")),
        "react-dom": path.dirname(requireApp.resolve("react-dom/package.json")),
      },
    },
    esbuild: { jsx: "automatic" },
    build: {
      outDir: extension,
      emptyOutDir: false,
      lib: {
        entry,
        formats: ["es"],
        fileName: () => "render-test.js",
        cssFileName: "render-test",
      },
    },
  });
  await writeFile(
    path.join(extension, "render-test.html"),
    '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="render-test.css"><div id="root"></div><script type="module" src="render-test.js"></script>',
  );
  const context = await chromium.launchPersistentContext(
    path.join(folder, "profile"),
    {
      channel: "chromium",
      headless: true,
      viewport: { width: 1000, height: 900 },
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    },
  );
  try {
    const requests: string[] = [];
    context.on("request", (request) => {
      if (/^https?:/.test(request.url())) requests.push(request.url());
    });
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(
      `chrome-extension://${new URL(worker.url()).host}/render-test.html`,
    );
    const answer = page.locator(".answer");
    await expect.poll(() => errors).toEqual([]);
    await expect(page.locator("main"), JSON.stringify(errors)).toBeVisible();
    await expect(answer).toHaveText("Synthetic public definition.[1]");
    await expect(
      page.getByRole("link", {
        name: "Source 1: Synthetic source",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "[1] Synthetic source", exact: true }),
    ).toHaveAttribute("href", "https://example.org/source");
    const iframe = page.locator('iframe[title="Google Search Suggestions"]');
    await expect(iframe).toBeVisible();
    expect((await iframe.boundingBox())!.height).toBeGreaterThan(144);
    await expect(
      page.locator('iframe[title="Measuring Google Search Suggestions"]'),
    ).toHaveCount(0);
    async function completeLayout() {
      // ResizeObserver replaces the display frame after remeasurement. Inspect
      // one complete rendered layout instead of racing the transient old frame.
      await expect(async () => {
        const box = (await iframe.boundingBox())!;
        const container = (await page
          .locator(".grounded-container")
          .boundingBox())!;
        expect(box.width).toBe(Math.floor(container.width));
        const frame = await (await iframe.elementHandle())!.contentFrame();
        const metrics = await frame!.evaluate(() => ({
          height: document.documentElement.scrollHeight,
          width: document.documentElement.scrollWidth,
          clientHeight: innerHeight,
          clientWidth: innerWidth,
          visible: [...document.querySelectorAll("a")].every((a) => {
            const r = a.getBoundingClientRect();
            return r.bottom <= innerHeight && r.right <= innerWidth;
          }),
        }));
        expect(metrics.height).toBeLessThanOrEqual(metrics.clientHeight);
        expect(metrics.width).toBeLessThanOrEqual(metrics.clientWidth);
        expect(metrics.visible).toBe(true);
      }).toPass({ timeout: 5000 });
    }
    await completeLayout();
    await page.getByRole("button", { name: "Toggle narrow" }).click();
    await expect(iframe).toHaveCSS("width", "240px");
    await expect(answer).toBeVisible();
    await completeLayout();
    await page.getByRole("button", { name: "Toggle narrow" }).click();
    await expect(iframe).toHaveCSS("width", "600px");
    await completeLayout();
    await page.getByRole("button", { name: "Toggle narrow" }).click();
    for (const mode of [
      "tall",
      "overflow",
      "heightmedia",
      "unsafe",
      "missing",
    ]) {
      await page.getByRole("combobox", { name: "Scenario" }).selectOption(mode);
      await expect(page.getByText(/Grounded answer withheld:/)).toBeVisible();
      await expect(answer).toHaveCount(0);
      await expect(iframe).toHaveCount(0);
    }
    await page
      .getByRole("combobox", { name: "Scenario" })
      .selectOption("empty");
    await expect(
      page.getByText(/No usable answer with verifiable citations/),
    ).toBeVisible();
    await expect(answer).toHaveCount(0);
    await page
      .getByRole("combobox", { name: "Scenario" })
      .selectOption("normal");
    await expect(answer).toBeVisible();
    await page.setViewportSize({ width: 1000, height: 200 });
    await expect(page.getByText(/Grounded answer withheld:/)).toBeVisible();
    await expect(answer).toHaveCount(0);
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect(answer).toBeVisible();
    const failedFrame = await iframe.elementHandle();
    await failedFrame!.dispatchEvent("error");
    await expect(page.getByText(/Grounded answer withheld:/)).toBeVisible();
    await failedFrame!.dispatchEvent("load");
    await expect(answer).toHaveCount(0);
    await expect(iframe).toHaveCount(0);
    expect(errors).toEqual([]);
    expect(requests).toEqual([]);
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true });
  }
});
