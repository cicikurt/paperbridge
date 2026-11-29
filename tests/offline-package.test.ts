// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sanitizeBuildEnv } from "../scripts/package-offline.mjs";
import {
  createIndex,
  indexName,
  safeRelativePath,
  validateManifest,
  verifyPackage,
  requiredFiles,
} from "../scripts/verify-offline-package.mjs";
const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});
function manifest() {
  return {
    manifest_version: 3,
    name: "PaperBridge",
    version: "0.1.0",
    permissions: ["sidePanel", "activeTab", "scripting"],
    content_security_policy: {
      extension_pages:
        "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
    },
    background: { service_worker: "background.js" },
    side_panel: { default_path: "sidepanel.html" },
  };
}
async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "pb-offline-package-test-"));
  directories.push(directory);
  for (const path of requiredFiles) {
    await mkdir(join(directory, path, ".."), { recursive: true });
    await writeFile(join(directory, path), "Synthetic fixture content.");
  }
  await writeFile(
    join(directory, "extension/manifest.json"),
    JSON.stringify(manifest()),
  );
  await writeFile(
    join(directory, "README.md"),
    "Synthetic fixture, not a complete release.",
  );
  await writeFile(
    join(directory, indexName),
    JSON.stringify(
      await createIndex(directory, {
        sourceCommit: "1".repeat(40),
        lockfileSha256: "2".repeat(64),
        node: process.version,
        pnpm: "11.25.0",
      }),
    ),
  );
  return directory;
}
describe("offline package integrity boundary", () => {
  it("indexes exact content and detects mutation", async () => {
    const directory = await fixture();
    expect((await verifyPackage(directory)).fileCount).toBe(
      requiredFiles.length,
    );
    await writeFile(join(directory, "README.md"), "changed");
    await expect(verifyPackage(directory)).rejects.toThrow("Checksum mismatch");
  });
  it("rejects added files even inside allowed artifact trees", async () => {
    const directory = await fixture();
    await writeFile(join(directory, "extension/debug.js"), "unexpected");
    await expect(verifyPackage(directory)).rejects.toThrow("additional");
  });
  it("rejects missing files", async () => {
    const directory = await fixture();
    await rm(join(directory, "README.md"));
    await expect(verifyPackage(directory)).rejects.toThrow("missing");
  });
  it.each([
    "demo/index.html",
    "demo/certificate.html",
    "extension/ocr/eng.traineddata",
    "licenses/DEPENDENCY-LICENSES.txt",
    "serve-demo.mjs",
  ])(
    "cannot bless incomplete releases by reindexing without %s",
    async (path) => {
      const directory = await fixture();
      await rm(join(directory, path));
      await expect(createIndex(directory, {})).rejects.toThrow(
        "required release files",
      );
      const index = JSON.parse(
        await readFile(join(directory, indexName), "utf8"),
      );
      delete index.files[path];
      await writeFile(join(directory, indexName), JSON.stringify(index));
      await expect(verifyPackage(directory)).rejects.toThrow(
        "required release files",
      );
    },
  );
  it("does not accept a debug manifest even with recomputed checksums", async () => {
    const directory = await fixture();
    await writeFile(
      join(directory, "extension/manifest.json"),
      JSON.stringify({
        ...manifest(),
        host_permissions: ["https://example.test/*"],
      }),
    );
    await expect(createIndex(directory, {})).rejects.toThrow("capabilities");
  });
  it.each([
    "extension/.env",
    "extension/private.key",
    "extension/credentials.json",
    "extension/secrets/token.json",
  ])(
    "refuses generated private configuration before indexing: %s",
    async (path) => {
      const directory = await fixture();
      await mkdir(join(directory, path, ".."), { recursive: true });
      await writeFile(join(directory, path), "private canary");
      await expect(createIndex(directory, {})).rejects.toThrow(
        "Unexpected release file",
      );
    },
  );
  it.each([
    "../outside",
    "/absolute",
    "extension/../../outside",
    "C:/private",
    "extension\\file",
    "extension//file",
    "extension/NUL",
    "extension/trailing.",
  ])("rejects unsafe index path %s", async (path) => {
    expect(safeRelativePath(path)).toBe(false);
    const directory = await fixture();
    const index = JSON.parse(
      await readFile(join(directory, indexName), "utf8"),
    );
    index.files[path] = "a".repeat(64);
    await writeFile(join(directory, indexName), JSON.stringify(index));
    await expect(verifyPackage(directory)).rejects.toThrow("Unsafe checksum");
  });
  it("rejects symlink directories without traversing outside the package", async () => {
    const directory = await fixture();
    const outside = await mkdtemp(join(tmpdir(), "pb-offline-outside-"));
    directories.push(outside);
    await writeFile(join(outside, "private.txt"), "not a package file");
    await symlink(
      outside,
      join(directory, "linked"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await expect(verifyPackage(directory)).rejects.toThrow("symlink");
  });
  it("rejects unapproved permissions, debug names and insecure CSP", () => {
    for (const changed of [
      { ...manifest(), name: "PaperBridge M1 — App Check Debug" },
      { ...manifest(), permissions: [...manifest().permissions, "storage"] },
      { ...manifest(), optional_host_permissions: ["<all_urls>"] },
      {
        ...manifest(),
        content_security_policy: {
          extension_pages: "script-src 'self' 'unsafe-eval'",
        },
      },
    ])
      expect(() => validateManifest(changed)).toThrow();
  });
  it("isolates build environment rather than inheriting private configuration/hooks", () => {
    const env = sanitizeBuildEnv({
      Path: "tools",
      SYSTEMROOT: "C:/Windows",
      TEMP: "temp",
      WXT_FIREBASE_CONFIG: "secret",
      VITE_TOKEN: "secret",
      PB008_HUB_HOST: "private",
      NODE_OPTIONS: "--import malware",
      NODE_PATH: "private",
      npm_config_registry: "private",
      npm_config_userconfig: "private",
      HTTPS_PROXY: "private",
      CUSTOM_SECRET: "secret",
    });
    expect(env.Path).toBe("tools");
    expect(env.SYSTEMROOT).toBe("C:/Windows");
    expect(JSON.stringify(env)).not.toContain("secret");
    expect(JSON.stringify(env)).not.toContain("private");
    expect(env.COREPACK_ENABLE_NETWORK).toBe("0");
  });
});
