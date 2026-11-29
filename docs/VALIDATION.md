# Verification

The judging candidate should be validated from its exact Git commit. Record the browser, model and result for each real inference request. The [judge guide](JUDGE-TESTING.md) covers the three separate Chrome paths.

| Area | What to check |
| --- | --- |
| Offline package | Build the archive from a clean commit. Run `node verify-package.mjs .` and load the actual bundle in Chrome. Check source review, approved filling, read-back and undo. The [offline package guide](OFFLINE-PACKAGE.md) also describes the packaged browser test. |
| Chrome Firebase | On a compatible Chrome profile verify `ON_DEVICE` matching against the certificate sample. In a separate configured profile verify the approved public question, the `IN_CLOUD` result and the unchanged unanswered field. Keep each result distinct from unit-test and App Check-only evidence. |
| Android | Use the [Android guide](../apps/android/README.md) and [emulator guide](../apps/android/EMULATOR-WINDOWS.md) for APK installation, local OCR and PDF, task recovery, and opt-in CPU model extraction. Record the device or emulator and whether networking was disabled. |
| Memory Hub | The [Hub guide](../services/memory-hub/README.md) gives the PostgreSQL/HTTPS verification entry and the versioning, authentication and synchronization expectations. |
| iPad preview | Use the [iPad Web App guide](../experiments/ipad-intake/README.md) with its fictional sample. Check source review and that the saved edit leaves the original excerpt visible. |
| Automated checks | GitHub [CI](../.github/workflows/ci.yml) verifies generated contracts, types, tests, builds, lint and workspace dependencies. |

Form matching coverage uses the [fictional coverage page](../apps/demo-forms/coverage.html) and its [browser test](../tests/e2e/coverage.spec.ts). Measurements recorded by commit `d8c1be8` matched 3 of 5 fields, then 4 of 5 on the same page after label adaptation. The test measures this example only.

Historical evidence is available at the [previous validation index](https://github.com/cicikurt/paperbridge/blob/d8c1be8dc421589d60fe25d66ac56ad3be2abaaa/docs/VALIDATION.md). It covers Chrome, Android and Hub checks on earlier revisions. Compare the recorded environment and revision before using it as evidence for a release.
