# Canvas native notices: fixed-revision follow-up

Audit date: 2026-11-19. Scope: nested notices in HarfBuzz `9cb1fee51069b206effb4736e443b038d230789d` and Skia `b94213a11b3a2edadfae89f0c57a7f4ab72772c9`, already bound to canvas 1.1.1 by its fixed source gitlink, DEPS and installed SBOM. No current-release substitution or binary rebuild.

## Concrete additional runtime evidence

**HarfBuzz src/ms-use/COPYING:** full Microsoft MIT copyright/permission notice preserved. This is a meaningful supplement to root HarfBuzz's Old MIT notice. The fixed `src/gen-use-table.py` explicitly takes `ms-use/IndicSyllabicCategory-Additional.txt` and `ms-use/IndicPositionalCategory-Additional.txt`. The generated `src/hb-ot-shaper-use-table.hh` records these additional inputs; fixed Skia `third_party/harfbuzz/BUILD.gn` includes this header in its source list. This establishes source-level relevance rather than asserting actual object-file linkage. The generated header also names Unicode 17.0.0 data inputs: this follow-up does not establish a complete Unicode-data license inventory for them.

**Skia modules/skcms/LICENSE:** full Google 2018 BSD notice preserved. Fixed Skia BUILD.gn includes the skcms dependency, and the fixed module BUILD.gn declares its static library. Canvas's previously saved GN argument source also explicitly mentions skcms compilation. Do not lose this component-specific copyright by assuming the root Skia notice is sufficient.

**Skia third_party wrapper notices:** full expat, harfbuzz and wuffs LICENSE files at the same Skia commit preserved. They supplement (do not replace) the exact external component notices already collected. Preserve full texts even if portions overlap earlier collected files.

Integrated release-bundle additions: Microsoft ms-use COPYING, skcms LICENSE, and the three Skia wrapper notices above. Their URLs and byte SHA256 are in `vendor/license-supplements/native-audit/canvas-followup-index.json`. These five full texts are now combined in `vendor/license-supplements/canvas-1.1.1-NESTED-NOTICES.txt` with original URL/hash/length per section. The canvas 1.1.1 entry in the root supplement index references this single bundle, so future collected releases include it. Collector code is unchanged; partial coverage remains explicit.

## Collected but not established as runtime-linked

- HarfBuzz test/COPYING, test/shape/data/aots/COPYING and test/shape/data/text-rendering-tests/COPYING concern test assets; collected separately, not treated as proof those fonts/data ship in Windows canvas.
- Skia third_party/etc1/LICENSE is retained, but the fixed BUILD.gn places etc1.cpp in `test_lib("etc1")`; this is test-side source evidence, not proven canvas runtime content.
- Skia include/third_party/vulkan/LICENSE is retained for optional header coverage; Vulkan branches in BUILD.gn are conditional and this review does not establish they were enabled for the published Windows binary.
- Skia bazel/rbe/gce_linux/LICENSE and modules/canvaskit/npm_build/LICENSE concern tooling or another distribution; no Windows canvas linkage claimed.

Do not concatenate tooling/test notices into a claim that they are all linked components. Keeping them as research evidence preserves future audit options.

## Evidence integrity and remaining boundary

The two fixed recursive GitHub trees both reported truncated=false. Searched names beginning COPYING/LICENSE/NOTICE, preserving all nested matches. The 17 saved files comprise 12 full notice texts plus 5 inert source-evidence files, totaling 246,804 bytes. Each has fixed source URL, revision, original byte length and SHA256; all hashes were recomputed after writing. Source-evidence files were not executed.

This closes identified missing component notices, not the overall native review. Named notice discovery does not enumerate every per-file header, generated data obligation, dependency submodule, feature-specific compiled source or platform artifact. The previously recorded 123 canvas registry lock entries, ICU/data coverage and full static-link Rust/C++ inventory remain outside this narrow follow-up. Keep native reviewLimitations. The prior actual distribution observation still applies: the checked offline Chrome package did not ship these .node binaries; future package contents must be rechecked.
