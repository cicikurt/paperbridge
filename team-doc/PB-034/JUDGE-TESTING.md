# PaperBridge Chrome testing instructions

The original Chrome recording used `cad3c4c50c48073311d04442e7f72a2940d30851`. The campus payment draft uses the newer readiness UI from PB-043. Record the final candidate SHA, judge download and test-project access after independent rehearsal.

## 1. Start with the offline package

1. Extract the complete offline release folder. Open a terminal in it with Node.js 24 available. Run `node verify-package.mjs .` and then `node serve-demo.mjs`.
2. In a fresh Chrome profile, open `chrome://extensions`, enable **Developer mode** and **Load unpacked**, and select the package's `extension/` folder.
3. Open **http://127.0.0.1:5173/**. Use the PaperBridge icon on that tab to grant access and open the sidebar.
4. In **Memory → Synthetic demonstration data**, click **Load synthetic demo facts**. In **Task**, click **Scan current page**. Expect five suggestions and an empty Current status.
5. Review the values and their sources. Approve disclosure and click **Fill approved fields**. Confirm the read-back message. Change the name on the site to a different fictional value, then click **Undo last fill**. The changed name stays and fields that still contained PaperBridge's values are cleared.

The package's README contains the full supported-platform and input notes. This path needs Chrome and Node.js. It can run without a Gemini download or Firebase account.

## 2. Reproduce the on-device scene

1. Have the test coordinator provide the configured PB-005 build, or follow the source build command `pnpm build:extension:pb005` with the test project's Web configuration. Load `apps/extension/.output/chrome-mv3-pb005-debug` if building from source. Keep one PaperBridge build enabled in the test profile at a time.
2. To reproduce the recorded run on Windows Chrome 157, enable **Gemma 4 for Built-in AI** at `chrome://flags/#gemma4-for-built-in-ai` and relaunch Chrome. The installed model was `gemma4-2b-it`. Devpost relayed Firebase's answer that Chrome's default Nano v3 is acceptable when accessed through the Firebase AI Logic SDK. Our two reruns with Nano v3 timed out. In the extension's **Settings**, run **Check M1 App Check** and **Prepare local model**. [Firebase Chrome setup requirements](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started) · [Contest model clarification](VALIDATION-2026-11-22.md#参赛口径)
3. From the candidate source root, serve the [fictional fixture](fixtures/certificate.html) on loopback. Keep the command running and open **http://127.0.0.1:5174/certificate.html**.

   ```sh
   node --input-type=module -e "import {createDemoServer} from './scripts/serve-offline-demo.mjs'; (await createDemoServer('team-doc/PB-034/fixtures')).listen(5174,'127.0.0.1')"
   ```

4. Click the toolbar action on the form. In **Memory**, add confirmed Name `Avery Example` and Email `avery@example.test`. Scan, then select **Resolve ambiguous fields with local AI**. Record the Chrome version, actual model and `ON_DEVICE` result. Expect the name suggestion after a successful on-device response. The site remains empty until you approve the selected fields and click **Fill approved fields**.

## 3. Reproduce the public cloud scene

1. Load the configured PB-007 build supplied by the coordinator. For a source rebuild, configure the same test project, set `WXT_FIREBASE_AI_BACKEND=agent-platform`, and run `pnpm build:extension:pb007`. Load `apps/extension/.output/chrome-mv3-pb007-debug`.
2. Open **Public lookup** and choose **General student enrollment status** and **English**. Read **Exact public prompt**. Click **Send public question** once. Look for the result and the `IN_CLOUD` status. The ordinary response demonstrated here needs no Google Search panel.
3. If attestation fails, contact the coordinator through the agreed private channel. The coordinator must validate the test profile's App Check setup and confirm project quota through the end of judging before providing judge access.

## 4. Rehearse the campus payment recording

Use the [campus payment script](DEMO-SCRIPT.md#recording-setup-and-alternate-takes) for the fixture server command and synthetic inputs. Open the server root in separate profiles for PB-005 and PB-007. With the three confirmed facts, the first scan should suggest the university and email. Local matching must add exactly the expected name before approving the three values. In the updated PB-007 build, open **Public lookup**, pick **Form W-9: Federal tax classification**, preview the fixed text and send once. Await **IN_CLOUD** before using the take. To rehearse the enrollment alternate, scan in the PB-007 profile and use **Application readiness → Look up current student status**.

Use the Chrome-only take as the judging baseline. The Android PDF preview and the [iPad sample](fixtures/ipad-record.txt) are recording assets for companion clips. The new payment fixture keeps the W-9 field read-only and links to the IRS reference. The manifest and App Check setup for the actual judge build still require independent verification.

| Mode | Expected scope |
| --- | --- |
| Offline release | Local example, confirmed facts, rule-based suggestions, authorized fill, read-back and undo |
| PB-005 debug | On-device field matching with Chrome model readiness and App Check |
| PB-007 debug | Approved public catalog lookup with Agent Platform and App Check |
