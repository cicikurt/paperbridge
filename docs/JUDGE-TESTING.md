# Try PaperBridge in Chrome

Download the [PaperBridge offline ZIP](https://github.com/cicikurt/paperbridge/releases/download/submission-5dc8236/PaperBridge-offline-5dc8236.zip) and use the included sample form with fictional records. You need Chrome and Node.js 24.

[Demo video](demo/PaperBridge-demo.mp4) · [English captions](demo/PaperBridge-demo.en.srt) · [Offline quick start](OFFLINE-QUICKSTART.md)

## Start the sample form

1. Extract the whole ZIP. Open the folder that contains `README.md`, `verify-package.mjs` and `extension/`. On Windows, right-click a blank space in that folder and choose **Open in Terminal**.
2. Run these two commands in that terminal. Check that Node prints `v24.x` and the verifier prints a message beginning with **Verified**.

   ```sh
   node --version
   node verify-package.mjs .
   ```

3. Run `node serve-demo.mjs`. Leave that terminal open once it prints **Synthetic demo** and the local address.
4. Open a new Chrome profile. Go to `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the extracted `extension` folder containing `manifest.json`. Confirm the **PaperBridge** card is enabled.
5. Open the [sample school form](http://127.0.0.1:5173/#practice-form). If the toolbar icon is hidden, click the puzzle-piece **Extensions** menu and pin **PaperBridge**. Click the **PaperBridge** icon while the sample form is active. The side panel opens and Chrome grants access to that tab.

## Review, fill and undo

1. In the side panel, click **Saved info → Manage saved info → Practice data → Load synthetic demo facts**. Wait for **Synthetic demo facts saved**.
2. Click **Back** twice, then **Fill → Check this page**. Expect five suggestions and **Needs your attention (1)**.
3. Click **Full name** in the suggestion list. Check that the source is **Synthetic enrollment certificate · page 1**, then click **Back**.
4. Check **I allow this website to read these values as soon as they are filled** and click **Fill this page**. Expect **5 filled · 1 to finish**. The website shows the five values and **Current status** stays blank.
5. Edit **Full name** on the website to `Alex Manual Edit`, then click **Undo last fill** in the side panel. Expect **Restored 4 fields. Skipped 1 changed field.** The edited name stays, and the email, university, major and date fields return to their original empty choices or values.

If the sample page fails to open, check that the terminal is still running the demo server. If the side panel reports page access is unavailable, reselect the form tab and click the **PaperBridge** toolbar icon again. Press **Ctrl+C** in the server terminal to stop the demo when you finish.

## Firebase test builds (deferred)

Firebase testing is deferred for this offline handoff. The following instructions apply when a configured test project and compatible Chrome profile are available.

### Chrome on-device matching

Use the configured on-device test build or build it with the [Firebase test setup](#firebase-test-setup). From source, run `pnpm build:extension:pb005` and load `apps/extension/.output/chrome-mv3-pb005-debug`. Enable one PaperBridge build per Chrome profile.

1. Keep the offline bundle's sample server running. Open [the fictional certificate form](http://127.0.0.1:5173/certificate.html) and open PaperBridge from the toolbar. In a source checkout, `pnpm dev:demo` can serve the same sample pages. Start one server at a time.
2. In **Settings → Automatic suggestions**, select **Check M1 App Check** and then **Prepare local model** on a supported Chrome device. Allow time for the initial model download.
3. Under **Saved info → Add information → Enter by hand**, save Name `Avery Example` and Email `Avery@example.test`. In **Fill**, select **Check this page**. Expect an email suggestion and an unresolved certificate name.
4. Select **Task actions → Find more matches on this device**. Check the name's source, approve the values and fill the form. The extension accepts a model suggestion only after the SDK identifies the result as `ON_DEVICE`. Confirm both fields are filled. The inference timeout is 60 seconds.

The recorded run used Chrome 157.0.8103.79 and its built-in Nano v3 component through Firebase AI Logic. The organizers' clarification covers Chrome's default model when used through the SDK. [Chrome device requirements](https://developer.chrome.com/docs/ai/get-started) · [Firebase browser configuration](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started) · [Organizer clarification](https://discord.com/channels/861966823054639134/1561940739783524372/threads/1570510897108222113)

### Public cloud lookup

Use the configured public-lookup test build in a separate profile. From source, run `pnpm build:extension:pb007` and load `apps/extension/.output/chrome-mv3-pb007-debug`.

1. Open [the practice form](http://127.0.0.1:5173/#practice-form), use the toolbar icon and scan the page.
2. In **Needs your attention → Check a form requirement**, open **Look up current student status**. Review **Exact text to send**, leave Search off for this scenario, then select **Send public question**.
3. Expect a **Public answer received** result. The extension confirms `IN_CLOUD`. Verify that the request contains the reviewed catalogue question and that the form's **Current status** is still blank.

## Firebase test setup

The test coordinator prepares Firebase access for the chosen candidate through the judging period. Use a test Web app with Firebase AI Logic and App Check configured. Build on a compatible Chrome profile and confirm model availability for the on-device flow.

For a source build, use Node.js 24 and pnpm 11.25.0. Run `pnpm install --frozen-lockfile`, then use the [environment template](../apps/extension/.env.example) to create an ignored `apps/extension/.env.local`. Set `WXT_FIREBASE_PROJECT_ID`, `WXT_FIREBASE_API_KEY` and `WXT_FIREBASE_APP_ID` to the test Web app's client configuration. The public-lookup build defaults to Gemini Developer API. Set `WXT_FIREBASE_AI_BACKEND=agent-platform` only for a test project provisioned for that backend, then rebuild and reload the extension.

Use the corresponding App Check diagnostic with the test profile. For on-device matching open the extension side panel's settings. For public lookup open the diagnostic controls in the lookup page. Register the profile-local debug token with the correct Web app privately, then repeat the diagnostic and check for a successful token exchange. Keep service credentials, production secrets and debug tokens out of the source and downloadable bundles. [Firebase App Check debug provider](https://firebase.google.com/docs/app-check/web/debug-provider)

The candidate handoff should identify the full commit SHA, exact offline ZIP, test builds or test project, Chrome version and model, with separately recorded results for the offline, `ON_DEVICE` and `IN_CLOUD` paths.
