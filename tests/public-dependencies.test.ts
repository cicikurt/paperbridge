// @vitest-environment node
import { afterAll, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { cruise, type ICruiseResult } from "dependency-cruiser";
import config from "../.dependency-cruiser.mjs";
import { computedModuleLoads } from "../scripts/public-dependency-policy.mjs";

const rule = config.forbidden.find(
  (r) => r.name === "public-lookup-no-private-modules",
)!;
const temporary: string[] = [];
afterAll(async () => {
  for (const dir of temporary) await rm(dir, { recursive: true, force: true });
});
async function graph(files: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), "paperbridge-boundary-"));
  temporary.push(dir);
  for (const [path, content] of Object.entries(files)) {
    const target = join(dir, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  const result = await cruise(["apps"], {
    baseDir: dir,
    outputType: "json",
    validate: true,
    ruleSet: { forbidden: [rule] },
  });
  return JSON.parse(result.output as string) as ICruiseResult;
}

describe("public dependency isolation", () => {
  it.each([
    'import "./memory.js";',
    'export { secret } from "./memory.js";',
    'void import("./memory.js");',
    'import "./helper.js";',
  ])("rejects a real dependency graph: %s", async (entry) => {
    const result = await graph({
      "apps/extension/lib/public-query.js": entry,
      "apps/extension/lib/helper.js": 'void import("./memory.js");',
      "apps/extension/lib/memory.js": 'export const secret = "private";',
    });
    expect(
      result.summary.violations.some((v) => v.rule.name === rule.name),
      JSON.stringify(result.modules),
    ).toBe(true);
  });
  it("allows public helper modules", async () => {
    const result = await graph({
      "apps/extension/lib/public-cloud.js": 'import "./public-query.js";',
      "apps/extension/lib/public-query.js": 'export const query = "public";',
    });
    expect(result.summary.violations).toEqual([]);
  });
  it.each(["image-import", "image-ocr.worker"])(
    "rejects reaching private OCR through a helper: %s",
    async (module) => {
      const result = await graph({
        "apps/extension/lib/public-cloud.js": 'import "./helper.js";',
        "apps/extension/lib/helper.js": `import "./${module}.js";`,
        [`apps/extension/lib/${module}.js`]:
          "export const privateImage = true;",
      });
      expect(
        result.summary.violations.some((v) => v.rule.name === rule.name),
      ).toBe(true);
    },
  );
  it("rejects importing private storage directly without the memory wrapper", async () => {
    const result = await graph({
      "apps/extension/lib/public-cloud.js": 'import "dexie";',
      "node_modules/dexie/package.json": '{"name":"dexie","main":"index.js"}',
      "node_modules/dexie/index.js": "export const database = true;",
    });
    expect(
      result.summary.violations.some((v) => v.rule.name === rule.name),
    ).toBe(true);
  });
  it("rejects computed imports even when hidden among comments or helper code", () => {
    expect(
      computedModuleLoads(
        'const p = "./memory"; import /* comment */ (p);',
        "helper.ts",
      ),
    ).toEqual([1]);
    expect(
      computedModuleLoads(
        'const load = () => require("./" + name);',
        "helper.ts",
      ),
    ).toEqual([1]);
    expect(
      computedModuleLoads(
        'import("./public-query"); // import(variable)',
        "helper.ts",
      ),
    ).toEqual([]);
  });
  it("checks every reachable local public module for unresolved runtime imports", async () => {
    const result = await cruise(
      [
        "apps/extension/lib/public-query.ts",
        "apps/extension/lib/public-cloud.ts",
        "apps/extension/entrypoints/public-lookup",
      ],
      {
        ...config.options,
        outputType: "json",
        validate: true,
        ruleSet: { forbidden: [rule] },
      },
    );
    const output = JSON.parse(result.output as string) as ICruiseResult;
    expect(output.summary.violations).toEqual([]);
    for (const module of output.modules) {
      if (
        !module.source.startsWith("apps/") &&
        !module.source.startsWith("packages/")
      )
        continue;
      if (!/\.[cm]?[jt]sx?$/.test(module.source)) continue;
      const source = await readFile(resolve(module.source), "utf8");
      expect(computedModuleLoads(source, module.source), module.source).toEqual(
        [],
      );
    }
  });
});
