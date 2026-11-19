import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { TextDecoder } from "node:util";

const licenseName = /^(LICENSE|LICENCE|COPYING|NOTICE)/i;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const scope =
  "Installed pnpm packages, including development/build tools: a conservative superset, not an exact list of code bundled at runtime. Bounded root/nested license files plus exact-version reviewed supplements. This inventory is not a completed license audit.";
const maximumFileBytes = 2 * 1024 * 1024;
async function licenseBytes(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > maximumFileBytes)
    throw new Error("License evidence must be a bounded regular file.");
  const bytes = await readFile(path);
  if (bytes.length > maximumFileBytes)
    throw new Error("License evidence size limit exceeded.");
  return bytes;
}
async function readSupplements(source) {
  const directory = join(source, "vendor/license-supplements");
  const path = join(directory, "index.json");
  try {
    await lstat(path);
  } catch (error) {
    if (error.code === "ENOENT") return new Map();
    throw error;
  }
  await realDirectory(join(source, "vendor"));
  await realDirectory(directory);
  const index = JSON.parse((await licenseBytes(path)).toString("utf8"));
  if (
    index.schemaVersion !== 1 ||
    !Array.isArray(index.entries) ||
    index.entries.length > 500
  )
    throw new Error("Invalid license supplement index.");
  const result = new Map();
  for (const entry of index.entries) {
    if (
      typeof entry.name !== "string" ||
      typeof entry.version !== "string" ||
      typeof entry.declaredLicense !== "string" ||
      !Array.isArray(entry.files) ||
      !entry.files.length ||
      entry.files.length > 10
    )
      throw new Error("Invalid supplement package identity.");
    const key = `${entry.name}@${entry.version}`;
    if (result.has(key))
      throw new Error("Duplicate supplement package identity.");
    const files = [];
    for (const file of entry.files) {
      if (
        !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(file.path) ||
        !/^[a-f0-9]{64}$/.test(file.sha256) ||
        typeof file.sourceUrl !== "string" ||
        !file.sourceUrl.startsWith("https://") ||
        typeof file.evidence !== "string" ||
        !file.evidence.trim()
      )
        throw new Error("Invalid supplement evidence.");
      const bytes = await licenseBytes(join(directory, file.path));
      if (digest(bytes) !== file.sha256)
        throw new Error("License supplement hash mismatch.");
      files.push({
        ...file,
        bytes,
        origin: `vendor/license-supplements/${file.path}`,
      });
    }
    result.set(key, { ...entry, files });
  }
  return result;
}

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
  const supplements = await readSupplements(source);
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
      rootLicenseFileCount: 0,
      nestedScanLimitReached: false,
    };
    let visitedEntries = 0;
    let totalBytes = 0;
    async function addEvidence(bytes, origin, evidenceKind, extra = {}) {
      totalBytes += bytes.length;
      if (totalBytes > 8 * maximumFileBytes)
        throw new Error("Package license evidence exceeds byte budget.");
      let text;
      try {
        text = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(bytes);
      } catch {
        throw new Error(
          `License is not UTF-8; manual handling required: ${origin}`,
        );
      }
      record.licenseFiles.push({
        source: origin,
        sha256: digest(bytes),
        bytes: bytes.length,
        evidenceKind,
        ...extra,
      });
      sections.push({
        name: manifest.name,
        version: manifest.version,
        origin,
        text,
      });
    }
    async function visit(directory, depth) {
      for (const entry of (
        await readdir(directory, { withFileTypes: true })
      ).sort((a, b) => a.name.localeCompare(b.name, "en"))) {
        if (++visitedEntries > 5000) {
          record.nestedScanLimitReached = true;
          return;
        }
        const path = join(directory, entry.name);
        if (entry.isSymbolicLink()) {
          skippedLinks.add(sourcePath(path));
          continue;
        }
        if (entry.isDirectory()) {
          if (entry.name === "node_modules" || entry.name.startsWith("."))
            continue;
          if (depth >= 4) {
            record.nestedScanLimitReached = true;
            continue;
          }
          await visit(path, depth + 1);
        } else if (entry.isFile() && licenseName.test(entry.name)) {
          await addEvidence(
            await licenseBytes(path),
            sourcePath(path),
            depth === 0 ? "installed-root" : "installed-nested",
          );
          if (depth === 0) record.rootLicenseFileCount++;
        }
      }
    }
    await visit(root, 0);
    const supplement = supplements.get(`${manifest.name}@${manifest.version}`);
    if (supplement) {
      if (manifest.license !== supplement.declaredLicense)
        throw new Error(
          "Supplement declared license does not match installed package.",
        );
      if (supplement.reviewLimitations !== undefined) {
        if (
          !Array.isArray(supplement.reviewLimitations) ||
          supplement.reviewLimitations.length > 10 ||
          supplement.reviewLimitations.some(
            (text) =>
              typeof text !== "string" || !text.trim() || text.length > 2000,
          )
        )
          throw new Error("Invalid license review limitations.");
        record.licenseReviewLimitations = supplement.reviewLimitations;
      }
      for (const file of supplement.files) {
        if (file.installedSource) {
          const bound = file.installedSource;
          if (
            !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(bound.path) ||
            !/^[a-f0-9]{64}$/.test(bound.sha256)
          )
            throw new Error("Invalid installed-source license binding.");
          if (
            digest(await licenseBytes(join(root, bound.path))) !== bound.sha256
          )
            throw new Error("Installed-source license evidence hash mismatch.");
        }
        await addEvidence(file.bytes, file.origin, "reviewed-supplement", {
          sourceUrl: file.sourceUrl,
          evidence: file.evidence,
          ...(file.installedSource
            ? { installedSource: file.installedSource }
            : {}),
          ...(file.upstreamCommit
            ? { upstreamCommit: file.upstreamCommit }
            : {}),
        });
      }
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
  const describeMissing = (items) =>
    items.map(({ name, version, declaredLicense, packageJson }) => ({
      name,
      version,
      declaredLicense,
      packageJson,
    }));
  const missing = describeMissing(
    packages.filter((pkg) => !pkg.rootLicenseFileCount),
  );
  const missingAny = describeMissing(
    packages.filter((pkg) => !pkg.licenseFiles.length),
  );
  const inventory = {
    schemaVersion: 2,
    scope,
    packages,
    missingRootLicenseFiles: missing,
    missingAnyLicenseEvidence: missingAny,
    packagesWithReviewLimitations: packages
      .filter((pkg) => pkg.licenseReviewLimitations?.length)
      .map(({ name, version, licenseReviewLimitations }) => ({
        name,
        version,
        limitations: licenseReviewLimitations,
      })),
    skippedSymlinkCount: skippedLinks.size,
    notes: [
      "Workspace links and dependency symlinks are excluded; actual pnpm store roots are scanned once per installed directory.",
      "Declared license metadata is recorded without interpreting its legal validity.",
      "missingRootLicenseFiles preserves the original root-only gap list; missingAnyLicenseEvidence lists packages with no collected root, nested or reviewed supplemental text.",
      "Nested files may concern only bundled subcomponents; collected text is evidence, not a declaration that all obligations are satisfied. Scan limits are marked per package.",
      "Supplements are applied only to the exact package name, version and declared license; all supplemental bytes are hash checked. No permission is inferred from missing evidence.",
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
    `Package directories: ${packages.length}; collected license texts: ${sections.length}; missing root files: ${missing.length}; missing any evidence: ${missingAny.length}.`,
    "See DEPENDENCIES.json for declarations, relative source paths, hashes and the missing-file list.",
    "",
    ...sections.map(
      ({ name, version, origin, text }) =>
        `===== ${name}@${version} | ${origin} =====\n${text}${text.endsWith("\n") ? "" : "\n"}===== END ${origin} =====\n`,
    ),
    "Missing any license evidence (not a completed audit):",
    ...missingAny.map(
      (pkg) => `${pkg.name}@${pkg.version} | ${pkg.packageJson}`,
    ),
    "Known incomplete license reviews (collected evidence is not complete coverage):",
    ...packages
      .filter((pkg) => pkg.licenseReviewLimitations?.length)
      .map(
        (pkg) =>
          `${pkg.name}@${pkg.version}: ${pkg.licenseReviewLimitations.join(" ")}`,
      ),
    "",
  ].join("\n");
  await write("DEPENDENCY-LICENSES.txt", text);
  await write("DEPENDENCIES.json", JSON.stringify(inventory, null, 2) + "\n");
  return {
    packageCount: packages.length,
    licenseFileCount: sections.length,
    missingRootLicenseCount: missing.length,
    missingAnyLicenseEvidenceCount: missingAny.length,
    skippedSymlinkCount: skippedLinks.size,
  };
}
