# PaperBridge Chrome testing instructions

The November 27 video shows separate Chrome test builds for private on-device matching and public lookup. The offline package has a separate rule-based workflow. Record the final candidate SHA, judge download and test-project access after independent installation. [Watch the demo](video/PaperBridge-demo.mp4)

## 1. Start with the offline package

1. Extract the complete offline release folder. Open a terminal in it with Node.js 24 available. Run `node verify-package.mjs .` and then `node serve-demo.mjs`.
2. In a fresh Chrome profile, open `chrome://extensions`, enable **Developer mode** and **Load unpacked**, and select the package's `extension/` folder.
3. Open **http://127.0.0.1:5173/**. Use the PaperBridge icon on that tab to grant access and open the sidebar.
4. In **Memory → Synthetic demonstration data**, click **Load synthetic demo facts**. In **Task**, click **Scan current page**. Expect five suggestions and an empty Current status.
5. Review the values and their sources. Approve disclosure and click **Fill approved fields**. Confirm the read-back message. Change the name on the site to a different fictional value, then click **Undo last fill**. The changed name stays and fields that still contained PaperBridge's values are cleared.

The package's README contains the full supported-platform and input notes. This path needs Chrome and Node.js. It can run without a Gemini download or Firebase account.

## 2. Reproduce the on-device scene

1. Have the test coordinator provide the configured PB-005 build, or follow the source build command `pnpm build:extension:pb005` with the test project's Web configuration. Load `apps/extension/.output/chrome-mv3-pb005-debug` if building from source. Keep one PaperBridge build enabled in the test profile at a time.
2. The successful November 27 run used Chrome `157.0.8103.79` and its built-in `v3Nano` model. Chrome reported component version `2025.8.8.1141` and base model version `2025.06.30.1229`. The Windows profile and model weights were stored on the F drive. Use a profile on a drive with enough space for the Chrome download. In the extension open **Settings → Automatic suggestions**, click **Check M1 App Check**, and when ready click **Prepare local model**. Chrome's device and storage requirements apply. Devpost relayed Firebase's clarification about Chrome's default Nano v3 through the SDK. [Firebase Chrome setup](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started) · [Chrome device requirements](https://developer.chrome.com/docs/ai/get-started) · [Contest clarification](VALIDATION-2026-11-22.md#参赛口径)
3. From the candidate source root, serve the [fictional fixture](fixtures/certificate.html) on loopback. Keep the command running and open **http://127.0.0.1:5174/certificate.html**.

   ```sh
   node --input-type=module -e "import {createDemoServer} from './scripts/serve-offline-demo.mjs'; (await createDemoServer('team-doc/PB-034/fixtures')).listen(5174,'127.0.0.1')"
   ```

4. Click the toolbar action on the form. Open **Saved info → Add information → Enter by hand**, then save Name `Avery Example` and Email `Avery@example.test`. Open **Fill → Check this page**. It should suggest the email and leave the certificate name unresolved. Open **Task actions → Find more matches on this device**. PaperBridge accepts the suggestion only after an SDK response marked `ON_DEVICE`. Open the new name suggestion to check its source, return to review, approve site access and click **Fill this page**. Both form fields and the sidebar's **2 filled** should then be visible.

## 3. Reproduce the public cloud scene

1. Load the configured PB-007 build supplied by the coordinator. For the demonstrated Gemini Developer API route, use the default backend and the test project's Web settings, then run `pnpm build:extension:pb007`. Load `apps/extension/.output/chrome-mv3-pb007-debug` in a separate profile.
2. From the source root, run `pnpm --filter @paperbridge/demo-forms dev --port 5192`. Open `http://127.0.0.1:5192/#practice-form`, open the side panel and select **Fill → Check this page**. On the unresolved **Current status** go to **Needs your attention → Check a form requirement → Look up current student status**. Chrome opens the selected English question in a tab. Read **Exact text to send**, leave Search off, then click **Send public question**. The app shows **Public answer received** after it accepts a response marked `IN_CLOUD`.
3. If attestation fails, contact the coordinator through the agreed private channel. The coordinator must validate the test profile's App Check setup and confirm project quota through the end of judging before providing judge access.

## 4. Rehearse the campus payment recording

Use the [campus payment script](DEMO-SCRIPT.md#recording-setup-and-alternate-takes) for the fixture server command and synthetic inputs. Open the server root in separate profiles for PB-005 and PB-007. With the three confirmed facts, the first scan should suggest the university and email. Local matching must add exactly the expected name before approving the three values. In the updated PB-007 build, open **Public lookup**, pick **Form W-9: Federal tax classification**, preview the fixed text and send once. Await **IN_CLOUD** before using the take. To rehearse the enrollment alternate, scan in the PB-007 profile and use **Application readiness → Look up current student status**.

Use the Chrome-only take as the judging baseline. The Android PDF preview and the [iPad sample](fixtures/ipad-record.txt) are recording assets for companion clips. The new payment fixture keeps the W-9 field read-only and links to the IRS reference. The manifest and App Check setup for the actual judge build still require independent verification.

| Mode | Expected scope |
| --- | --- |
| Offline release | Local example, confirmed facts, rule-based suggestions, authorized fill, read-back and undo |
| PB-005 debug | On-device field matching with Chrome model readiness and App Check |
| PB-007 debug | Approved public catalogue lookup through Firebase AI Logic, with App Check |
