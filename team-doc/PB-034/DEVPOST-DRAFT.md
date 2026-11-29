# PaperBridge · Devpost draft for team review

**Tagline**

Reuse confirmed personal facts across forms, with a source you can check and a choice about what to share.

## What it does

PaperBridge is a Chrome extension for people who repeatedly enter the same information into forms. It scans the current page after you open it from the toolbar. The sidebar suggests values from confirmed facts and shows their sources. You choose what to share. PaperBridge fills approved fields, reads them back and can undo its changes when the field still holds the value it wrote. You submit the form yourself.

## How we use Firebase AI Logic

The Chrome on-device test build asks the browser model to match an ambiguous field to confirmed facts. In the video, the first scan finds an email and an on-device inference adds the missing certificate name. PaperBridge accepts the model result only when Firebase AI Logic reports on-device inference. A separate Chrome build opens a public question from an unanswered field in the sidebar. You read the exact question and decide whether to send it to Gemini through Firebase AI Logic. Your form values and saved facts stay outside that model request. Both builds use App Check.

## How to try it

The demo shows a first-use example, an on-device match the user reviews before filling, and a live public answer in a separate Chrome test build. Use the offline package and fictional sample form for the basic workflow, then follow the AI build setup to test both model paths. Chrome model availability depends on the device, and the public lookup uses a test project configured by the team. [Watch the demo](video/PaperBridge-demo.mp4) · [Chrome test instructions](JUDGE-TESTING.md) · [Release checks](VIDEO-HANDOFF.md)

## Scope

The submission targets Chrome. The offline package supports rule-based suggestions and the review, fill and undo workflow. The video also shows manual offline saving in the Android emulator and document review and editing in the [iPad Web App preview](../../experiments/ipad-intake/README.md). Reproduce both Chrome AI workflows with the final judge setup before submission.

## Team and prior work

The team will designate an authorized submitter and a second teammate for an independent installation and review. Confirm the Devpost members and their individual contributions. Compare the candidate history and the members' records against the official submission-period start of November 11 at 1:30 p.m. Pacific time, and confirm what was added during that period and what existing code or assets were reused. The candidate source contains Apache-2.0 and the offline release provides third-party notices. Review the remaining native and transitive dependency findings before publication. [Official contest rules](https://firebasehybridaihackathon.devpost.com/rules)

Draft disclosure for the team to verify. The candidate repository starts with planning on November 15 and implementation on November 16, during the contest. The candidate's Chrome work includes the form scanner, confirmed fact storage with source references, the review and undo workflow, the on-device adapter, and the catalogued public lookup. The package uses open-source WXT and React, Dexie for local storage, Tesseract.js and English training data for OCR, and pdf-lib and PDF.js for PDF handling. Confirm any design, code or media from outside the visible repository history. [Candidate dependency and license inventory](../M4/OFFLINE-PACKAGE.md)

## Links to add before submission

| Required link | Release record |
| --- | --- |
| Public YouTube video | Final MP4 is in the repository. Upload it with its English captions and verify playback while signed out. |
| Public GitHub or GitLab source and detectable license | The candidate contains a top-level license. Repository access still needs to work without sign-in. |
| Free downloadable test build or hosted test entry | The local offline package passed automated verification. A distributable link, independent Chrome installation and judging-period AI access are pending. |
