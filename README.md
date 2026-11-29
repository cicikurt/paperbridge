# PaperBridge

PaperBridge is a Chrome extension that suggests values from saved records, shows their sources and fills the fields you approve. You review and submit the form on the website.

## Try the offline demo

Download the [PaperBridge offline ZIP](https://github.com/cicikurt/paperbridge/releases/download/submission-5dc8236/PaperBridge-offline-5dc8236.zip). You need Chrome and Node.js 24. [Step-by-step reviewer guide](docs/JUDGE-TESTING.md) · [Demo video](docs/demo/PaperBridge-demo.mp4) · [English captions](docs/demo/PaperBridge-demo.en.srt)

1. Extract the ZIP. In the folder containing `verify-package.mjs`, open a terminal. Run `node --version` to check for `v24.x`, then run `node verify-package.mjs .`. After verification succeeds, run `node serve-demo.mjs` and leave the terminal open.
2. In a new Chrome profile, open `chrome://extensions`. Turn on **Developer mode**, click **Load unpacked**, and choose the extracted `extension` folder containing `manifest.json`.
3. Open the [sample form](http://127.0.0.1:5173/#practice-form). If PaperBridge is hidden, click the puzzle-piece **Extensions** menu and pin it. Click the **PaperBridge** toolbar icon on the form tab to open the side panel and give it access to that tab.
4. Click **Saved info → Manage saved info → Practice data → Load synthetic demo facts**. Click **Back** twice, then **Fill → Check this page**. Expect five suggestions. Click **Full name** in the suggestion list to see the source, then click **Back**.
5. Check **I allow this website to read these values as soon as they are filled**, then click **Fill this page**. Expect **5 filled · 1 to finish**, with **Current status** blank. Change **Full name** on the form to `Alex Manual Edit` and click **Undo last fill**. Four fields return to blank and the edited name stays.

The offline demo runs on your computer with fictional data and local rules. It needs no Firebase account or generative model download.

## Build from source

Use Node.js 24 or newer and pnpm 11.25.0. Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev:demo
```

Load `apps/extension/.output/chrome-mv3` as the unpacked extension. Open the address printed by the demo server and follow steps 3–5 above. The [offline packaging guide](docs/OFFLINE-PACKAGE.md) covers building the distributable bundle.

## Firebase AI Logic

The separately configured test builds use the on-device model to match ambiguous fields and a cloud adapter to send reviewed public questions. Firebase testing is deferred for this offline handoff. [Firebase test setup](docs/JUDGE-TESTING.md#firebase-test-setup)

## Companion features

- [Android](apps/android/README.md) supports local document import and reviewed PDF copies. The [Windows emulator guide](apps/android/EMULATOR-WINDOWS.md) covers offline Qwen setup.
- [iPad Web App preview](experiments/ipad-intake/README.md) supports local document intake and source review.
- [Memory Hub](services/memory-hub/README.md) synchronizes structured records explicitly approved for sharing. Original files stay on the importing device.

[Verification](docs/VALIDATION.md) · [Architecture](PLAN.md) · [Issue index](ISSUES.md) · [Apache-2.0 license](LICENSE)
