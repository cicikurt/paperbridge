# PaperBridge iPad Web App preview

Keep a small library of details on your iPad. Type a record yourself or save details from a document with their source excerpts. The library is encrypted and stored in the browser.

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

## Import a file

1. Save a fictional UTF-8 file named `Volunteer orientation.txt` in Files with these two lines. The repository also includes a ready-to-download [fictional TXT sample](../../team-doc/PB-034/fixtures/ipad-record.txt).

   ```text
   Availability: Saturday mornings
   Equipment needed: External keyboard
   ```

2. With the library unlocked, tap **Import → Choose a document** and pick the TXT file. Compare the two details with the source, select them, and choose a person and record title. Tap **Save 2 selected details**.
3. In **Library → View and edit**, change Availability to `Sunday mornings` and tap **Save changes**. You can still read `Availability: Saturday mornings` in the original excerpt.

The preview also accepts text PDFs and printed PNG or JPEG images on compatible devices. Open it once while connected so the library can reopen offline.

## Find a detail missing from the review

If a detail is written in a sentence and didn't appear in the review, tap **Find more details on this device**. Review the suggestions before saving.

<details>
<summary>Set up the optional download (about 815 MB)</summary>

Run `npm ci --prefix experiments/ipad-intake/model-probe` and `python experiments/ipad-intake/model-probe/download.py`, then restart the preview server. To use it offline, open **Settings → Offline use → Download offline files**.

</details>
