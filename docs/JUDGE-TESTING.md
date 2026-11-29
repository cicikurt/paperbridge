# Try PaperBridge in Chrome

PaperBridge helps you reuse saved details across web forms. You can review each suggested value and its source, approve the fields to fill, and undo PaperBridge's changes. Use the fictional records and local forms supplied with this project.

[Watch the demo](demo/PaperBridge-demo.mp4) · [English captions](demo/PaperBridge-demo.en.srt) · [Offline package guide](OFFLINE-QUICKSTART.md)

## 1. Try the offline bundle

1. Extract the complete candidate bundle. With Node.js 24 available, run these commands from the extracted folder.

   ```sh
   node verify-package.mjs .
   node serve-demo.mjs
   ```

2. In a fresh Chrome profile, open `chrome://extensions`, turn on **Developer mode**, select **Load unpacked**, and choose the extracted `extension/` folder.
3. Open [the local practice form](http://127.0.0.1:5173/#practice-form) and click the PaperBridge toolbar icon. In **Saved info → Manage saved info → Practice data**, load the synthetic demo facts. Return to **Fill** and select **Check this page**.
4. Check the proposed values and sources. Leave the unresolved **Current status** field blank. Approve and fill the suggested fields. Check the values on the page, edit one by hand, then use **Undo last fill**. Your manual edit stays.

The offline bundle uses local rules for matching and starts without a Firebase account or a generative model download.

## 2. Try the Chrome on-device match

Use the configured on-device test build or build it with the [Firebase test setup](#firebase-test-setup). From source, run `pnpm build:extension:pb005` and load `apps/extension/.output/chrome-mv3-pb005-debug`. Enable one PaperBridge build per Chrome profile.

1. Keep the offline bundle's sample server running. Open [the fictional certificate form](http://127.0.0.1:5173/certificate.html) and open PaperBridge from the toolbar. In a source checkout, `pnpm dev:demo` can serve the same sample pages. Start one server at a time.
2. In **Settings → Automatic suggestions**, select **Check M1 App Check** and then **Prepare local model** on a supported Chrome device. Allow time for the initial model download.
3. Under **Saved info → Add information → Enter by hand**, save Name `Avery Example` and Email `Avery@example.test`. In **Fill**, select **Check this page**. Expect an email suggestion and an unresolved certificate name.
4. Select **Task actions → Find more matches on this device**. Check the name's source, approve the values and fill the form. The extension accepts a model suggestion only after the SDK identifies the result as `ON_DEVICE`. Confirm both fields are filled. The inference timeout is 60 seconds.

The recorded run used Chrome 157.0.8103.79 and its built-in Nano v3 component through Firebase AI Logic. The organizers' clarification covers Chrome's default model when used through the SDK. [Chrome device requirements](https://developer.chrome.com/docs/ai/get-started) · [Firebase browser configuration](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started) · [Organizer clarification](https://discord.com/channels/861966823054639134/1561940739783524372/threads/1570510897108222113)

## 3. Try the public cloud lookup

Use the configured public-lookup test build in a separate profile. From source, run `pnpm build:extension:pb007` and load `apps/extension/.output/chrome-mv3-pb007-debug`.

1. Open [the practice form](http://127.0.0.1:5173/#practice-form), use the toolbar icon and scan the page.
2. In **Needs your attention → Check a form requirement**, open **Look up current student status**. Review **Exact text to send**, leave Search off for this scenario, then select **Send public question**.
3. Expect a **Public answer received** result. The extension confirms `IN_CLOUD`. Verify that the request contains the reviewed catalogue question and that the form's **Current status** is still blank.

## Firebase test setup

The test coordinator prepares Firebase access for the chosen candidate through the judging period. Use a test Web app with Firebase AI Logic and App Check configured. Build on a compatible Chrome profile and confirm model availability for the on-device flow.

For a source build, use Node.js 24 and pnpm 11.25.0. Run `pnpm install --frozen-lockfile`, then use the [environment template](../apps/extension/.env.example) to create an ignored `apps/extension/.env.local`. Set `WXT_FIREBASE_PROJECT_ID`, `WXT_FIREBASE_API_KEY` and `WXT_FIREBASE_APP_ID` to the test Web app's client configuration. The public-lookup build defaults to Gemini Developer API. Set `WXT_FIREBASE_AI_BACKEND=agent-platform` only for a test project provisioned for that backend, then rebuild and reload the extension.

Use the corresponding App Check diagnostic with the test profile. For on-device matching open the extension side panel's settings. For public lookup open the diagnostic controls in the lookup page. Register the profile-local debug token with the correct Web app privately, then repeat the diagnostic and check for a successful token exchange. Keep service credentials, production secrets and debug tokens out of the source and downloadable bundles. [Firebase App Check debug provider](https://firebase.google.com/docs/app-check/web/debug-provider)

The candidate handoff should identify the full commit SHA, exact offline ZIP, test builds or test project, Chrome version and model, with separately recorded results for the offline, `ON_DEVICE` and `IN_CLOUD` paths.
