import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { TextDecoder } from "node:util";

const licenseName = /^(LICENSE|LICENCE|COPYING|NOTICE)/i;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const scope =
  "Installed pnpm packages, including development/build tools: a conservative superset, not an exact list of code bundled at runtime. Root license files only. This inventory is not a completed license audit.";

async function realDirectory(path) {
  const stat = await lstat(path);
  if (stat.isSymbolicLink() || !stat.isDirectory())
    throw new Error("License collection requires real directories, not links.");
}

/** outputDir is the release root; only its licenses/ inventory files are written. */
export async function collectReleaseLicenses(sourceRoot, outputDir) {
  const source = resolve(sourceRoot);
  const modules = join(source, "node_modules");
  const store = join(modules, ".pnpm");
  await realDirectory(source);
  await realDirectory(modules);
  await realDirectory(store);
  const sourcePath = (path) => {
    const name = relative(source, path);
    if (!name || name.startsWith(`..${sep}`) || name === "..")
      throw new Error("License source escaped the source directory.");
    return name.split(sep).join("/");
  };
  const packages = [];
  const sections = [];
  const skippedLinks = new Set();

  async function visitPackage(root) {
    const manifestPath = join(root, "package.json");
    let manifestStat;
    try {
      manifestStat = await lstat(manifestPath);
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    if (manifestStat.isSymbolicLink()) {
      skippedLinks.add(sourcePath(manifestPath));
      return;
    }
    if (!manifestStat.isFile()) return;
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (
      typeof manifest.name !== "string" ||
      typeof manifest.version !== "string"
    )
      throw new Error(`Missing package identity: ${sourcePath(manifestPath)}`);
    const record = {
      name: manifest.name,
      version: manifest.version,
      declaredLicense: manifest.license ?? manifest.licenses ?? null,
      packageJson: sourcePath(manifestPath),
      licenseFiles: [],
    };
    const entries = (await readdir(root, { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name, "en"),
    );
    for (const entry of entries) {
      if (!licenseName.test(entry.name)) continue;
      const path = join(root, entry.name);
      // Never follow a package's links or recurse into subfolders/dist/node_modules.
      if (entry.isSymbolicLink()) {
        skippedLinks.add(sourcePath(path));
        continue;
      }
      if (!entry.isFile()) continue;
      const bytes = await readFile(path);
      let text;
      try {
        text = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(bytes);
      } catch {
        throw new Error(
          `License is not UTF-8; manual handling required: ${sourcePath(path)}`,
        );
      }
      const origin = sourcePath(path);
      record.licenseFiles.push({
        source: origin,
        sha256: digest(bytes),
        bytes: bytes.length,
      });
      sections.push({
        name: manifest.name,
        version: manifest.version,
        origin,
        text,
      });
    }
    packages.push(record);
  }

  const stores = (await readdir(store, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name, "en"),
  );
  for (const entry of stores) {
    const installation = join(store, entry.name);
    if (entry.isSymbolicLink()) {
      skippedLinks.add(sourcePath(installation));
      continue;
    }
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const nestedModules = join(installation, "node_modules");
    let stat;
    try {
      stat = await lstat(nestedModules);
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    if (stat.isSymbolicLink()) {
      skippedLinks.add(sourcePath(nestedModules));
      continue;
    }
    if (!stat.isDirectory()) continue;
    const roots = (await readdir(nestedModules, { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name, "en"),
    );
    for (const candidate of roots) {
      const root = join(nestedModules, candidate.name);
      if (candidate.isSymbolicLink()) {
        skippedLinks.add(sourcePath(root));
        continue;
      }
      if (!candidate.isDirectory() || candidate.name.startsWith(".")) continue;
      if (candidate.name.startsWith("@")) {
        for (const scoped of (
          await readdir(root, { withFileTypes: true })
        ).sort((a, b) => a.name.localeCompare(b.name, "en"))) {
          const packageRoot = join(root, scoped.name);
          if (scoped.isSymbolicLink()) {
            skippedLinks.add(sourcePath(packageRoot));
            continue;
          }
          if (scoped.isDirectory()) await visitPackage(packageRoot);
        }
      } else await visitPackage(root);
    }
  }
  if (!packages.length)
    throw new Error("No installed pnpm package roots found.");
  packages.sort((a, b) => a.packageJson.localeCompare(b.packageJson, "en"));
  sections.sort((a, b) => a.origin.localeCompare(b.origin, "en"));
  const missing = packages
    .filter((pkg) => !pkg.licenseFiles.length)
    .map(({ name, version, declaredLicense, packageJson }) => ({
      name,
      version,
      declaredLicense,
      packageJson,
    }));
  const inventory = {
    schemaVersion: 1,
    scope,
    packages,
    missingRootLicenseFiles: missing,
    skippedSymlinkCount: skippedLinks.size,
    notes: [
      "Workspace links and dependency symlinks are excluded; actual pnpm store roots are scanned once per installed directory.",
      "Declared license metadata is recorded without interpreting its legal validity.",
      "Missing root files may require upstream or nested-license review; no permission is inferred from a missing file.",
    ],
  };
  const output = resolve(outputDir);
  await mkdir(output, { recursive: true });
  await realDirectory(output);
  const licenses = join(output, "licenses");
  await mkdir(licenses, { recursive: true });
  await realDirectory(licenses);
  async function write(name, contents) {
    const target = join(licenses, name);
    try {
      const stat = await lstat(target);
      if (stat.isSymbolicLink() || !stat.isFile())
        throw new Error("License output must be a regular file.");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await writeFile(target, contents, "utf8");
  }
  const text = [
    "PaperBridge installed-dependency license inventory",
    scope,
    `Package directories: ${packages.length}; root license files: ${sections.length}; missing root files: ${missing.length}.`,
    "See DEPENDENCIES.json for declarations, relative source paths, hashes and the missing-file list.",
    "",
    ...sections.map(
      ({ name, version, origin, text }) =>
        `===== ${name}@${version} | ${origin} =====\n${text}${text.endsWith("\n") ? "" : "\n"}===== END ${origin} =====\n`,
    ),
    "Missing root license files (not a completed audit):",
    ...missing.map((pkg) => `${pkg.name}@${pkg.version} | ${pkg.packageJson}`),
    "",
  ].join("\n");
  await write("DEPENDENCY-LICENSES.txt", text);
  await write("DEPENDENCIES.json", JSON.stringify(inventory, null, 2) + "\n");
  return {
    packageCount: packages.length,
    licenseFileCount: sections.length,
    missingRootLicenseCount: missing.length,
    skippedSymlinkCount: skippedLinks.size,
  };
}
