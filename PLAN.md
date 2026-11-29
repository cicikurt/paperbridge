# PaperBridge architecture

PaperBridge uses saved records to suggest form values in Chrome. The user reviews each suggestion and its source, approves writing to the current page, and submits the form on the website.

| Area | Implementation |
| --- | --- |
| [Chrome extension](apps/extension) | WXT, React and Manifest V3. The side panel handles review. A content script reads and writes the active form. The background worker coordinates tasks and local storage. |
| [Sample forms](apps/demo-forms) | Fictional examples for trying and testing browser workflows. The offline package includes prebuilt pages and a local server. |
| [Shared contracts](packages/contracts), [core](packages/core) and [fixtures](packages/test-fixtures) | JSON Schema, generated validators, shared policies and fictional test data. |
| [Android](apps/android/README.md) and [iPad Web App](experiments/ipad-intake/README.md) | Device-local document intake and source review. Android also supports writing reviewed copies of supported PDF forms. |
| [Memory Hub](services/memory-hub/README.md) | Optional HTTPS pairing and synchronization of approved structured records. Original documents stay on the importing device. |

## Chrome data flow

1. Clicking PaperBridge on a form tab grants access to that page. The extension reads fields after the user selects **Check this page**.
2. Candidate values come from eligible local records. Each suggestion carries its source. Unresolved fields remain blank.
3. Before filling, the extension checks user approval, the target page, the current field values and record versions. It reads back the result. Undo restores values still matching the previous fill and preserves intervening edits.
4. The user completes submission, payment, signing and any original-file upload.

The offline build uses local rules and includes printed English image OCR assets. On a configured test build, private matching can use the on-device model. Public lookup uses a separate adapter and sends the catalog question the user approves. Private records and original files stay outside that request.

## Build and verify

Use the [repository README](README.md) to build or try the project, the [verification index](docs/VALIDATION.md) for checks, and [GitHub Issues](ISSUES.md) for ongoing work. The main integration references are [WXT](https://wxt.dev/guide/introduction.html), [Chrome extension worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) and [Firebase AI Logic hybrid inference](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started).
