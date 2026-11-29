# Build and verify the offline release

Use Node.js 24, pnpm 11.25.0, Git and tar. Build from a clean source checkout with the full candidate commit and its Git objects available. From the repository root run:

```sh
pnpm package:offline
```

To choose a specific revision, run `node scripts/package-offline.mjs --commit <full-commit-sha>`. The packager uses a Git archive of that revision, installs locked dependencies and builds the Chrome extension and sample pages. Outputs go to `tmp/releases/<full-commit-sha>/`. The command preserves an existing release directory so it can be verified separately.

`--offline-deps` uses the existing pnpm cache for the build. Ordinary dependencies and package-manager metadata must already be available for that mode.

The generated directory includes the Chrome extension in `extension/`, the practice and certificate pages in `demo/`, scripts for serving and verification, and the English quick start. The English OCR language data and the required third-party notices ship in the bundle. Dependency notices, including exact-version supplements, are generated from the locked install. The inventory records the limits of the reviewed evidence.

From the release directory run `node verify-package.mjs .` to check required files and `SHA256SUMS.json`. Run `node serve-demo.mjs` and use the browser steps in the bundled `README.md`. To run the existing packaged browser verification from a development checkout, set `PB_PACKAGE_DIR` to the extracted release directory and run `pnpm test:offline-package`.

The package uses local rules and OCR. The Chrome model and public cloud scenarios use the separately configured builds documented in the source repository's `docs/JUDGE-TESTING.md`.
