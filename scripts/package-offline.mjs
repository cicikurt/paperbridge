import { spawn } from "node:child_process";
import process from "node:process";
import console from "node:console";
import {
  access,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, delimiter } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  createIndex,
  indexName,
  listFiles,
  safeRelativePath,
  sha256,
  verifyPackage,
} from "./verify-offline-package.mjs";
const releaseCopies = [
  [
    "packages/test-fixtures/rules/synthetic-admissions.json",
    "rules/synthetic-admissions.json",
  ],
  ["docs/OFFLINE-QUICKSTART.md", "README.md"],
  ["team-doc/M4/OFFLINE-PACKAGE.md", "docs/OFFLINE-PACKAGE.md"],
  ["LICENSE", "LICENSE"],
  ["scripts/serve-offline-demo.mjs", "serve-demo.mjs"],
  ["scripts/verify-offline-package.mjs", "verify-package.mjs"],
  ["vendor/ocr/THIRD-PARTY-NOTICES", "licenses/THIRD-PARTY-NOTICES"],
  ["vendor/ocr/NOTICE-SOURCES.json", "licenses/NOTICE-SOURCES.json"],
  ["vendor/ocr/TESSDATA-LICENSE", "licenses/TESSDATA-LICENSE"],
  [
    "apps/extension/public/PDF-THIRD-PARTY-NOTICES.txt",
    "licenses/PDF-THIRD-PARTY-NOTICES.txt",
  ],
];

export function sanitizeBuildEnv(input) {
  const allowed = new Set([
    "PATH",
    "PATHEXT",
    "SYSTEMROOT",
    "WINDIR",
    "COMSPEC",
    "TEMP",
    "TMP",
    "TMPDIR",
    "HOME",
    "USERPROFILE",
    "LOCALAPPDATA",
    "APPDATA",
    "PNPM_HOME",
  ]);
  const result = {};
  for (const [key, value] of Object.entries(input))
    if (allowed.has(key.toUpperCase()) && value !== undefined)
      result[key] = value;
  return {
    ...result,
    CI: "true",
    COREPACK_ENABLE_NETWORK: "0",
    COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
    npm_config_update_notifier: "false",
    npm_config_manage_package_manager_versions: "false",
    npm_config_ignore_pnpmfile: "true",
  };
}
function command(executable, args, cwd, env, capture = false) {
  return new Promise((accept, reject) => {
    const child = spawn(executable, args, {
      cwd,
      env,
      shell: false,
      windowsHide: true,
      stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
    });
    let output = "";
    if (capture) {
      child.stdout.on("data", (data) => {
        output += data;
      });
      child.stderr.on("data", () => {});
    }
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0
        ? accept(output.trim())
        : reject(
            new Error(`Required command failed: ${executable} (exit ${code})`),
          ),
    );
  });
}
async function pnpmCli(env) {
  const path =
    Object.entries(env).find(([key]) => key.toUpperCase() === "PATH")?.[1] ??
    "";
  for (const directory of path.split(delimiter)) {
    for (const name of process.platform === "win32" ? ["pnpm.cmd"] : ["pnpm"]) {
      const wrapper = join(directory, name);
      try {
        const text = await readFile(wrapper, "utf8");
        if (process.platform !== "win32") return wrapper;
        const candidate = text.match(/"([^"\r\n]*pnpm\.(?:c|m)?js)"/i)?.[1];
        if (!candidate) continue;
        const expanded = candidate.replace(/%~dp0/gi, dirname(wrapper) + "/");
        if (expanded.includes("%")) continue;
        const cli = resolve(dirname(wrapper), expanded);
        await access(cli);
        return cli;
      } catch {
        /* Try the next installed launcher; never install a package manager. */
      }
    }
  }
  throw new Error(
    "Installed pnpm JavaScript CLI was not found; no download attempted.",
  );
}
async function copyTree(source, target) {
  for (const file of await listFiles(source)) {
    const output = join(target, file);
    await mkdir(dirname(output), { recursive: true });
    await copyFile(join(source, file), output);
  }
}
export async function packageOffline(root, commit, options = {}) {
  const env = sanitizeBuildEnv(process.env);
  if (options.offlineDeps) env.npm_config_offline = "true";
  if (
    await command(
      "git",
      ["status", "--porcelain", "--untracked-files=no"],
      root,
      env,
      true,
    )
  )
    throw new Error("Tracked checkout must be clean before packaging.");
  const sourceCommit =
    commit ?? (await command("git", ["rev-parse", "HEAD"], root, env, true));
  if (!/^[a-f0-9]{40}$/.test(sourceCommit))
    throw new Error("Commit must be a full SHA-1 commit ID.");
  const entries = (
    await command("git", ["ls-tree", "-rz", sourceCommit], root, env, true)
  )
    .split("\0")
    .filter(Boolean);
  for (const entry of entries) {
    const match = /^(\d+) blob [a-f0-9]+\t([\s\S]+)$/.exec(entry);
    if (
      !match ||
      !["100644", "100755"].includes(match[1]) ||
      !safeRelativePath(match[2])
    )
      throw new Error(
        "Source tree contains a symlink, submodule or unsafe path.",
      );
    const name = match[2].split("/").at(-1);
    if (
      (name.startsWith(".env") && !name.endsWith(".example")) ||
      /(^|\/)(secrets|\.secrets)(\/|$)/i.test(match[2]) ||
      /\.(pem|p12|pfx|key)$/i.test(name)
    )
      throw new Error(
        "Tracked private configuration is forbidden in release source.",
      );
  }
  const releases = join(root, "tmp/releases");
  await mkdir(releases, { recursive: true });
  const final = join(releases, sourceCommit);
  try {
    await lstat(final);
    throw new Error(
      "Release directory already exists; verify it instead of overwriting.",
    );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const work = await mkdtemp(join(tmpdir(), "paperbridge-release-source-"));
  const source = join(work, "source");
  await mkdir(source);
  const archive = join(work, "source.tar");
  await command(
    "git",
    ["archive", "--format=tar", `--output=${archive}`, sourceCommit],
    root,
    env,
  );
  await command("tar", ["-xf", archive, "-C", source], root, env);
  for (const file of [
    ...releaseCopies.map(([from]) => from),
    "scripts/collect-release-licenses.mjs",
    "package.json",
    "pnpm-lock.yaml",
    "vendor/ocr/eng.traineddata",
  ]) {
    const info = await lstat(join(source, file)).catch(() => {
      throw new Error(`Required committed source file is missing: ${file}`);
    });
    if (!info.isFile() || info.isSymbolicLink())
      throw new Error(`Invalid source file: ${file}`);
  }
  const cli = await pnpmCli(env);
  const emptyConfig = join(work, "empty.npmrc");
  await writeFile(emptyConfig, "");
  env.NPM_CONFIG_USERCONFIG = emptyConfig;
  env.NPM_CONFIG_GLOBALCONFIG = emptyConfig;
  const pnpm = (args, cwd = source, capture = false) =>
    command(process.execPath, [cli, ...args], cwd, env, capture);
  const pnpmVersion = await pnpm(["--version"], source, true);
  const store = await pnpm(["store", "path"], source, true);
  // Do not load user-level npmrc credentials or hooks while installing/building.
  const pkg = JSON.parse(await readFile(join(source, "package.json"), "utf8"));
  if (pkg.packageManager !== `pnpm@${pnpmVersion}`)
    throw new Error(
      "Installed pnpm does not match the pinned package manager.",
    );
  const lockHash = sha256(await readFile(join(source, "pnpm-lock.yaml")));
  await pnpm([
    "install",
    ...(options.offlineDeps ? ["--offline"] : []),
    "--frozen-lockfile",
    "--ignore-scripts",
    "--ignore-pnpmfile",
    "--store-dir",
    store,
  ]);
  env.NODE_ENV = "production";
  await pnpm([
    "--filter",
    "@paperbridge/extension",
    "exec",
    "wxt",
    "build",
    "-b",
    "chrome",
    "--mv3",
    "--mode",
    "offline",
  ]);
  await pnpm(["build:demo"]);
  if (sha256(await readFile(join(source, "pnpm-lock.yaml"))) !== lockHash)
    throw new Error("Build changed the lockfile.");
  const stage = await mkdtemp(join(releases, `.staging-${sourceCommit}-`));
  await copyTree(
    join(source, "apps/extension/.output/chrome-mv3-offline"),
    join(stage, "extension"),
  );
  await copyTree(join(source, "apps/demo-forms/dist"), join(stage, "demo"));
  for (const [from, to] of releaseCopies) {
    await mkdir(dirname(join(stage, to)), { recursive: true });
    await copyFile(join(source, from), join(stage, to));
  }
  // Run the committed collector from the isolated source, not the working copy.
  const { collectReleaseLicenses } = await import(
    pathToFileURL(join(source, "scripts/collect-release-licenses.mjs")).href
  );
  await collectReleaseLicenses(source, stage);
  const provenance = {
    sourceCommit,
    lockfileSha256: lockHash,
    node: process.version,
    pnpm: pnpmVersion,
    platform: process.platform,
    arch: process.arch,
    dependencyInstall: `${options.offlineDeps ? "offline cache only" : "registry dependencies permitted"}; frozen lockfile; install scripts disabled`,
    build:
      "isolated git archive; production; checksummed output, not a byte-reproducibility claim",
    models: "bundled English OCR retained; no Gemini or other model downloaded",
  };
  await writeFile(
    join(stage, indexName),
    JSON.stringify(await createIndex(stage, provenance), null, 2) + "\n",
  );
  await verifyPackage(stage);
  await rename(stage, final);
  return { directory: final, sourceCommit, workDirectory: work };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const args = process.argv.slice(2);
    const offlineDeps = args.includes("--offline-deps");
    const remaining = args.filter((arg) => arg !== "--offline-deps");
    if (
      args.filter((arg) => arg === "--offline-deps").length > 1 ||
      (remaining.length &&
        (remaining.length !== 2 || remaining[0] !== "--commit"))
    )
      throw new Error(
        "Usage: node scripts/package-offline.mjs [--offline-deps] [--commit <full-commit-id>]",
      );
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    console.info(
      JSON.stringify(
        await packageOffline(root, remaining[1], { offlineDeps }),
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
