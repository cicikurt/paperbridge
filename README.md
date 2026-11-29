# PaperBridge

PaperBridge is a Chrome extension that helps you reuse information across forms. It suggests values from saved records, shows where they came from, and fills only the fields you approve. You can review and edit the result before submitting the form yourself.

## Try PaperBridge

- **Start with the offline bundle.** Download the bundle supplied for your candidate, extract it, and follow the [Chrome testing guide](docs/JUDGE-TESTING.md). You need Chrome and Node.js 24. The fictional sample form lets you try suggestions, source review, filling and undo.
- **Try Firebase AI Logic.** The same guide walks through private on-device field matching and an approved public lookup. Use the separate test builds and the supplied test project access.
- **Watch the demo.** [PaperBridge video](docs/demo/PaperBridge-demo.mp4) · [English captions](docs/demo/PaperBridge-demo.en.srt).

## Build from source

Use Node.js 24 or newer and pnpm 11.25.0. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev:demo
```

Load the unpacked extension from `apps/extension/.output/chrome-mv3` and open the local address printed by the demo server. Click the PaperBridge icon to scan that tab. The [offline packaging guide](docs/OFFLINE-PACKAGE.md) describes how to build and verify the downloadable release.

## How Firebase AI Logic is used

The Chrome on-device test build uses the browser model to match ambiguous fields against local records, and accepts a model result only when the SDK reports `ON_DEVICE`. The public lookup build sends the exact question the user has reviewed, through a separate adapter that accepts `IN_CLOUD`. Personal records and form values stay outside the public request. Both test builds use Firebase App Check.

## Companion features

- [Android](apps/android/README.md) supports local document import and reviewed PDF copies. Its [Windows emulator instructions](apps/android/EMULATOR-WINDOWS.md) cover the experimental offline model.
- [iPad Web App preview](experiments/ipad-intake/README.md) supports local document intake and source review.
- [Memory Hub](services/memory-hub/README.md) is optional. It synchronizes structured records explicitly approved for sharing. Source files stay on the device where they were imported.

[Validation](docs/VALIDATION.md) · [Architecture and implementation notes](PLAN.md) · [Issue index](ISSUES.md) · [Apache-2.0 license](LICENSE)
