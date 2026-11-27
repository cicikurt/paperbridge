# PaperBridge demo script

## Current submission cut · 2:42

The opening introduces PaperBridge for people who reuse details across different web forms. The demo opens a native Chrome side panel, shows a first-use example, then runs the private match and public lookup in separate Chrome test builds. A diagram explains how Chrome and Android can share approved records through the optional computer hub. Android and iPadOS show offline manual entry and reviewing a saved edit against its source. [Watch the demo](video/PaperBridge-demo.mp4) · [English captions](video/PaperBridge-demo.en.srt) · [Judge testing](JUDGE-TESTING.md)

| Time | Scene | English narration |
| --- | --- | --- |
| 0:00–0:08 | Meet PaperBridge | Meet PaperBridge. It helps you reuse details you’ve already checked across different web forms. |
| 0:08–0:11.25 | PaperBridge in Chrome | In Chrome, it opens beside the form. |
| 0:11.25–0:15.75 | Save your first detail | I'll save a name I can use again. |
| 0:15.75–0:20 | See where a detail came from | Here I can see that I added it myself. |
| 0:20–0:26.50 | Start with the certificate form | Only the saved email matches so far. The name box is still empty. |
| 0:26.50–0:31.75 | Match personal details on this device | I'll ask Chrome to look for a match on this computer. |
| 0:31.75–0:37 | The model suggests the saved name | There it is. Chrome found the name I saved. |
| 0:37–0:41.50 | Check where the name came from | That's the name I entered earlier. |
| 0:41.50–0:46 | Approve what the site can read | These look right. I'll let the site read both. |
| 0:46–0:52.75 | Fill and verify both values | I'll hit Fill. Both values are in. PaperBridge confirms it here. |
| 0:52.75–1:00 | Open a question from the form | I'm using a separate Chrome build. What does Current status mean here? |
| 1:00–1:06.25 | Review the public question before sending | Here's what Gemini will see. I can read it before I send it. |
| 1:06.25–1:10.50 | Send the public question | That question goes to Gemini. |
| 1:10.50–1:15.75 | Receive a live answer | Gemini explains what schools usually mean by enrollment status. |
| 1:15.75–1:20.25 | Read the answer | I can use that to check my school's rules. |
| 1:20.25–1:42.50 | On-device matching and public lookup through Firebase AI Logic | Both calls use Firebase AI Logic with App Check. Chrome matches my personal details on this device. It uses the field label and the details I saved. Gemini gets only the public question I approve. My saved details and form answers stay out of that request. |
| 1:42.50–1:54.50 | Optional device sync and conflict review | Each device saves its own records. Your computer can sync the records you approve. When two edits disagree, you can review both versions. |
| 1:54.50–1:57.75 | Edit a filled value | I'll change the name right here. |
| 1:57.75–2:02.25 | Undo without losing later edits | Undo keeps the change I made myself. |
| 2:02.25–2:09.50 | Save an entry offline | On Android, I can save a new detail even when I'm offline. |
| 2:09.50–2:13.25 | Check where the entry came from | The source says I added it by hand. |
| 2:13.25–2:17 | Switch to the iPadOS Web App | On the iPad, I've got a volunteer handout. |
| 2:17–2:20.50 | Review the source on iPad | I'll check the times and equipment. |
| 2:20.50–2:23 | Save only the details you select | I'll keep those two. |
| 2:23–2:27 | Correct a saved detail | I'll change my availability to Sunday mornings. |
| 2:27–2:32.50 | Save and check the original source | I'll save it here. I can still go back and check the source. |
| 2:32.50–2:42 | PaperBridge end card | That's PaperBridge. Try the sample form in Chrome. Thanks for watching. |

The on-device inference wait is shortened. The certificate name appears before approval and filling. The separate public lookup shows the exact prompt before the user sends it. The sync diagram uses fictional email addresses to explain the verified [Chrome and Android conflict review](../PB-026/VALIDATION-2026-11-19.md#余项追加验收). The iPad recording runs through the entire source-check line and pauses before the end card.

## Earlier multi-platform rehearsal plan

The [earlier review cut](video/PaperBridge-review.mp4) records the original Chrome flow and the W-9 preview and App Check outcome. The [video handoff](VIDEO-HANDOFF.md) tracks the latest approved footage and remaining release checks.

Use English captions and fictional records. Target **under 3:00**, including the end card. Introduce PaperBridge as a way to reuse personal details you have checked across web forms and supported PDFs, with visible sources and control over what to share. The Chrome demo uses a fictional campus payment form to illustrate the workflow. With verified companion footage, the longer cut can show an Android emulator or a physical iPad Web App. The two Firebase AI Logic scenes use separate test builds of the same Chrome candidate.

| Time | Screen action | English captions | Evidence to check |
| --- | --- | --- | --- |
| 0:00–0:09 | Introduce PaperBridge, then show the empty [practice payment setup form](fixtures/payment-setup/index.html) next to the Chrome sidebar. | PaperBridge helps you reuse details you’ve checked across web forms and PDFs. You decide what to share. | Introduce the product before showing the example. Keep the page title and empty fields readable. |
| 0:09–0:40 | **Android emulator · Qwen developer build.** Import the [fictional PDF](fixtures/android/narrative.pdf) offline and check the saved name and university. Open **Fill PDF copy** (填写 PDF 副本) with the [blank practice PDF](fixtures/android/preview-form.pdf) and show the bound Name and School in its preview. Reconnect, approve the original memory for Hub sync and show the acknowledgement. | On Android, I save the name and university from a document, preview them in a PDF copy, and choose to share the confirmed record. | Show the excerpt and PDF field preview. Use the sharing clause only when Chrome subsequently displays the same record. The PDF segment can end at preview. |
| 0:40–0:54 | **Chrome · PB-005.** Check for shared records and open the matching entry from Android. Confirm the contact email in Chrome. In Task, scan the payment sample at the server root. | Chrome receives the name and school. I add my email here. | Check the incoming source and both rule suggestions, university and email. The name still needs matching. |
| 0:54–1:19 | Select **Resolve ambiguous fields with local AI**. Open the source beside the suggested name while the form remains empty. | Firebase AI Logic matches the payment-name field on this device. I check the source before sharing it. | Capture a real `ON_DEVICE` success and exactly the three expected suggestions. Leave Current status unanswered. Show the measured inference time if shortened. |
| 1:19–1:42 | Review the three suggestions, approve disclosure and select **Fill approved fields**. Show read-back. Change the name to “Alex Edited,” then undo. | I approve the three values. Undo clears PaperBridge’s entries and keeps the name I edited. | Approval covers the whole suggestion list. The edited name stays and the university and email clear. |
| 1:42–2:15 | Cut to **Chrome · PB-007 public lookup build** in a separate profile. Point to **Federal tax classification (Form W-9)**. Open **Public lookup** and choose **Form W-9: Federal tax classification**. Preview the English text, send it once, then show the response and the IRS reference. Use the enrollment take below if the W-9 live rehearsal is pending. | I can ask what a term means. I approve a general public question and review the answer with the official reference. | Capture the exact preview, one matching generation request and the real `IN_CLOUD` response. Keep the build switch visible, and show that the form's classification is still blank. |
| 2:15–2:38 | **iPad Web App · experimental.** With a test vault already unlocked, import the [fictional iPad sample](fixtures/ipad-record.txt) or start with the built-in sample. Save, reopen in **Library**, edit one value, then delete it and show the recycle bin. Use a short cut between each confirmed operation. | On iPad, I can save a record, come back to it, correct it, and remove it when I’m done. | Use real iPad footage with saved, reopened, edited and deleted states. Label it as a local Web App workflow. |
| 2:38–2:50 | Show the [Chrome testing instructions](JUDGE-TESTING.md), label the two Firebase AI Logic builds and show the PaperBridge end card. | PaperBridge makes confirmed information reusable. You still decide what to share. | Verify the candidate commit, build labels, judge link and duration before publishing. |

## Cloud filming choice

- **W-9 cut.** The catalogue now includes a fixed public explanation of line 3a in English and Chinese. It links to the [IRS Form W-9 reference](https://www.irs.gov/forms-pubs/about-form-w-9). The on-page classification is read-only. Before including this cut, rehearse the real PB-007 response with the intended App Check project. Show Google Search citations only if the take returns them and displays them.
- **Enrollment query.** Use **Current status** on the sample school form. In the PB-007 profile, check the page and select **Needs your attention → Check a form requirement → Look up current student status**. Preview **General student enrollment status** in English. Leave the status field empty after reviewing the answer.
- Keep the explanation general. The cloud lookup sends the approved public question and leaves the viewer to decide how to answer the form.

## Recording setup and alternate takes

1. Serve the new HTML fixture from the repository root. Keep the original [certificate form](fixtures/certificate.html) as the known Chrome model smoke test.

   ~~~sh
   node --input-type=module -e "import {createDemoServer} from './scripts/serve-offline-demo.mjs'; (await createDemoServer('team-doc/PB-034/fixtures/payment-setup')).listen(5174,'127.0.0.1')"
   ~~~

   Open [http://127.0.0.1:5174/](http://127.0.0.1:5174/). Prepare a separate clean Chrome profile for each AI build and grant page access from the toolbar in each profile. Enter contact email **alex@example.test** in Chrome. Use **Alex Example** and **Example University** from the Android [PDF](fixtures/android/narrative.pdf) or confirm those same fictional values in Chrome. The new profile needs its own scan. If the new name matching take fails, use the verified certificate fixture for the PB-005 sequence and label the following payment sample as a separate PB-007 scene.
2. On the Android [Qwen developer build](../../apps/android/README.md), preload the two PDFs, prepare the model and pair the API 35 emulator and PB-005 with the same test Hub before recording. Film the import offline. Reconnect for sync. Check that the shared record holds only the intended name and school, so Current status stays a lookup. Keep the record ID, values and source in the capture notes to trace the Chrome copy. Prior [offline import and PDF](VALIDATION-2026-11-23-ANDROID-QWEN.md) and [Android-to-Chrome sync](../PB-026/VALIDATION-2026-11-19.md) were verified separately. If the transfer or fact check fails, keep the Android PDF preview and cut to “I confirm the fictional details in Chrome before filling the form.” Confirm only the intended values locally for that take. If filming export, rehearse the saved copy and verify the approved fields and original file.
3. On the physical iPad, use the English experimental Web App from the iPad branch. Copy the text fixture to **On My iPad** before filming. Use **Import** to prepare it and **Library** for the saved record. To avoid model setup during the take, use the app’s built-in sample for CRUD when required. Only caption offline inference when it actually ran on the physical iPad. Keep **iPad Web App · experimental** on screen. If iPad footage is unavailable, cut the slot or hold the Chrome result longer. The Android PDF remains in its own slot. Use a matching native Firebase build and physical-device proof for any Apple Foundation Models claim.
4. Record the source commit, browser version, extension build, actual model, result and elapsed time for each AI take. For Android record the emulator/API and APK. For iPad record the iPadOS version and Web App mode. Keep accounts, notifications and App Check material outside the frame. The Chrome candidate needs successful local and cloud rehearsals and free judge access through the judging period. Check the public repository with its license, publicly visible YouTube video within three minutes, English submission and testing links against the final candidate.

## Competition claims

- Describe the implementation as two explicit Firebase AI Logic paths. PB-005 uses on-device inference for private matching. PB-007 sends a separate reviewed public question to the cloud. The video uses a labeled cut between the two builds. A claim of automatic cloud fallback would require a different implementation and its own evidence.
- Keep the Web platform selection. The official rules list Gemini Nano 4 via Firebase AI Logic for Chrome and Android, and Apple Foundation Models via Firebase AI Logic for iOS. The [Chrome model clarification and measured recording setup](VALIDATION-2026-11-22.md#参赛口径) guide the rehearsal. The Android Qwen developer build and the iPad Web App are product previews. Confirm the actual Chrome model and `ON_DEVICE` result on the judge candidate.

## Existing reference material

- [Chrome PB-005 and PB-007 setup and offline package](JUDGE-TESTING.md).
- [Previous Chrome review video details and hashes](VALIDATION-2026-11-22.md#英文演示成片). The 2:03 review export and SRT are on the recording workstation.
- [Android import and PDF preview evidence](VALIDATION-2026-11-23-ANDROID-QWEN.md).
- [Official competition rules](https://firebasehybridaihackathon.devpost.com/rules).
