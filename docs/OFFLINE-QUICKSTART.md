# PaperBridge offline quick start

Use Chrome, Node.js 24 and the included fictional sample. The prebuilt package runs on your computer using local rules and bundled English OCR resources.

## Start the sample form

1. Extract the whole ZIP. Open the folder containing this README and `verify-package.mjs`. On Windows, right-click a blank space in that folder and choose **Open in Terminal**.
2. Check the Node version and verify the package. Expect `v24.x` and a message beginning with **Verified**.

   ```sh
   node --version
   node verify-package.mjs .
   ```

3. Run `node serve-demo.mjs`. Leave the terminal open when it prints **Synthetic demo**. If port 5173 is already occupied, stop the other local demo server and retry.
4. In a new Chrome profile, open `chrome://extensions`. Turn on **Developer mode**, click **Load unpacked**, and choose this package's `extension` folder containing `manifest.json`. Confirm **PaperBridge** is enabled.
5. Open the [sample school form](http://127.0.0.1:5173/#practice-form). If the toolbar icon is hidden, click the puzzle-piece **Extensions** menu and pin **PaperBridge**. Click the **PaperBridge** toolbar icon with the form tab active. This opens the side panel and grants access to that tab.

## Review, fill and undo

1. In the side panel, click **Saved info → Manage saved info → Practice data → Load synthetic demo facts**. Wait for **Synthetic demo facts saved**.
2. Click **Back** twice, then **Fill → Check this page**. Expect five suggestions and **Needs your attention (1)**.
3. Click **Full name** in the suggestion list and check the **Synthetic enrollment certificate · page 1** source. Click **Back** to return to the suggestions.
4. Check **I allow this website to read these values as soon as they are filled** and click **Fill this page**. Expect **5 filled · 1 to finish**, with **Current status** blank.
5. Edit **Full name** on the form to `Alex Manual Edit`. In the side panel click **Undo last fill**. Expect **Restored 4 fields. Skipped 1 changed field.** The hand-edited name stays.

If the sample page fails to open, check that the terminal is still running the demo. If scanning reports that page access is unavailable, select the form tab and click the **PaperBridge** toolbar icon again. Press **Ctrl+C** in the server terminal when you finish.

## Other local paths

| Feature               | Try it                                                                                                              | Limits                                                                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Confirmed information | **Saved info → Add information** offers manual entry and file import                                                          | Imports start unselected. Review the source, choose whose information it is, and confirm storage explicitly. OCR is for English printed images; handwriting, other languages and scanned PDFs are not supported. |
| Task-only information | Check the form first, then choose **Use only for this task** when entering a value                                                          | Not retained after panel recovery, worker restart or cancellation. Choose **Recheck this page** to use it.                                                                                                  |
| Rule comparison       | **Saved info → Manage saved info → Compare synthetic rules locally**                                                                        | Team-authored fictional rules, with displayed versions and validity dates. Read-only comparison; not real admission criteria or an eligibility decision.                                                         |
| Fillable PDF          | **Fill a PDF → select file → review/edit → Include each field → Create filled PDF copy → Download filled PDF copy** | Standard supported AcroForm fields only. The original stays unchanged; unsupported or unsafe files are rejected.                                                                                                 |

For fillable PDFs, limits are 5 MiB, 20 pages and 60 fields. Text must fit the field and the supported Helvetica encoding; unsupported Chinese characters, emoji and overflow are rejected. This is not a universal PDF editor. Open the exported copy in a PDF reader and check it before using it.

The independent form at **http://127.0.0.1:5173/coverage.html** intentionally includes labels the current matcher misses. Blank unmatched fields are not permission to invent an answer; complete them yourself or use supported information deliberately.

## What this package does not demonstrate

- Real on-device AI inference or model download readiness.
- Configured Firebase, App Check, cloud lookup or real Google Search Grounding.
- Android/Hub synchronization or its installation and recovery workflows.

No credentials, debug tokens, browser profiles or personal documents are needed. Do not add them to the distributable folder. Ordinary confirmed facts are saved in the extension's local browser storage; **Settings → Clear all local memory** clears that local state. It cannot retract information already read by a website or a PDF copy you downloaded.

## Package contents

- `extension/`: unpacked release extension, including local PDF/OCR resources and third-party notices.
- `demo/`: prebuilt fictional forms; served by `serve-demo.mjs`.
- `rules/`: team-authored synthetic rule fixtures, not real-world requirements.
- `licenses/DEPENDENCIES.json` and `licenses/DEPENDENCY-LICENSES.txt`: installed-dependency inventory and root/bounded nested license texts plus exact-version, hash-checked upstream supplements, including build tools. The inventory retains the original missing-root list separately from missingAnyLicenseEvidence; remaining gaps and scan-limit flags still need review. This is not a completed license audit.
- `LICENSE`, this `README.md`, `SHA256SUMS.json`, and package verification/server scripts.

The index and verifier check the delivered files against their recorded inventory. Checksums detect changes; they are not a publisher signature and do not establish that an untrusted package is genuine. Keep the package intact. Stop the local server with **Ctrl+C** when finished; disable or remove PaperBridge at `chrome://extensions` if desired.

## Rebuild from source

This section is for maintainers, not required to use the prebuilt package. Use a source checkout with Node.js 24, pnpm **11.25.0**, Git and `tar` installed. Package a committed revision from a clean tracked checkout. The script builds an isolated Git archive, installs pinned dependencies and creates the bundle; existing local build outputs and `.env` files are not its inputs. It may download ordinary development dependencies, but does not require downloading a browser or a generative AI model.

```sh
node scripts/package-offline.mjs
```

`pnpm package:offline` runs the same packaging entry point.

The packaging command writes `tmp/releases/<full-commit-id>/` and refuses to overwrite an existing release directory. To package a specific revision, add `--commit <full-commit-id>`. Keep source, lockfile and verification results with the release record; a package inventory is not a claim that device, cloud or human acceptance has passed.

For a cache-only packaging attempt, pass `--offline-deps` to the packaging script. Missing packages **or package-manager metadata** can make this fail. Offline operation of the finished bundle is distinct from reproducing its build offline.
