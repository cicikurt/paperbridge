export {};
const panel = document.createElement('section');
panel.id = 'pwa-install';
panel.className = 'offline-setup';
panel.innerHTML = `<h3>Add to Home Screen</h3>
<p id="pwa-mode" role="status"></p><p id="pwa-network" role="status"></p>
<ol id="pwa-install-steps"><li>Open this address in Safari on your iPad.</li><li>Tap Share, then Add to Home Screen. Expand the action list if needed.</li><li>If Open as Web App appears, leave it on and tap Add.</li><li>Open PaperBridge from the new icon. Unlock your library, then set up offline use in that window.</li></ol>
<p>The Home Screen icon opens PaperBridge. Download offline files separately in Offline use.</p>
<p>Save an encrypted backup before clearing Safari website data or switching windows.</p>
<a href="https://support.apple.com/guide/ipad/ipad8f1f7a29/ipados" target="_blank" rel="noopener noreferrer">Apple’s Home Screen instructions</a>`;
(document.getElementById('app-settings') ?? document.querySelector('main'))?.append(panel);
const standalone = window.matchMedia('(display-mode: standalone)');
function update() {
  const installed = standalone.matches || (navigator as Navigator & {standalone?: boolean}).standalone === true;
  document.body.dataset.installedApp = String(installed);
  panel.querySelector<HTMLOListElement>('#pwa-install-steps')!.hidden = installed;
  panel.querySelector('#pwa-mode')!.textContent = installed ? 'Open in a Home Screen app window.' : 'Open in Safari. You can add a Home Screen shortcut below.';
  panel.querySelector('#pwa-network')!.textContent = navigator.onLine ? 'Device online.' : 'Device offline. Saved records and previously downloaded files are available.';
}
standalone.addEventListener('change',update);
window.addEventListener('online',update);
window.addEventListener('offline',update);
window.addEventListener('pageshow',update);
update();
