# Exact-version license evidence

These files supplement omitted license texts in installed npm packages. They do not change the packages' license declarations or establish that every redistribution obligation is satisfied.

`index.json` maps an exact package name, version and declared license to complete license text, a SHA256 digest, source URL and version evidence. The collector rejects modified text and a mismatched declared license; a different package version receives no supplement.

For Firebase, the exact-version npm registry metadata records each publication's `gitHead` in the official `firebase/firebase-js-sdk` repository. The LICENSE files at those commits explicitly apply Apache-2.0 to source except the protobuf library, licensed BSD-3-Clause. Both full texts and the exception statement are retained. Different Firebase publication commits remain separately recorded; this is not a generic Apache license assigned to arbitrary dependencies.

For `wxt@0.21.5` and `@wxt-dev/storage@1.3.0`, the official `wxt-v0.21.5` release resolves to `e690f91730aa679a58fba905f30f8ca80ea4f490`. The respective `packages/wxt/package.json` and `packages/storage/package.json` at that commit match the installed names, versions and MIT declaration. The full repository license is retained.

`@wxt-dev/browser@0.3.7` uses separate evidence, because the browser package in the WXT release above is only 0.3.6. Its npm [provenance statement](https://registry.npmjs.org/-/npm/v1/attestations/@wxt-dev%2fbrowser@0.3.7) identifies source commit `f5386b496d28ca66baa1efc5ae6e49f85f5d8d2d`. That commit's [workflow](https://github.com/wxt-dev/wxt/blob/f5386b496d28ca66baa1efc5ae6e49f85f5d8d2d/.github/workflows/update-browser-package.yml) generates, checks and commits the browser package before publishing. Its direct child `8fb1f6d84eb0bb9a6391eb6affb4182e033bdde2` changes the exact package version from 0.3.6 to 0.3.7; the manifest matches the installed name/version/MIT declaration. The complete parent and child LICENSE texts have identical SHA256 hashes. This is an inspected official provenance chain, not a claim of independently verified attestation signatures.

For `@webext-core/isolated-element@3.0.0` and `@webext-core/match-patterns@2.0.0`, exact-version npm metadata supplies the recorded `gitHead`; their package manifests at those commits match the names, versions and MIT declarations. Both complete upstream LICENSE texts retain the author's copyright notice.

The collector separately reports `missingRootLicenseFiles` (the original root-only gaps) and `missingAnyLicenseEvidence` (no root, bounded nested, or reviewed supplement). Nested license text may apply only to a bundled subcomponent; its presence is not a completed package audit. Unresolved native/build dependencies remain explicit. No network access occurs during collection or release construction for these supplements.

## Further exact-package evidence

- `esrecurse@4.3.0`: its entire leading BSD license comment, including the original attribution and disclaimer, extracted without rewriting from installed `esrecurse.js`.
- `imurmurhash@0.1.4`, `pg-types@2.2.0`, and `pgpass@1.0.5`: whole installed READMEs containing complete MIT grants and author notices. The collector additionally checks the original installed file's SHA256 before applying these supplements.
- `@webext-core/fake-browser@2.0.1` and `saxes@6.0.0`: complete LICENSE files from exact npm `gitHead` commits. The saxes text includes its predecessor's ISC notice and the retained historical third-party MIT notice, rather than only its first license paragraph.
- `@humanfs/types@0.15.0`: whole installed README naming the author and explicitly declaring Apache 2.0, plus the official standard Apache 2.0 terms. This is not a claim that a missing `types/LICENSE` exists or that a sibling package's copyright applies.
- `natural-compare@1.4.0` and `abstract-logging@2.0.1`: whole exact-package READMEs retain their author/license links; the complete MIT grants at those expressly linked publisher URLs are recorded as hash-pinned snapshots retrieved on 2026-11-19. The abstract-logging publisher site displays an automatic 2026 copyright year and obscured email. That snapshot is not represented as the historical 2.0.1 copyright notice, and no original dates are invented or replaced.

`tr46@0.0.3` now has historical evidence: the published gitHead's direct successor adds only the author's MIT license while retaining 0.0.3. The original mapping is byte-reconstructed from official Unicode 8.0.0 archived data (8,179 rows). A complete contemporaneous Unicode Data Files notice from the fixed ICU 56.1 source is included with its transformation notice. This historical notice source limitation is retained in the generated inventory; see [the tr46 evidence](TR46-LICENSE.md) and the [mapping verifier](tr46-verify-mapping.mjs). No dependency upgrade or current-license substitution was used.

Native packages now have **partial** evidence, separately marked in `packagesWithReviewLimitations` in the generated inventory:

- `@napi-rs/canvas-win32-x64-msvc@1.1.1`: exact npm provenance subject digest matches the published tarball SHA512, and identifies release commit `4627c0f8ddec93d8b25f2e24e6d7055a23b92691`. The full project LICENSE (including Chromium notices) and emoji-segmenter LICENSE are retained. The installed SBOM lists 138 components with no embedded license text; it does not supply all Skia/ICU/Rust redistribution notices.
- `@rolldown/binding-win32-x64-msvc@1.2.19`: exact npm provenance subject digest matches its tarball SHA512 and identifies `b9c75ddc8bd50f2c1a4c7be0b548bdab5cba85ab`. The full project LICENSE and THIRD-PARTY-LICENSE are retained, including Rollup and esbuild notices. Complete Rust/native transitive notice coverage remains unverified.

These provenance checks inspect official statements and compare digests; they do not independently verify Sigstore signatures. Reducing the no-evidence count must not hide these explicitly unfinished reviews.

The canvas supplement also includes a hash-pinned bundle of 18 complete Skia/component notices from fixed revisions matched against the published SBOM and Skia DEPS. Research source/lock/SBOM files remain separately under native-audit; they are not presented as license text. Complete linked-component and per-file exception review remains open.

The next bounded native follow-up adds five complete canvas nested/component notices (including Microsoft USE and skcms) and 33 complete notice files from 18 exact-version rolldown direct Rust dependencies. Crate archive SHA256 values match the retained Cargo.lock before extraction; original notice bytes and their hashes are retained. See the [native audit](NATIVE-LICENSE-AUDIT.md), the [canvas follow-up](NATIVE-LICENSE-FOLLOWUP.md), and the [Rolldown crate evidence](native-audit/rolldown-crates/README.md). These additions do not remove either native package's reviewLimitations or establish complete transitive/static-link coverage.
