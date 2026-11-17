# Bundled English OCR assets

This is an independent local Tesseract OCR path for printed English PNG/JPEG
images. It is not Firebase model inference and does not complete PB-005.

- `eng.traineddata`: `tesseract-ocr/tessdata_fast`, commit
  `87416418657359cb625c412a48b6e1d6d41c29bd`, Apache-2.0.
- Source: https://github.com/tesseract-ocr/tessdata_fast/blob/87416418657359cb625c412a48b6e1d6d41c29bd/eng.traineddata
- SHA-256: `7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2`.
- Original model license is retained in `TESSDATA-LICENSE`.

Builds copy the exact pinned `tesseract.js` 7.0.0 worker and
`tesseract.js-core` 7.0.0 non-SIMD LSTM JavaScript/WASM bundle from npm,
including their Apache-2.0 license files. `scripts/prepare-ocr-assets.mjs`
verifies SHA-256 hashes for all three executable/model assets before copying.
The core also contains dependencies with other licenses (Leptonica, libjpeg,
giflib, libpng, libtiff, libwebp, zlib and OpenLibm). Their upstream notices,
plus Tesseract notices, are retained in `THIRD-PARTY-NOTICES`; pinned source
commits and checksums are recorded in `NOTICE-SOURCES.json`. Both files are
included in the extension package. These components are not all Apache-2.0.
The explicit single non-SIMD core trades speed for a smaller, predictable
package and compatibility. No runtime CDN fetch or language download occurs.
The package manager's optional donation-message postinstall is disabled.

The OCR assets total approximately 8.1 MB uncompressed (model 4,113,088 bytes,
core 3,896,484 bytes, worker 111,307 bytes, plus licenses). Model data is not
written to IndexedDB; each OCR run uses an isolated worker tree, terminated
on completion, cancellation or timeout.

The extension CSP permits `wasm-unsafe-eval` for the bundled WebAssembly.
It does not permit JavaScript `unsafe-eval`, remote scripts or new host access.
See https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy.

Input limits are 5 MiB, 4 million decoded pixels, 4,096 pixels per edge,
one running image and a 60-second deadline. These bound work, not a guaranteed
process-memory ceiling. Scanned PDFs, handwriting and languages other than
English are not claimed as supported. OCR scores are not correctness proofs;
facts require explicit human review and confirmation.
