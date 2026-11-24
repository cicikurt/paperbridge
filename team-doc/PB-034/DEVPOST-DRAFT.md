# PaperBridge · Devpost draft for team review

**Tagline**

Reuse confirmed personal facts across forms, with a source you can check and a choice about what to share.

## What it does

PaperBridge is a Chrome extension for people who repeatedly enter the same information into forms. It scans the current page after you open it from the toolbar. The sidebar suggests values from confirmed facts and shows their sources. You choose what to share. PaperBridge fills approved fields, reads them back and can undo its changes when the field still holds the value it wrote. You submit the form yourself.

## How we use Firebase AI Logic

The PB-005 test build asks the browser's on-device model to match ambiguous form fields with confirmed facts. PaperBridge checks the on-device inference result before showing a suggestion for review. The PB-007 test build uses Firebase AI Logic with Agent Platform for a separate public lookup. You choose a catalogue question, read the exact text and decide whether to send it. The form and your saved facts stay outside that cloud request.

## How to try it

Start with the offline package and the fictional example in the [Chrome test instructions](JUDGE-TESTING.md). For the AI scenes, follow the separate PB-005 and PB-007 setup steps. The campus payment review cut and [video handoff](VIDEO-HANDOFF.md) track the publication work. Update this description and the test entry to match the published recording once the candidate passes rehearsal. Model availability depends on Chrome and the device. Cloud lookup requires a test project configured by the team.

## Scope

The submission targets Chrome. The offline package supports rule-based suggestions and the review, fill and undo flow. The AI test builds demonstrate on-device matching and a catalogued public question. Each AI claim should stay in the final submission only after the final judge setup reproduces it. The rehearsal script also plans labeled companion clips from an Android emulator developer build and an experimental iPad Web App. Any shared-record claim requires a successful same-record transfer in the submitted take.

## Team and prior work

The team will designate an authorized submitter and a second teammate for an independent installation and review. Confirm the Devpost members and their individual contributions. Compare the candidate history and the members' records against the official submission-period start of November 11 at 1:30 p.m. Pacific time, and confirm what was added during that period and what existing code or assets were reused. The candidate source contains Apache-2.0 and the offline release provides third-party notices. Review the remaining native and transitive dependency findings before publication. [Official contest rules](https://firebasehybridaihackathon.devpost.com/rules)

Draft disclosure for the team to verify. The candidate repository starts with planning on November 15 and implementation on November 16, during the contest. The candidate's Chrome work includes the form scanner, confirmed fact storage with source references, the review and undo workflow, the on-device adapter, and the catalogued public lookup. The package uses open-source WXT and React, Dexie for local storage, Tesseract.js and English training data for OCR, and pdf-lib and PDF.js for PDF handling. Confirm any design, code or media from outside the visible repository history. [Candidate dependency and license inventory](../M4/OFFLINE-PACKAGE.md)

## Links to add before submission

| Required link | Release record |
| --- | --- |
| Public YouTube video | Pending. Recover the successful Chrome footage, cut the final video and verify that it plays while signed out. |
| Public GitHub or GitLab source and detectable license | The candidate contains a top-level license. Repository access still needs to work without sign-in. |
| Free downloadable test build or hosted test entry | The local offline package passed automated verification. A distributable link, independent Chrome installation and judging-period AI access are pending. |
