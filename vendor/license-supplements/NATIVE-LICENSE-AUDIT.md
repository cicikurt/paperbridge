# Native build dependency license evidence

Audit date: 2026-11-19. This is an evidence inventory, not a claim that all native transitive obligations are satisfied. No model or native toolchain was downloaded or executed for this audit.

## Distribution boundary

The offline packager copies the built Chrome extension and demo plus selected documents/notices. It does not copy node_modules. A recursive inspection of existing package `e811249a1e3b20b07fa208172754ce4cce108221` found 54 files and **no .node, .dll, .exe, .so, .dylib, icudtl.dat or node_modules path**. Its SHA256SUMS.json digest and this observation are saved in the evidence index. Thus the two installed Windows native packages below are build/install dependency evidence, not proof that their native binaries are shipped to Chrome users. Future packages must be checked again. Browser JavaScript/WASM third-party notices are a separate review.

## Fixed source chain

- `@napi-rs/canvas-win32-x64-msvc@1.1.1`: official npm provenance contents identify `Brooooooklyn/canvas@4627c0f8ddec93d8b25f2e24e6d7055a23b92691`; provenance subject SHA512 matches the npm registry tarball integrity. The exact native package manifest also identifies 1.1.1. Contents and digest were checked over official HTTPS; this is not independent Sigstore verification.
- `@rolldown/binding-win32-x64-msvc@1.2.19`: official npm provenance contents identify `rolldown/rolldown@b9c75ddc8bd50f2c1a4c7be0b548bdab5cba85ab` and match the registry integrity. The fixed publish workflow generates platform packages. The existing supplement index preserves project LICENSE and THIRD-PARTY-LICENSE. The same signature-verification limitation applies.

## Additional evidence collected

All retrieved bytes are preserved under `vendor/license-supplements/native-audit/`; `evidence-index.json` records each fixed URL and SHA256. The 18 license/COPYING/PATENTS/FTL/GPL/README.ijg notice files (including Skia LICENSE) are also combined, preserving original bytes plus source URL/hash/length per section, in `vendor/license-supplements/canvas-1.1.1-SKIA-NOTICES.txt`. The exact canvas entry in the release collector supplement index references this combined file, so future collected releases include these notices. Lockfiles, source code, SBOM and DEPS remain research evidence only; they are excluded from the notice bundle. Source files are saved as inert .txt evidence and were not executed.

Canvas's fixed source gitlink pins Google Skia to `b94213a11b3a2edadfae89f0c57a7f4ab72772c9`. Saved Skia LICENSE and DEPS, canvas Cargo.lock, SBOM generator and GN build-argument source. The exact installed canvas SBOM has 138 components and no embedded license.text. Its binary component SHA256 matches the installed `skia.win32-x64-msvc.node`. All 12 skia-vendored component commits match the saved Skia DEPS, rather than a current release guess.

Full fixed-version primary notice files were obtained for:

| Component | Preserved files |
| --- | --- |
| Skia | LICENSE |
| expat | COPYING |
| FreeType | LICENSE.TXT, docs/FTL.TXT, docs/GPLv2.TXT (preserve both alternatives; no license choice inferred) |
| Brotli | LICENSE |
| HarfBuzz | COPYING |
| ICU | LICENSE |
| JPEG XL | LICENSE, PATENTS |
| Highway | LICENSE |
| libjpeg-turbo | LICENSE.md and README.ijg (do not reduce the combined terms to MIT/BSD shorthand) |
| libpng | LICENSE |
| libwebp | COPYING, PATENTS |
| Wuffs | LICENSE |
| zlib | LICENSE |

Each source URL contains the exact component commit from SBOM/DEPS. This improves available notice evidence; it does not prove that these root files capture every per-file/subdirectory exception. HarfBuzz COPYING explicitly points to additional COPYING files in subdirectories. Apache NOTICE/copyright files and nested library obligations still need a linked-file-aware inventory.

Rolldown's exact Cargo.lock and workspace Cargo.toml were also preserved. There are 415 lockfile packages, 361 from a registry; canvas has 125 lockfile packages, 123 from a registry. A lockfile includes build/dev/platform alternatives and cannot by itself prove which objects were statically linked. The canvas generator enumerates Cargo.lock wholesale, with best-effort cargo metadata for license identifiers; its flat dependency inventory is not a linker map and not permission text.

## Remaining work and release decision

1. If redistributing either native binary, obtain platform/feature-resolved build metadata or linker evidence, then retrieve exact crate archives using the Cargo.lock registry checksums and retain applicable full license/notice files. Git dependencies require their locked revisions. Do not substitute current upstream licenses.
2. Complete per-file/nested notice review for the actually linked Skia/ICU/C++ and Rust components, including data files. Root project license plus SPDX identifiers alone is insufficient evidence.
3. Preserve the current collector reviewLimitations for both native packages. The new evidence does not justify marking either review complete. `missingAnyLicenseEvidence` measures missing collected text, not comprehensive legal coverage.
4. Keep tr46 0.0.3's separate historical-notice source limitation visible; its new evidence and byte reconstruction are documented in TR46-LICENSE.md.

Verification performed: saved-file hashes independently recomputed (25 evidence files), canvas installed binary hash bound to SBOM, all 12 vendored revisions matched against fixed Skia DEPS, existing offline package checked for native artifacts. No native build, binary linkage audit, Sigstore verification or legal opinion is claimed.
