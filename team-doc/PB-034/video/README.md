# PaperBridge product demonstration

Watch the [2:42 PaperBridge demo](PaperBridge-demo.mp4) or download the [English captions](PaperBridge-demo.en.srt).

| Time | What to watch |
| --- | --- |
| 0:00 | The animated introduction explains how PaperBridge helps reuse checked details across different web forms. At 0:08, a school-form example in the native Chrome window introduces Firebase AI Logic and the side panel. |
| 0:20 | The certificate check finds an email. The Chrome model adds the saved name. The user opens its source, approves the fill and sees both values verified. |
| 0:52.75 | In a separate Chrome test build, the unanswered status field opens a preselected public question. The full Chrome window shows the question, send action and Gemini response. |
| 1:20.25 | Both builds use Firebase AI Logic with App Check. Personal details are matched in Chrome on the device. The cloud model receives the approved public question, with saved details and form answers excluded. |
| 1:42.50 | A diagram shows the optional computer hub syncing approved Chrome and Android records. An email address example illustrates how the user can review conflicting edits. |
| 1:54.50 | A rule-based example shows undo keeping the user's manual edit. |
| 2:02.25 | Manual offline saving in the Android emulator. |
| 2:13.25 | The iPadOS Web App saves an edit and shows the original source excerpt. |
| 2:32.50 | The independent end card points viewers to the Chrome sample form and the testing guide. |

The two AI flows were recorded in separate Chrome test builds. The on-device run used Chrome's `v3Nano` component in an F drive profile. The first-use and undo examples were captured in a browser test. [Evidence and release checks](../VIDEO-HANDOFF.md) · [Judge reproduction](../JUDGE-TESTING.md)

## Rebuild the submission cut

`final-source/` contains the matching timeline, renderer, trimmed image and video assets, and local English narration WAVs. The renderer recreates the captioned MP4 and English SRT. The Windows Game Bar originals stay outside the repository. The local inference wait is shortened in the edit and the native sidebar's debug-build suffix is masked.

```powershell
python -m pip install Pillow==11.3.0 imageio-ffmpeg==0.6.0
python team-doc/PB-034/video/final-source/render.py --output tmp/PaperBridge-demo-rebuilt.mp4
```

The renderer uses KittenTTS Luna narration supplied as WAV files. [Narration model and license](https://huggingface.co/KittenML/kitten-tts-nano-0.8-int8)

## Earlier review cut

The [59-second Chrome review cut](PaperBridge-review.mp4) follows a campus job form from reuse and approval to an unfamiliar field. It includes original title animation, captured product UI, local English neural narration and [English subtitles](PaperBridge-review.en.srt). The [video handoff](../VIDEO-HANDOFF.md) identifies the missing footage and release checks. The [full submission script](../DEMO-SCRIPT.md) covers the longer cut.

### Archived footage and evidence

| Source | What the footage shows |
| --- | --- |
| `media/chrome.mp4` | The practice payment form and actual extension views captured in an isolated Chromium profile. The source clip places two real UI views side by side and cuts between observed states. With fictional records, rules suggest the university and email. The form remains blank until consent. The extension reads both values back, and conditional undo keeps the manually edited university and clears the email. |
| `media/w9.webm` | Actual PB-007 recording. The W-9 question is selected around 1.8s and sent around 6.2s. App Check returns HTTP 403 around 7.1s. The model generation endpoint receives zero requests. The review cut shows this outcome. |
| `media/ipad-desktop.mp4` and `media/08.wav` | Optional archive from the earlier review. Desktop Chromium shows the experimental iPad Web App saving, editing and moving a record to Trash. |
| `media/01.wav` through `media/07.wav` | Independent English narration stems, synthesized locally at 24 kHz with the Luna voice at 1.13 nominal speed. Approval and undo delivery were eased for clarity. Speech averages about 170 words per minute across the seven stems. [KittenTTS Nano 0.8 INT8 model and license](https://huggingface.co/KittenML/kitten-tts-nano-0.8-int8) |

The 59-second rehearsal predates the verified Chrome model runs. Use the submission cut above for the successful on-device and cloud recordings. [Competition rules](https://firebasehybridaihackathon.devpost.com/rules)

### Render the archived cut

Edit the scene text, duration, crop and source offset in `timeline.json`. Replace a voice take by saving it as `media/<scene ID>.wav` and updating that scene's `voice` text. Timing is derived from the WAV length. Replace a capture via the scene's `file`, `clipStart` and `clipSeconds`. Each scene can be reordered as a unit.

From the repository root:

```powershell
python -m pip install Pillow==11.3.0 imageio-ffmpeg==0.6.0
python team-doc/PB-034/video/render.py
```

The renderer outputs H.264/AAC MP4 with burned-in captions and a separate SRT. To use the FFmpeg and fonts of another editing machine, set `IMAGEIO_FFMPEG_EXE`, `PB_VIDEO_FONT` or `PB_VIDEO_BOLD_FONT` as needed. The Python renderer uses independently replaceable scene, media, narration and caption layers. [Remotion video and audio workflow reference](https://www.remotion.dev/docs/video-and-audio)

### Replace the archived narration and highlights

`timeline.review-v2.json` adds the architecture scene and named highlights. `media/architecture.wav` is replaceable English reference narration generated with Microsoft Zira. To replace any line, replace that scene's WAV and update its `voice` text. Keep the take within the scene after `voiceStart`. The SRT is generated from the updated take and text.

Each highlight has a `label`, a scene-relative `time` range in seconds and a `box` of `[x, y, width, height]` in source pixels after any crop. Change or remove a highlight in the JSON to change or remove it from the next render.

```powershell
python team-doc/PB-034/video/render.py --timeline team-doc/PB-034/video/timeline.review-v2.json --output tmp/PaperBridge-picture.mp4 --clean --edit-tracks
```

This exports a muted picture without added highlights or burned captions, an aligned 48 kHz WAV, an English SRT, marker CSV, a voice script and an XML interchange timeline. The XML references the picture and WAV at their current paths. After moving the files, relink them in the editor or regenerate the XML with `postproduction.py <timeline> <picture> <narration> <xml>`. Import the SRT separately.
