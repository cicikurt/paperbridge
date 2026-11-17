// @vitest-environment node
import { afterAll, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { cruise, type ICruiseResult } from "dependency-cruiser";
import config from "../.dependency-cruiser.mjs";
import { computedModuleLoads } from "../scripts/public-dependency-policy.mjs";
import fixture from "../packages/test-fixtures/rules/synthetic-admissions.json";

const rules = config.forbidden.filter((rule) =>
  ["local-rules-no-public-results", "public-results-no-local-rules"].includes(
    rule.name,
  ),
);
const temporary: string[] = [];
afterAll(async () => {
  for (const directory of temporary)
    await rm(directory, { recursive: true, force: true });
});
async function graph(files: Record<string, string>) {
  const directory = await mkdtemp(join(tmpdir(), "paperbridge-rules-"));
  temporary.push(directory);
  for (const [file, content] of Object.entries(files)) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), content);
  }
  const result = await cruise(["apps", "packages"], {
    baseDir: directory,
    validate: true,
    outputType: "json",
    ruleSet: { forbidden: rules },
  });
  return JSON.parse(result.output as string) as ICruiseResult;
}
it.each([false, true])(
  "rejects rule evaluator -> public results (indirect=%s)",
  async (indirect) => {
    const output = await graph({
      "packages/core/src/form-knowledge.js": indirect
        ? 'import "./helper.js";'
        : 'import "../../../apps/extension/lib/public-result.js";',
      "packages/core/src/helper.js":
        'export * from "../../../apps/extension/lib/public-result.js";',
      "apps/extension/lib/public-result.js": "export const result = {};",
    });
    expect(
      output.summary.violations.some(
        (v) => v.rule.name === "local-rules-no-public-results",
      ),
    ).toBe(true);
  },
);
it("rejects public cloud -> dynamic helper -> synthetic rule data", async () => {
  const output = await graph({
    "apps/extension/lib/public-cloud.js": 'void import("./helper.js");',
    "apps/extension/lib/helper.js":
      'import "../../../packages/test-fixtures/rules/demo.json";',
    "packages/test-fixtures/rules/demo.json": '{"synthetic":true}',
  });
  expect(
    output.summary.violations.some(
      (v) => v.rule.name === "public-results-no-local-rules",
    ),
  ).toBe(true);
});
it("allows local rules and public display to share pure contracts", async () => {
  const output = await graph({
    "packages/core/src/form-knowledge.js": 'import "../../contracts/index.js";',
    "packages/contracts/index.js": "export const version = 1;",
    "apps/extension/lib/public-result.js":
      'import "../../../packages/contracts/index.js";',
  });
  expect(output.summary.violations).toEqual([]);
});
it("keeps explicit synthetic provenance without adding license or policy claims", () => {
  expect(fixture.source).toMatchObject({
    kind: "team-authored",
    author: "PaperBridge team",
  });
  expect(fixture.source.provenance).toContain("no third-party/search content");
  expect(fixture.title).toContain("Synthetic");
  expect(fixture.source).not.toHaveProperty("license");
});
it("checks real local rule graph and forbids computed imports in its local dependencies", async () => {
  const result = await cruise(
    [
      "packages/core/src/form-knowledge.ts",
      "apps/extension/entrypoints/sidepanel/FormKnowledge.tsx",
    ],
    {
      ...config.options,
      validate: true,
      outputType: "json",
      ruleSet: { forbidden: rules },
    },
  );
  const output = JSON.parse(result.output as string) as ICruiseResult;
  expect(output.summary.violations).toEqual([]);
  for (const module of output.modules) {
    if (
      !/^(apps|packages)\//.test(module.source) ||
      !/\.[cm]?[jt]sx?$/.test(module.source)
    )
      continue;
    expect(
      computedModuleLoads(
        await readFile(resolve(module.source), "utf8"),
        module.source,
      ),
      module.source,
    ).toEqual([]);
  }
});
