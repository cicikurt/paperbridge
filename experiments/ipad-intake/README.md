# PaperBridge iPad Web App preview

Use **New record** to type details yourself, or **Import a document** to save details with their source excerpts. The library is encrypted in the browser and stays on that device. The Build Hybrid AI submission uses the [Chrome test builds](../../team-doc/PB-034/JUDGE-TESTING.md) for its Firebase AI Logic and App Check demos.

## Start the preview on a computer

Run these commands from the repository root with Node.js 24 or newer and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
node experiments/ipad-intake/run.mjs build
node experiments/ipad-intake/run.mjs serve
```

Open `http://127.0.0.1:5188/` in a desktop browser to try the workflow right away. You should see **Library**, **Import**, and **Settings**.

## Open on an iPad

1. Connect the iPad and computer to the same Wi-Fi. Stop the desktop preview with Ctrl+C.
2. Start the HTTPS preview using one of these setups.

   - **You already have a trusted certificate.** Set `PB_IPAD_HOST` to the computer's Wi-Fi address and `PB_IPAD_CERT` and `PB_IPAD_KEY` to the PEM paths. Set `PB_IPAD_PORT` if you want a port other than 5188, then run `node experiments/ipad-intake/run.mjs serve`.
   - **You need a temporary certificate on Windows.** With OpenSSL available (included with Git for Windows), run the commands below. Use `ipconfig` to find the IPv4 address listed under the computer's Wi-Fi adapter. Transfer only the file at `ipadCa` to your test iPad. Open it, install its profile in Settings, then turn on trust under **Settings → General → About → Certificate Trust Settings**. Keep the server and CA keys on the computer, and remove the trial profile after testing. [Apple's certificate instructions](https://support.apple.com/en-us/102390)

     ```powershell
     $trialAddress = Read-Host 'Computer Wi-Fi IPv4 address'
     $ipadPreview = ./experiments/ipad-intake/https-setup.ps1 -IpAddress $trialAddress | ConvertFrom-Json
     . $ipadPreview.environment
     $ipadPreview.url
     $ipadPreview.ipadCa
     node experiments/ipad-intake/run.mjs serve
     ```

3. In iPad Safari, open the HTTPS address printed by the computer. You can use the app in Safari or install it first from **Share → Add to Home Screen**. If **Open as Web App** appears, leave it on and tap **Add**. Open PaperBridge from its new icon before creating your library, and use the same icon when reopening it. [Apple's Home Screen instructions](https://support.apple.com/en-gb/guide/ipad/ipad8f1f7a29/27/ipados/27)

## Create your first record

1. In **Library**, enter and confirm a passphrase of at least 12 characters, then tap **Create library**. Choose a person or tap **Skip for now**.
2. Tap **New record**. Give it a title and type your first **Field name** and **Value**, such as `Availability` and `Saturday mornings`. Tap **Add field** if you have another detail.
3. Tap **Save record**. The record appears in **Library**. Tap **View and edit** to check the values and the **Entered by you** source label.

## Try the filmed workflow

1. Save a fictional UTF-8 file named `Volunteer orientation.txt` in Files with these two lines. The repository also includes a ready-to-download [fictional TXT sample](../../team-doc/PB-034/fixtures/ipad-record.txt).

   ```text
   Availability: Saturday mornings
   Equipment needed: External keyboard
   ```

2. In **Library**, enter and confirm a passphrase and tap **Create library**. Under **Who are these records for?**, enter a fictional display name, choose **Me**, and tap **Save preference**.
3. Tap **Import → Choose a document**, and pick the TXT file. Compare the suggestions with the source, select the two details, confirm the person and record title, and tap **Save 2 selected details**.
4. Reopen the app from the same Home Screen icon, unlock the library, and tap **View and edit** on the saved record. Change the Availability value to `Sunday mornings` and tap **Save changes**. The saved value is now Sunday and the preserved excerpt still reads `Availability: Saturday mornings`.

TXT and text PDFs can be reviewed without a model download. PNG and JPEG use browser OCR on compatible devices. The library opens offline after the service worker caches the app on its first connected visit. This release is a local Web App preview. The optional Memory Hub in the demo is shown for Chrome and Android. The native iPadOS app and Apple Foundation Models integration are outside this preview.

## Optional on-device extraction

The review screen can run a small Transformers.js model in a browser worker when the local server has the assets. Choose **Find more details on this device** to use it. The optional assets total about 815 MB including the runtime. To prepare them, run `npm ci --prefix experiments/ipad-intake/model-probe` and `python experiments/ipad-intake/model-probe/download.py`, then restart the preview server. The downloader fetches a pinned model revision. Use **Settings → Offline use → Download offline files** to cache these files for offline inference. The TXT walkthrough above uses the labels already present in the file.
