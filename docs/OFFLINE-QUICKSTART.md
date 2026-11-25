# PaperBridge offline quickstart

This package demonstrates local form assistance **without downloading a generative AI model or using a Firebase account**. English OCR recognition data is already bundled; this is not a package with no model assets. Use fictional information on the included local forms only.

## Install and run

You need Chrome and Node.js 24 already installed. The prebuilt package does not require pnpm, a dependency installation, or an internet connection.

1. Obtain the release from a trusted channel and copy the **entire release folder** somewhere you will keep it. If an archive was supplied, extract it first. Open a terminal in that folder.
2. Check the package:

   ```sh
   node verify-package.mjs .
   ```

3. Start the included static demo server and keep its terminal open:

   ```sh
   node serve-demo.mjs
   ```

   Open **http://127.0.0.1:5173/**. The server binds to this computer's loopback interface only. If port 5173 is occupied, stop your other demo server first. Do not open the demo as a `file://` page.

4. In Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the package's **`extension/`** folder—the folder containing `manifest.json`.
5. On the local form tab, click the **PaperBridge toolbar icon**. Pin it from Chrome's extensions menu if necessary. This grants access to that tab. Merely opening the side panel does not prove page access was granted.

For an independent installation check, use a fresh browser profile. These instructions target Chrome; Edge installation and its model runtime require their own verification. This package does not establish model compatibility in either browser.

## Try the basic form flow

1. Open **Saved info → Manage saved info → Practice data** and click **Load synthetic demo facts**.
2. Return to **Fill** and click **Check this page**. On the main demo, expect five suggestions; **Current status** deliberately has no supporting fact.
3. Review the values and sources, select the disclosure checkbox, and click **Fill this page**. The website can read entered values before submission.
4. Change the name manually on the website, then click **Undo last fill**. Your manual change should stay; unchanged fields filled by PaperBridge should be restored.
5. For another step of the same task, navigate manually in the same tab/site and use **Check the next page**. **Task actions → Start over** clears task-only information. Submit on the original website yourself.

If scanning says page access is unavailable, click the toolbar icon on the form tab and retry. This is separate from model configuration. AI being unavailable does not block this basic flow.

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
- Completed human clean-install acceptance or all M4 requirements. Those remain separate recorded checks.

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
