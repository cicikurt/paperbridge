# tr46 0.0.3: historical license and data provenance

Investigation date: 2026-11-19. No dependency versions or application behavior changed.

## Publisher's MIT notice

[Exact npm version metadata](https://registry.npmjs.org/tr46/0.0.3) identifies release gitHead `a8009f9ce80ff5dbe71dd71e203afe4e4c878d28`. The release tree declares MIT but omitted its license file. The author's [immediate child commit](https://github.com/jsdom/tr46/commit/3a6f29721e7063b9ffd421e461a54beae6170001), titled `Add MIT license`, adds **only LICENSE.md** and retains package version 0.0.3. This is the author's notice for an otherwise unchanged source tree, not a license copied from today's latest version. It resolves [the original missing-license issue](https://github.com/jsdom/tr46/issues/4).

The complete original text is retained in `vendor/license-supplements/tr46-0.0.3-successor-LICENSE.txt` (copyright 2016 Sebastian Mayr).

- Source: https://raw.githubusercontent.com/jsdom/tr46/3a6f29721e7063b9ffd421e461a54beae6170001/LICENSE.md
- SHA256: `eeed1ca176eebad5c73870e233cfff03981fecd319c969475dfa3633036c336b`
- Installed `index.js` SHA256: `8194f9425ce9ab06ea9aebcd64a85ec064d95d61bb349f8f1c98762ad256638e`

## Unicode data is version 8.0.0, proven by reconstruction

The [published generator](https://raw.githubusercontent.com/Sebmaster/tr46.js/a8009f9ce80ff5dbe71dd71e203afe4e4c878d28/scripts/generateMappingTable.js) fetched an unversioned `latest` URL. Its exact version cannot be inferred from that URL alone. Reproducing its comment removal, range parsing, code point parsing and JSON serialization against the [official Unicode 8.0.0 table](https://www.unicode.org/Public/idna/8.0.0/IdnaMappingTable.txt) produces a **byte-for-byte match** with the installed published table:

| Artifact | SHA256 |
| --- | --- |
| Original `IdnaMappingTable-8.0.0.txt`, dated 2015-05-02 | `5e9f5929130b713e698162ac5b60a99ccfb831606686b1c50777cd920b55dee2` |
| Installed and reconstructed `lib/mappingTable.json` | `b6b39724dca9011113a08d9d6910204062b58169e98952acdfbd19bf2c31bbff` |

Result: 8,179 rows, 260,049 JSON bytes. The archived table carries copyright 1991–2015 Unicode, Inc. and links to Unicode terms of use.

The complete **contemporaneous** Unicode Data Files and Software notice is preserved in [unicode-org/icu release-56-1, fixed commit 24c90c0693a0ba7aea00986c34676b55f766cfac](https://raw.githubusercontent.com/unicode-org/icu/24c90c0693a0ba7aea00986c34676b55f766cfac/icu4c/license.html), section 1. Its copyright dates match the original table. This is an official historical distribution's preserved notice, not a fetched 2026 copyright page and not a claim that ICU's separate IBM license applies to tr46.

`vendor/license-supplements/tr46-0.0.3-Unicode-2015-NOTICE.txt` includes that complete section, removes only HTML hyperlink markup, and adds the source plus an explicit modification notice explaining the upstream text-to-JSON transformation. It does not present Sebastian Mayr's MIT license as licensing Unicode's data.

- Original archived HTML SHA256: `a4fd81c0bb0aee44d90376562f53c62d17ce252b93190251d172ec837ee5c6c8`
- Supplement text SHA256: `1f230eaa330ba1a169cfd3abdf038f8b967ee2885856c63232b5a8888c7beb08`

## Reproduce

Download the **versioned** Unicode table above to a local file (the verifier performs no network access). Run:

```powershell
node vendor/license-supplements/tr46-verify-mapping.mjs tmp/tr46-idna-8.0.0.txt node_modules/.pnpm/tr46@0.0.3/node_modules/tr46/lib/mappingTable.json
```

The verifier pins both input hashes, limits input size, and checks complete output bytes, not a few representative rows. Wrong source or mapping bytes fail. This checks historical data identity; it is not a signature verification or a blanket license-compliance opinion.

## Collector integration

The integrated index has an exact `name: tr46`, `version: 0.0.3`, `declaredLicense: MIT` supplement entry with the two TXT files and hashes above. For the MIT file use upstreamCommit `3a6f29721e7063b9ffd421e461a54beae6170001`, its raw source URL, and evidence describing the license-only direct successor. For the Unicode file use upstreamCommit `24c90c0693a0ba7aea00986c34676b55f766cfac`, its historical ICU raw source URL, and evidence describing section extraction and the byte-reconstructed Unicode 8 source. The collector's root-level `installedSource` can bind `index.js` to the hash above; the nested mapping is separately verified by the script.

Retain a review limitation stating that Unicode notice evidence is preserved in the contemporaneous official ICU distribution rather than a captured historical unicode.org terms page. Include both notices in the release's combined license text and inventory. Missing collected text can then become zero without claiming every native/transitive license obligation is complete. The root integration now includes both files and binds the exact installed index.js hash; the historical-notice limitation remains visible in generated JSON/TXT.

## Why not upgrade or suppress this dependency

`pnpm why tr46 -r` identifies `tesseract.js@7.0.0 -> node-fetch@2.7.0 -> whatwg-url@5.0.0 -> tr46@0.0.3`. The separate jsdom development chain uses tr46 7.0.0. Tesseract's node-specific paths import node-fetch as a CommonJS fallback; browser mappings use different worker modules. Forcing node-fetch 3 changes CommonJS/ESM compatibility, and forcing a current tr46 changes URL behavior. Neither is justified solely to suppress a license inventory gap. The installed-dependency inventory is deliberately a superset, so this entry should not simply be removed because the feature uses browser workers. A future dependency cleanup needs its own compatibility and bundle-graph tests.
