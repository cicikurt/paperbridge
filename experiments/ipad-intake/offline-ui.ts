export {};
const section = document.createElement('section');
section.className = 'offline-setup';
section.innerHTML = `
<details>
  <summary>Offline use</summary>
  <p>The library can reopen offline after first use. To use the optional model offline, download about 815 MB from the computer running this preview.</p>
  <div class="offline-actions">
    <button type="button" id="offline-prepare">Download offline files</button>
    <button type="button" id="offline-check" class="secondary">Check saved files</button>
  </div>
  <p id="offline-status" role="status">Checking offline files…</p>
</details>`;
document.querySelector('main')!.prepend(section);
const button=section.querySelector<HTMLButtonElement>('button')!;
const status=section.querySelector<HTMLElement>('#offline-status')!;
let worker: ServiceWorker | undefined;
let busy = false;
const check = section.querySelector<HTMLButtonElement>('#offline-check')!;
function state(value: string) {
  section.dataset.offlineState = value;
  button.textContent = value === 'ready' ? 'Repair offline files' : 'Download offline files';
  window.dispatchEvent(new CustomEvent('paperbridge-offline-state', {detail:value}));
}
state('checking');
function request(type:'prepare'|'status'): Promise<void> {
  return new Promise((resolve,reject)=>{
    if(!worker) {reject(new Error('offline unavailable'));return;}
    const channel=new MessageChannel();
    const timer=setTimeout(()=>{channel.port1.close();reject(new Error('timeout'));},type==='status'?15000:15*60*1000);
    channel.port1.onmessage=({data})=>{
      if(data?.type==='progress') {status.textContent=`Downloading file ${data.completed} / ${data.total}. Keep PaperBridge open.`;return;}
      clearTimeout(timer);channel.port1.close();
      if(data?.type==='ready') {state(data.ready?'ready':'missing');status.textContent=data.ready?'Ready for offline extraction. Choose Find more details when you want to use the model.':'The library can open offline. Download the model to extract more details offline.';resolve();}
      else {reject(new Error('prepare failed'));}
    };
    worker.postMessage({type},[channel.port2]);
  });
}
button.onclick=async()=>{
  if(busy) return; busy=true; check.disabled=true;
  button.disabled=true;state('preparing');status.textContent='Preparing download. Keep PaperBridge open…';
  try {await request('prepare');} catch {state('error');status.textContent='Download incomplete. Check your connection or free space, then resume. Files already saved will be reused.';}
  finally {busy=false;check.disabled=false;button.disabled=!worker;}
};
button.disabled=true;
async function inspect() {
  if(busy) return;
  busy=true; check.disabled=true; button.disabled=true; state('checking');
  status.textContent='Checking saved files…';
  try {
    if(!('serviceWorker' in navigator) || !isSecureContext) throw new Error('UNSUPPORTED');
    const registration = await Promise.race([
      navigator.serviceWorker.register('/offline-sw.js',{scope:'/',updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready),
      new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('TIMEOUT')),15000)),
    ]);
    worker=registration.active ?? undefined;
    await request('status');
  } catch {
    state('unavailable');
    status.textContent='Offline status unavailable. Reconnect to the computer over trusted HTTPS and select Check saved files.';
  } finally {busy=false;check.disabled=false;button.disabled=!worker;}
}
check.onclick=()=>void inspect();
window.addEventListener('pageshow',()=>void inspect());
window.addEventListener('online',()=>void inspect());
void inspect();
