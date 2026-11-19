// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { collectReleaseLicenses } from "../scripts/collect-release-licenses.mjs";
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});
async function fixture(version = "1.2.3") {
  const root = await mkdtemp(join(tmpdir(), "pb-license-test-"));
  roots.push(root);
  const pkg = join(root, "node_modules/.pnpm/example/node_modules/example");
  await mkdir(pkg, { recursive: true });
  await writeFile(
    join(pkg, "package.json"),
    JSON.stringify({ name: "example", version, license: "MIT" }),
  );
  return { root, pkg, out: join(root, "out") };
}
async function put(path: string, text: string) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}
async function inventory(out: string) {
  return JSON.parse(
    await readFile(join(out, "licenses/DEPENDENCIES.json"), "utf8"),
  );
}
async function supplement(
  root: string,
  options: {
    version?: string;
    hash?: string;
    path?: string;
    license?: string;
  } = {},
) {
  const text =
    "Copyright Example Author\nComplete synthetic permission notice for tests.\n";
  const directory = join(root, "vendor/license-supplements");
  await put(join(directory, "example-LICENSE.txt"), text);
  await put(
    join(directory, "index.json"),
    JSON.stringify({
      schemaVersion: 1,
      entries: [
        {
          name: "example",
          version: options.version ?? "1.2.3",
          declaredLicense: options.license ?? "MIT",
          files: [
            {
              path: options.path ?? "example-LICENSE.txt",
              sha256:
                options.hash ?? createHash("sha256").update(text).digest("hex"),
              sourceUrl: "https://example.test/pinned-commit/LICENSE",
              evidence: "Synthetic exact-version fixture",
            },
          ],
        },
      ],
    }),
  );
}
it("collects bounded nested evidence while preserving root-only and any-evidence gap meanings", async () => {
  const f = await fixture();
  await put(
    join(f.pkg, "dist/legal/LICENSE.txt"),
    "Nested copyright and permission text",
  );
  await put(
    join(f.pkg, "node_modules/dependency/LICENSE"),
    "Must not attribute dependency text",
  );
  const result = await collectReleaseLicenses(f.root, f.out);
  expect(result.missingRootLicenseCount).toBe(1);
  expect(result.missingAnyLicenseEvidenceCount).toBe(0);
  const data = await inventory(f.out);
  expect(data.packages[0].licenseFiles).toHaveLength(1);
  expect(data.packages[0].licenseFiles[0].evidenceKind).toBe(
    "installed-nested",
  );
  expect(
    await readFile(join(f.out, "licenses/DEPENDENCY-LICENSES.txt"), "utf8"),
  ).not.toContain("Must not attribute");
});
it("does not follow nested junctions or symlink supplements", async () => {
  const f = await fixture();
  const outside = join(f.root, "outside");
  await put(join(outside, "LICENSE"), "Private outside canary");
  await symlink(
    outside,
    join(f.pkg, "linked"),
    process.platform === "win32" ? "junction" : "dir",
  );
  expect(
    (await collectReleaseLicenses(f.root, f.out))
      .missingAnyLicenseEvidenceCount,
  ).toBe(1);
  await mkdir(join(f.root, "vendor"));
  await put(
    join(outside, "index.json"),
    JSON.stringify({ schemaVersion: 1, entries: [] }),
  );
  await symlink(
    outside,
    join(f.root, "vendor/license-supplements"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await expect(collectReleaseLicenses(f.root, f.out)).rejects.toThrow("links");
});
it("uses only exact-version hash-checked supplements and preserves attribution", async () => {
  const f = await fixture();
  await supplement(f.root);
  const result = await collectReleaseLicenses(f.root, f.out);
  expect(result.missingRootLicenseCount).toBe(1);
  expect(result.missingAnyLicenseEvidenceCount).toBe(0);
  expect((await inventory(f.out)).packages[0].licenseFiles[0]).toMatchObject({
    evidenceKind: "reviewed-supplement",
    sourceUrl: "https://example.test/pinned-commit/LICENSE",
  });
  expect(
    await readFile(join(f.out, "licenses/DEPENDENCY-LICENSES.txt"), "utf8"),
  ).toContain("Copyright Example Author");
  await writeFile(
    join(f.pkg, "package.json"),
    JSON.stringify({ name: "example", version: "1.2.4", license: "MIT" }),
  );
  expect(
    (await collectReleaseLicenses(f.root, f.out))
      .missingAnyLicenseEvidenceCount,
  ).toBe(1);
});
it.each([
  { hash: "0".repeat(64) },
  { path: "../outside.txt" },
  { license: "Apache-2.0" },
])("fails closed on inconsistent supplemental evidence %j", async (options) => {
  const f = await fixture();
  await supplement(f.root, options);
  await expect(collectReleaseLicenses(f.root, f.out)).rejects.toThrow();
});
it("marks depth-limit gaps explicitly and refuses oversized license bytes", async () => {
  const f = await fixture();
  await put(join(f.pkg, "a/b/c/d/e/LICENSE"), "Beyond limit");
  expect(
    (await collectReleaseLicenses(f.root, f.out))
      .missingAnyLicenseEvidenceCount,
  ).toBe(1);
  expect((await inventory(f.out)).packages[0].nestedScanLimitReached).toBe(
    true,
  );
  await put(join(f.pkg, "LICENSE"), "x".repeat(2 * 1024 * 1024 + 1));
  await expect(collectReleaseLicenses(f.root, f.out)).rejects.toThrow(
    "bounded regular file",
  );
});
it("binds extracted README evidence to exact installed bytes, not just name and version", async () => {
  const f = await fixture();
  await supplement(f.root);
  const readme = "Original author attribution and full permission notice";
  await put(join(f.pkg, "README.md"), readme);
  const indexPath = join(f.root, "vendor/license-supplements/index.json");
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  index.entries[0].files[0].installedSource = {
    path: "README.md",
    sha256: createHash("sha256").update(readme).digest("hex"),
  };
  await writeFile(indexPath, JSON.stringify(index));
  expect(
    (await collectReleaseLicenses(f.root, f.out))
      .missingAnyLicenseEvidenceCount,
  ).toBe(0);
  expect(
    (await inventory(f.out)).packages[0].licenseFiles[0].installedSource.path,
  ).toBe("README.md");
  await writeFile(
    join(f.pkg, "README.md"),
    "Different notice under the same package version",
  );
  await expect(collectReleaseLicenses(f.root, f.out)).rejects.toThrow(
    "Installed-source license evidence hash mismatch",
  );
});
it("rejects traversal in installed-source evidence bindings", async () => {
  const f = await fixture();
  await supplement(f.root);
  const indexPath = join(f.root, "vendor/license-supplements/index.json");
  const index = JSON.parse(await readFile(indexPath, "utf8"));
  index.entries[0].files[0].installedSource = {
    path: "../README.md",
    sha256: "a".repeat(64),
  };
  await writeFile(indexPath, JSON.stringify(index));
  await expect(collectReleaseLicenses(f.root, f.out)).rejects.toThrow(
    "Invalid installed-source license binding",
  );
});
it("keeps incomplete native-license reviews explicit even when project text is collected", async () => {
  const f = await fixture();
  await supplement(f.root);
  const path = join(f.root, "vendor/license-supplements/index.json");
  const index = JSON.parse(await readFile(path, "utf8"));
  index.entries[0].reviewLimitations = [
    "Native component notices remain unverified.",
  ];
  await writeFile(path, JSON.stringify(index));
  expect(
    (await collectReleaseLicenses(f.root, f.out))
      .missingAnyLicenseEvidenceCount,
  ).toBe(0);
  expect((await inventory(f.out)).packagesWithReviewLimitations).toEqual([
    {
      name: "example",
      version: "1.2.3",
      limitations: ["Native component notices remain unverified."],
    },
  ]);
  expect(
    await readFile(join(f.out, "licenses/DEPENDENCY-LICENSES.txt"), "utf8"),
  ).toContain("Native component notices remain unverified.");
});
