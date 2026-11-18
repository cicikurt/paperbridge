# Exact-version license evidence

These files supplement omitted license texts in installed npm packages. They do not change the packages' license declarations or establish that every redistribution obligation is satisfied.

`index.json` maps an exact package name, version and declared license to complete license text, a SHA256 digest, source URL and version evidence. The collector rejects modified text and a mismatched declared license; a different package version receives no supplement.

For Firebase, the exact-version npm registry metadata records each publication's `gitHead` in the official `firebase/firebase-js-sdk` repository. The LICENSE files at those commits explicitly apply Apache-2.0 to source except the protobuf library, licensed BSD-3-Clause. Both full texts and the exception statement are retained. Different Firebase publication commits remain separately recorded; this is not a generic Apache license assigned to arbitrary dependencies.

For `wxt@0.21.5` and `@wxt-dev/storage@1.3.0`, the official `wxt-v0.21.5` release resolves to `e690f91730aa679a58fba905f30f8ca80ea4f490`. The respective `packages/wxt/package.json` and `packages/storage/package.json` at that commit match the installed names, versions and MIT declaration. The full repository license is retained.

`@wxt-dev/browser@0.3.7` uses separate evidence, because the browser package in the WXT release above is only 0.3.6. Its npm [provenance statement](https://registry.npmjs.org/-/npm/v1/attestations/@wxt-dev%2fbrowser@0.3.7) identifies source commit `f5386b496d28ca66baa1efc5ae6e49f85f5d8d2d`. That commit's [workflow](https://github.com/wxt-dev/wxt/blob/f5386b496d28ca66baa1efc5ae6e49f85f5d8d2d/.github/workflows/update-browser-package.yml) generates, checks and commits the browser package before publishing. Its direct child `8fb1f6d84eb0bb9a6391eb6affb4182e033bdde2` changes the exact package version from 0.3.6 to 0.3.7; the manifest matches the installed name/version/MIT declaration. The complete parent and child LICENSE texts have identical SHA256 hashes. This is an inspected official provenance chain, not a claim of independently verified attestation signatures.

For `@webext-core/isolated-element@3.0.0` and `@webext-core/match-patterns@2.0.0`, exact-version npm metadata supplies the recorded `gitHead`; their package manifests at those commits match the names, versions and MIT declarations. Both complete upstream LICENSE texts retain the author's copyright notice.

The collector separately reports `missingRootLicenseFiles` (the original root-only gaps) and `missingAnyLicenseEvidence` (no root, bounded nested, or reviewed supplement). Nested license text may apply only to a bundled subcomponent; its presence is not a completed package audit. Unresolved native/build dependencies remain explicit. No network access occurs during collection or release construction for these supplements.
