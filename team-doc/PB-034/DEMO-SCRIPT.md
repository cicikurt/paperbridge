# PaperBridge demo script

English captions are the primary narration. Film a fresh Chrome profile with fictional records. The timecodes are targets for a cut of 2:50, with ten seconds available before the three-minute limit.

| Time | Screen action | English captions | Evidence to check |
| --- | --- | --- | --- |
| 0:00–0:15 | Show the empty practice certificate form with the PaperBridge sidebar. | PaperBridge helps you reuse facts you have confirmed when filling out forms. Each suggestion gives you a value to review and a source to check. | Local practice page and visible sidebar. Both form inputs start empty. |
| 0:15–0:34 | In Memory, confirm a fictional name and email, then switch to Task and scan. | I saved a fictional name and email in this browser. PaperBridge recognizes the email field. The certificate name still needs a match. | Confirmed fact records. Deterministic email only on the first scan. |
| 0:34–1:10 | In the PB-005 build, select **Resolve ambiguous fields with local AI**. Preserve real frames before and after inference. | Firebase AI Logic runs the match on this device. PaperBridge found a possible match for the certificate name. I can check the saved fact before filling it. | Candidate-generated local result. Show the on-device status and an opened source while the name input remains empty. If shortened, caption the elapsed time. |
| 1:10–1:32 | Review the values, select disclosure consent and click **Fill approved fields**. Show the two values and read-back status. | I review both values and approve sharing them with this page. PaperBridge fills the selected fields and reads them back. | Compare the visible values with both reviewed suggestions. Show read-back status. |
| 1:32–1:50 | Edit the certificate name manually. Select **Undo last fill** and show the form again. | I changed the name myself. Undo keeps my edit and restores the email field. | The edited name stays and the email is empty. |
| 1:50–2:30 | Label the switch to the PB-007 build. Open Public lookup, choose **General student enrollment status**, and show **Exact public prompt** before clicking **Send public question** once. | Public lookup uses a separate build in this demo. I can read the exact catalogue question before I send it. Firebase AI Logic returns the public answer independently of my saved facts. | English preview, one matching generation request, real cloud result and visible `IN_CLOUD`. Show Search citations only if the recorded build actually returns and displays them. |
| 2:30–2:50 | Show the Chrome testing instructions and explain package modes. | The offline package shows the basic form flow. The two AI test builds use the same candidate source and have separate setup steps. See the testing instructions for the model and cloud requirements. | Version and test entry agree with the final submission. |

## Recording checklist

- Use [the certificate fixture](fixtures/certificate.html) for both the before and after shots. Suggested values are `Avery Example`, `avery@example.test` and the manual edit `Avery Edited`.
- Capture the browser window with only the fictional form, the sidebar and the product lookup page. Keep browser accounts, developer consoles, project settings, local profile paths and App Check material outside the recording.
- Log the source commit, Chrome version, extension mode and exact result for every take. Preserve and label any genuine failure shown in a rehearsal.
- During playback, verify that each caption fits, the labels and values remain legible, and the published claims agree with the verified candidate. Record the final duration and SHA-256.
