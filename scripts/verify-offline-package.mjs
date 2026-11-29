import { createHash } from "node:crypto";
import process from "node:process";
import console from "node:console";
import { lstat, readdir, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

export const indexName = "SHA256SUMS.json";
export const requiredFiles = Object.freeze([
  "README.md",
  "LICENSE",
  "serve-demo.mjs",
  "verify-package.mjs",
  "docs/OFFLINE-PACKAGE.md",
  "rules/synthetic-admissions.json",
  "extension/manifest.json",
  "extension/background.js",
  "extension/sidepanel.html",
  "extension/public-lookup.html",
  "extension/ocr/eng.traineddata",
  "extension/ocr/worker.min.js",
  "extension/ocr/tesseract-core-lstm.wasm.js",
  "extension/ocr/worker.min.js.LICENSE.txt",
  "extension/ocr/TESSERACT-LICENSE",
  "extension/ocr/CORE-LICENSE",
  "extension/ocr/TESSDATA-LICENSE",
  "extension/ocr/THIRD-PARTY-NOTICES",
  "extension/ocr/NOTICE-SOURCES.json",
  "extension/PDF-THIRD-PARTY-NOTICES.txt",
  "demo/index.html",
  "demo/certificate.html",
  "licenses/THIRD-PARTY-NOTICES",
  "licenses/NOTICE-SOURCES.json",
  "licenses/TESSDATA-LICENSE",
  "licenses/PDF-THIRD-PARTY-NOTICES.txt",
  "licenses/DEPENDENCY-LICENSES.txt",
  "licenses/DEPENDENCIES.json",
]);
function requireComplete(files) {
  const present = new Set(files);
  if (requiredFiles.some((path) => !present.has(path)))
    throw new Error("Package is missing required release files");
}
export const sha256 = (data) => createHash("sha256").update(data).digest("hex");
export function safeRelativePath(path) {
  if (
    typeof path !== "string" ||
    !path ||
    path.includes("\\") ||
    path.startsWith("/") ||
    path.includes(":") ||
    Array.from(path).some((character) => character.charCodeAt(0) < 32)
  )
    return false;
  return path
    .split("/")
    .every(
      (part) =>
        part &&
        part !== "." &&
        part !== ".." &&
        !/[. ]$/.test(part) &&
        !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
    );
}
export function allowedReleasePath(path) {
  if (
    !safeRelativePath(path) ||
    path
      .split("/")
      .some(
        (part) =>
          part.startsWith(".") ||
          /^(secrets?|credentials?|tokens?|private[-_]keys?)(?:[._-]|$)/i.test(
            part,
          ),
      ) ||
    /\.(pem|key|p12|pfx|map)$/i.test(path)
  )
    return false;
  return (
    [
      "README.md",
      "LICENSE",
      "serve-demo.mjs",
      "verify-package.mjs",
      "docs/OFFLINE-PACKAGE.md",
      "rules/synthetic-admissions.json",
    ].includes(path) || /^(extension|demo|licenses)\//.test(path)
  );
}
export async function listFiles(root) {
  const paths = [];
  const caseNames = new Set();
  if ((await lstat(root)).isSymbolicLink())
    throw new Error("Package root must not be a symlink");
  async function visit(directory, prefix) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      if (!safeRelativePath(relative) || caseNames.has(relative.toLowerCase()))
        throw new Error("Unsafe or ambiguous package path");
      caseNames.add(relative.toLowerCase());
      const full = join(directory, entry.name);
      const info = await lstat(full);
      if (info.isSymbolicLink())
        throw new Error("Package symlinks are forbidden");
      if (info.isDirectory()) await visit(full, relative + "/");
      else if (info.isFile()) paths.push(relative);
      else throw new Error("Only regular package files are supported");
    }
  }
  await visit(root, "");
  return paths.sort();
}
export function validateManifest(manifest) {
  const permissions = manifest.permissions;
  if (
    manifest.manifest_version !== 3 ||
    manifest.name !== "PaperBridge" ||
    typeof manifest.version !== "string" ||
    !Array.isArray(permissions) ||
    JSON.stringify([...permissions].sort()) !==
      JSON.stringify(["activeTab", "scripting", "sidePanel"].sort())
  )
    throw new Error("Unexpected production extension manifest");
  const allowed = new Set([
    "manifest_version",
    "name",
    "version",
    "action",
    "commands",
    "permissions",
    "content_security_policy",
    "background",
    "side_panel",
  ]);
  if (Object.keys(manifest).some((key) => !allowed.has(key)))
    throw new Error("Unexpected manifest permissions or capabilities");
  if (
    manifest.content_security_policy?.extension_pages !==
      "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';" ||
    JSON.stringify(manifest.background) !==
      JSON.stringify({ service_worker: "background.js" }) ||
    JSON.stringify(manifest.side_panel) !==
      JSON.stringify({ default_path: "sidepanel.html" })
  )
    throw new Error("Unexpected extension entry points or CSP");
}
export async function createIndex(root, provenance) {
  const files = await listFiles(root);
  requireComplete(files);
  const entries = {};
  for (const path of files) {
    if (path === indexName) continue;
    if (!allowedReleasePath(path)) throw new Error("Unexpected release file");
    entries[path] = sha256(await readFile(join(root, path)));
  }
  validateManifest(
    JSON.parse(await readFile(join(root, "extension/manifest.json"), "utf8")),
  );
  return { schemaVersion: 1, provenance, files: entries };
}
export async function verifyPackage(root) {
  const files = await listFiles(root);
  requireComplete(files);
  const index = JSON.parse(await readFile(join(root, indexName), "utf8"));
  if (
    index.schemaVersion !== 1 ||
    !index.files ||
    typeof index.files !== "object" ||
    Array.isArray(index.files)
  )
    throw new Error("Invalid checksum index");
  const expected = Object.keys(index.files).sort();
  requireComplete(expected);
  if (
    expected.some(
      (path) =>
        !safeRelativePath(path) ||
        !allowedReleasePath(path) ||
        !/^[a-f0-9]{64}$/.test(index.files[path]),
    )
  )
    throw new Error("Unsafe checksum entry");
  if (
    JSON.stringify(files.filter((path) => path !== indexName)) !==
    JSON.stringify(expected)
  )
    throw new Error("Package has missing or additional files");
  for (const path of expected)
    if (sha256(await readFile(join(root, path))) !== index.files[path])
      throw new Error(`Checksum mismatch: ${path}`);
  validateManifest(
    JSON.parse(await readFile(join(root, "extension/manifest.json"), "utf8")),
  );
  return { fileCount: expected.length, provenance: index.provenance };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (process.argv.length !== 3)
      throw new Error("Usage: node verify-package.mjs <release-folder>");
    const result = await verifyPackage(resolve(process.argv[2]));
    console.info(
      `Verified ${result.fileCount} files. Checksums detect changes; they are not a publisher signature.`,
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
