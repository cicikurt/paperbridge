# PaperBridge iPad Web App preview

This preview lets you open a document, choose the details to save, and find the source excerpt again after editing a saved value. The library is encrypted in the browser and stays on that device. The Build Hybrid AI submission uses the [Chrome test builds](../../team-doc/PB-034/JUDGE-TESTING.md) for its Firebase AI Logic and App Check demos.

## Run locally

From the repository root, with Node.js 24 or newer and the repository's pnpm version:

```sh
pnpm install --frozen-lockfile
node experiments/ipad-intake/run.mjs build
node experiments/ipad-intake/run.mjs serve
```

Open `http://127.0.0.1:5188/` in a desktop browser. For an iPad on the same Wi-Fi, serve over HTTPS with a certificate the iPad already trusts. Set `PB_IPAD_HOST` to the computer's LAN address, `PB_IPAD_CERT` and `PB_IPAD_KEY` to the PEM paths, and optionally `PB_IPAD_PORT`. Open that HTTPS URL in Safari. Tap **Share → Add to Home Screen → Add**, then launch PaperBridge from its Home Screen icon. Use the same URL and launch method when you reopen the library. [Apple's instructions](https://support.apple.com/guide/ipad/ipad8f1f7a29/ipados)

For a Windows-only LAN trial with a temporary local certificate, run `./experiments/ipad-intake/https-setup.ps1 -IpAddress <LAN-IP>` in PowerShell. It prints the exact URL and an `environment` path. Dot-source that file in the PowerShell session that will run `node experiments/ipad-intake/run.mjs serve`. If you control the test iPad and choose to trust the local CA, transfer only the file at the printed `ipadCa` path to it. Open the certificate to install its profile, then enable trust under **Settings → General → About → Certificate Trust Settings**. Remove the trial profile from the test iPad afterward. Keep the server key and CA key on the computer.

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
