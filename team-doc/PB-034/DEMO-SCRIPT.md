# PaperBridge demo script

## November 27 demonstration · 2:51

The animated opening introduces PaperBridge and its purpose, then cuts to a native Chrome window and side panel. The demo shows first use, a live Chrome public lookup, and an on-device match followed by approval and verified filling. Two Chrome test builds were used. The first-run rule-based walkthrough is labeled as a browser test. Companion clips show manual offline saving on Android and document review and editing in the iPad Web App. [Watch the demo](video/PaperBridge-demo.mp4) · [English captions](video/PaperBridge-demo.en.srt) · [Judge testing](JUDGE-TESTING.md)

| Time | Scene | English narration |
| --- | --- | --- |
| 0:00–0:08 | Meet PaperBridge | Meet PaperBridge. Fill web forms and supported PDFs with details you've already checked. |
| 0:08–0:11.25 | PaperBridge in a native Chrome window | In Chrome, it opens beside the form. |
| 0:11.25–0:14.75 | Start with a blank form | Let's start with a blank form. |
| 0:14.75–0:19.25 | Save your first detail | I enter a name by hand and save it for my next form. |
| 0:19.25–0:23.50 | See where a detail came from | The saved entry shows that I confirmed it myself. |
| 0:23.50–0:30 | Review suggested values | With more details saved, PaperBridge finds five matches using local rules. |
| 0:30–0:33.75 | Check a suggestion’s source | I can check the source for each suggestion. |
| 0:33.75–0:39 | Approve before filling | When I'm ready, I let this site read the values and fill the page. |
| 0:39–0:43.75 | Read the filled values back | PaperBridge checks that all five values made it into the form. |
| 0:43.75–0:47 | Edit a filled value | I make one correction on the form. |
| 0:47–0:51.50 | Undo without losing later edits | Undo clears the four other values and keeps my edit. |
| 0:51.50–0:58.75 | Open a question from the form | Current status is still blank. I open the suggested question from the sidebar. |
| 0:58.75–1:05 | Check what will be sent | PaperBridge opens the question I chose. I read the exact text, then send it. |
| 1:05–1:09.25 | Send the public question | The question goes to Gemini through Firebase AI Logic. |
| 1:09.25–1:14.50 | Receive a live answer | Gemini explains what student enrollment status usually means. |
| 1:14.50–1:19 | Read the answer | I can use this explanation to check my school's rules. |
| 1:19–1:25.50 | Check a second form | On this form, only my saved email matches. The name is still missing. |
| 1:25.50–1:30.75 | Ask for an on-device match | I ask PaperBridge to look for another match on this device. |
| 1:30.75–1:36 | The model suggests the saved name | The browser's model suggests my saved name. |
| 1:36–1:40.50 | Check where the name came from | The source shows I confirmed that name myself. |
| 1:40.50–1:45 | Approve what the site can read | I choose to let this site read these two values. |
| 1:45–1:51.75 | Fill and verify both values | I click Fill. PaperBridge checks that both values made it into the form. |
| 1:51.75–2:15.50 | Firebase AI Logic data paths | PaperBridge uses Firebase AI Logic for both model calls. Firebase App Check verifies the app. For private matching, Chrome uses field labels and saved details to suggest a match on this device. For public lookup, Gemini receives the question I approved. My saved details and form values stay out of that cloud request. |
| 2:15.50–2:22.75 | Save an entry offline | On Android, I enter a detail while I'm offline, then tap Save on this device. |
| 2:22.75–2:26.50 | Check where the entry came from | The entry shows how it was added. |
| 2:26.50–2:30.25 | Switch to the iPad Web App | On the iPad, I start with a document. |
| 2:30.25–2:33.75 | Review the source on iPad | I compare both details with the original. |
| 2:33.75–2:36.25 | Save only the details you select | I save the two I checked. |
| 2:36.25–2:40.25 | Correct a saved detail | I change my availability to Sunday. |
| 2:40.25–2:45.75 | Correct a saved detail | I save the change. The original still says Saturday. |
| 2:45.75–2:51 | PaperBridge | I can check where my details came from and choose when to use them. |

The edit shortens the Chrome model wait. The matched name appears after the on-device result, while approval and writing remain visible in their original order.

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
