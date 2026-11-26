# PaperBridge demo script

## November 26 review cut · 2:59

This cut uses the UI merged in `ed6df41`. Use the English narration and captions below. Keep internal identifiers in test notes. The blue outlines lead each cue, and all platforms share the same background and caption placement.

The newest Chrome workflow is a replay of two real browser captures placed side by side. The full Chrome window and the cloud reply come from earlier captures. The browser test verified five local rule-based matches, the corresponding write and read-back, and undo preserving the manually edited name. An enabled on-device model can suggest additional matches when the user asks. The cloud preview used the current UI, and the earlier development build received a Gemini reply with Google Search off. Android shows English offline manual entry on an emulator. The iPad web app uses a physical-device recording of reviewing an imported plaintext document, saving two details, and editing a saved value with its original source still visible.

Before submission, record the current build in a full Chrome window and verify both AI paths with the judge candidate. Confirm anonymous access to the source, trial build and English-captioned public YouTube video. See the [official rules](https://firebasehybridaihackathon.devpost.com/rules) and [judge testing instructions](JUDGE-TESTING.md).

| Time | Screen action | English narration |
| --- | --- | --- |
| 0:00–0:08 | Introduce PaperBridge and reusable checked details. | Meet PaperBridge. Fill web forms and supported PDFs with details you’ve already checked. |
| 0:08–0:15 | Earlier full Chrome window. Highlight the tabs and address bar, then the native side panel. | Here’s Chrome. PaperBridge opens beside the page. |
| 0:15–0:23 | Current English first-use screen and sample form. | Start on a form. Check the page, or add your first detail. |
| 0:23–0:29 | Show the two data entry options. | Add details from a file, or enter them by hand. |
| 0:29–0:37 | Enter a fictional name by hand and choose where to use it. | I’ll start with a name. I can save it on this device for the next form. |
| 0:37–0:44 | Open the saved entry and point to its source. | Saved info shows that I entered and confirmed this name myself. |
| 0:44–0:49 | Show the five example records in Saved info. | I’ve now saved five example details on this device. |
| 0:49–0:57 | Review five suggestions on the sample form. | PaperBridge uses local rules to match those five details to this form. |
| 0:57–1:03 | Open the source of a suggested value. | I can open any suggestion to see the detail and its source. |
| 1:03–1:09 | Show the blank current-status field. | I haven’t saved a current status, so PaperBridge leaves it blank. |
| 1:09–1:17 | Highlight the site disclosure checkbox, then Fill this page. | I give this site permission to read the filled values. Then I choose Fill this page. |
| 1:17–1:25 | Show the written values and five-field read-back. | PaperBridge reads the page back to confirm five fields were filled. I decide when to submit. |
| 1:25–1:31 | Show the edited name on the website. | I can still change any value directly on the form. |
| 1:31–1:38 | Show four cleared fields and the preserved name. | Undo removes the other four values and keeps the name I changed. |
| 1:38–1:58 | Highlight the visible-field scan, optional on-device model and validation in sequence. | When you check a page, a Chrome content script reads its visible form fields. I can ask Firebase AI Logic to suggest more matches on this device. The extension checks the field and the saved record before it lets you approve the fill. |
| 1:58–2:05 | Show the exact public question in the current build’s preview. | This preview shows the exact question a configured build can send. |
| 2:05–2:21 | Explain user approval, App Check and the separate Gemini request. | I review the question and choose to send it. Firebase App Check runs before the model request. The lookup sends only the approved public question to Gemini. |
| 2:21–2:30 | Show the earlier Chrome success message and the notice that Search was off. Mask the internal result code in the historical image. | This earlier Chrome run received a Gemini answer with Search turned off. The answer is unverified. |
| 2:30–2:44 | Show current English Android emulator footage. Highlight offline save and the source dialog. | On Android, I can save a detail by hand while offline. I can see its source. |
| 2:44–2:47.25 | On the iPad, highlight the original volunteer document and the confirmation for the equipment detail. | I check the source. |
| 2:47.25–2:49.75 | Highlight Save 2 selected details and the resulting local-save confirmation. | I save those two. |
| 2:49.75–2:53 | Show the changed value next to its unchanged source after the library was reopened. | The original source stays. |
| 2:53–2:59 | Close on the product and its benefit. | PaperBridge. Reuse the details you’ve checked. |

## Earlier multi-platform rehearsal plan

The [editable review cut](video/README.md) records the Chrome flow and the real W-9 preview and App Check outcome. The [video handoff](VIDEO-HANDOFF.md) sets the Chrome submission baseline and lists the verified takes to recover. Use the longer running order below only when the companion footage is ready.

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
- **Enrollment alternate.** Use **Current status** at the loopback root. In the PB-007 profile, rescan and select **Application readiness → Look up current student status**. Preview **General student enrollment status** in English. Leave the status field empty after reviewing the answer.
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
