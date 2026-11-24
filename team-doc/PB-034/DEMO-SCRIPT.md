# PaperBridge demo script

Use English captions and fictional records. Target **2:50**, including the end card. Follow one story: a student worker gathers information for a fictional campus payment setup, reuses confirmed details in Chrome, and looks up an unfamiliar form term. The Web submission is the Chrome extension. Label the Android emulator and iPad Web App as companion demonstrations on screen.

| Time | Screen action | English captions | Evidence to check |
| --- | --- | --- | --- |
| 0:00–0:09 | Show the empty [practice payment setup form](fixtures/payment-setup.html). Point to the name, university, email and questions for review. | The same details show up across forms. PaperBridge brings back the ones you have already checked. | Hold long enough to read the page title and see the empty fields. |
| 0:09–0:33 | **Android emulator · Qwen offline developer build.** Import the [fictional PDF](fixtures/android/narrative.pdf). Open the saved name and university and show the source excerpt. On the preferred take, authorize this record in the paired test Hub and sync. | I import a fictional document on Android, check the source, and choose which facts to share. | Show the actual PDF and saved facts. Use the sharing clause only when the take contains an explicit approval and successful sync. |
| 0:33–0:51 | **Chrome · PB-005.** In Memory, check for shared records and open the Android result if it arrived. Confirm the contact email from this computer. Switch to Task and scan the payment form. | Chrome brings in the confirmed name and school. I add my contact email here. | Verify the origin of each fact. The first scan should suggest the university and email. The longer payment-name label should still need a match. |
| 0:51–1:19 | Select **Resolve ambiguous fields with local AI**. Open the source beside the suggested name while the form remains empty. | Firebase AI Logic matches the payment-name field on this device. I can check the source before sharing it. | Require a real on-device success and the correct suggested name. If the edit shortens the wait, retain the start and result and caption the measured time. |
| 1:19–1:44 | Review the three values, approve disclosure and choose **Fill approved fields**. Show the read-back message. Edit the name to “Alex Edited,” then undo. | I approve the three values. Undo clears PaperBridge’s entries and keeps the name I edited. | Compare the values against the preview. On undo, the new name stays while the unchanged university and email clear. Leave the two review fields blank. |
| 1:44–2:18 | **Chrome · PB-007.** Show the unfamiliar field on the form, then switch to Public lookup. Preview the exact approved public question, send it once, and show the result. Use the cloud filming choice below. | I can look up what a field means. I review the public question before sending it, and my saved facts stay out of that request. | Capture the English preview, a single matching generation request and the real result with `IN_CLOUD`. Show citations only when they came back in that take and are visible. |
| 2:18–2:38 | **iPad Web App · experimental.** On the physical iPad, open a prepared test library, add or import a fictional record, save it, reopen it, change a value, then delete or restore against the recycle bin. Film in short pieces with visible saves. | On iPad, I can organize and update my own copy of the same kind of information. | Use actual iPad footage. Show the change after reopening and the removal or restore in the library. If unavailable, use the mobile PDF fallback below. |
| 2:38–2:50 | Show the [Chrome testing instructions](JUDGE-TESTING.md), label the two Firebase AI Logic builds and show the PaperBridge end card. | PaperBridge makes confirmed information reusable. You still decide what to share. | Verify the candidate commit, build labels, judge link and duration before publishing. |

## Cloud filming choice

- **Ready-to-rehearse cut.** Point to **Current student enrollment status**, which fits the campus payment scenario. In PB-007 choose **General student enrollment status** and **English**. This is the current approved catalogue question.
- **Tax-field cut.** Point to **Federal tax classification** and ask a general question about what that term means on Form W-9. Reference the [IRS Form W-9 page](https://www.irs.gov/forms-pubs/about-form-w-9) in the production notes. This take needs a reviewed tax question in the PB-007 catalogue and a fresh successful cloud rehearsal. The current build only has the student enrollment question. Keep the tax field blank in either take.
- Keep the explanation general. The cloud lookup sends the approved public question and leaves the viewer to decide how to answer the form.

## Recording setup and alternate takes

1. Serve the new HTML fixture from the repository root. Keep the original [certificate form](fixtures/certificate.html) as the known Chrome model smoke test.

   ~~~sh
   node --input-type=module -e "import {createDemoServer} from './scripts/serve-offline-demo.mjs'; (await createDemoServer('team-doc/PB-034/fixtures')).listen(5174,'127.0.0.1')"
   ~~~

   Open [http://127.0.0.1:5174/payment-setup.html](http://127.0.0.1:5174/payment-setup.html). Prepare one extension build at a time and grant it page access from the toolbar. Enter contact email **alex@example.test** in Chrome. The Android [PDF](fixtures/android/narrative.pdf) supplies **Alex Example** and **Example University**. Use only these agreed fictional values in the main take.
2. Rehearse the Android import with the [Qwen developer build](../../apps/android/README.md), an API 35 emulator and a clean test library. Then rehearse explicit sharing and Chrome receipt on the same test Hub. The [offline import](VALIDATION-2026-11-23-ANDROID-QWEN.md) and [Android-to-Chrome sync](../PB-026/VALIDATION-2026-11-19.md) have separate prior evidence. To claim that the imported values travelled between devices, capture the same record leaving Android, appearing in Chrome Memory, and providing a suggestion. If this rehearsal fails, keep the Android clip local, seed the same fictional facts in Chrome before scanning and use the alternate caption “I confirm the fictional details in Chrome before filling the form.”
3. On iPad, use the experimental home-screen Web App on the physical device. Start with an unlocked synthetic vault. For the short demo, selecting a local sample and editing it is enough. Only use an offline model caption if that inference actually ran on camera. Keep the on-screen **iPad Web App · experimental** label. The Apple Foundation Models and native Firebase iOS path require their own evidence. If iPad footage is unavailable, use that slot for the Android [practice PDF](fixtures/android/preview-form.pdf). Show Name, School and Major in the preview using the PDF facts and the [fictional image](fixtures/android/android-narrative.png) for **Computer Science**. Approval and export footage need a rehearsal of the actual saved copy.
4. Record the source commit, browser version, extension build, actual model, result and elapsed time for each AI take. For Android record the emulator/API and APK. For iPad record the iPadOS version and Web App mode. Keep accounts, notifications and App Check material outside the frame. Confirm that the English captions are readable and the final package, judge instructions and video agree.

## Existing reference material

- [Chrome PB-005 and PB-007 setup and offline package](JUDGE-TESTING.md).
- [Previous Chrome review video details and hashes](VALIDATION-2026-11-22.md#英文演示成片). The 2:03 review export and SRT are on the recording workstation.
- [Android import and PDF preview evidence](VALIDATION-2026-11-23-ANDROID-QWEN.md).
- [Official competition rules](https://firebasehybridaihackathon.devpost.com/rules).
