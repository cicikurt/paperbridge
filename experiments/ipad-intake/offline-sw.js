/* global CONFIG, caches, self, fetch, URL, Response */
/* CONFIG is generated from the actual build. Never cache private requests or Hub traffic. */
let preparing;
const assetCache = path => caches.open(CONFIG.modelCache && (path.startsWith('/models/') || path.startsWith('/model-runtime/')) ? CONFIG.modelCache : CONFIG.cache);
async function cacheShell() {
  const cache=await caches.open(CONFIG.cache);
  for(const path of CONFIG.assets) {
    if(path.startsWith('/models/') || path.startsWith('/model-runtime/') || path==='/model-info') continue;
    if(await cache.match(path)) continue;
    const response=await fetch(path,{cache:'no-store',credentials:'omit'});
    if(!response.ok || response.type==='opaque') throw new Error('App shell unavailable');
    await cache.put(path,response);
  }
}
self.addEventListener('install',event=>event.waitUntil((async()=>{await cacheShell();await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
async function ready(cache) {
  if(!await cache.match('/model-info')) return false;
  for(const path of CONFIG.assets) if(!await (await assetCache(path)).match(path)) return false;
  return true;
}
async function prepare(port) {
  const cache=await caches.open(CONFIG.cache);
  // A previous partial preparation is not advertised as complete.
  await cache.delete('/model-info');
  const info=await fetch('/model-info',{cache:'no-store',credentials:'omit'});
  if(!info.ok || !(await info.clone().json()).ready) throw new Error('Model files are not ready on the computer');
  for(let i=0;i<CONFIG.assets.length;i++) {
    const path=CONFIG.assets[i];
    const storage=await assetCache(path);
    if(!await storage.match(path)) {
      const response=await fetch(path,{cache:'no-store',credentials:'omit'});
      if(!response.ok || response.type==='opaque') throw new Error('Asset download failed');
      await storage.put(path,response);
    }
    port.postMessage({type:'progress',completed:i+1,total:CONFIG.assets.length});
  }
  await cache.put('/model-info',info);
  return ready(cache);
}
self.addEventListener('message',event=>{
  const port=event.ports[0]; if(!port) return;
  event.waitUntil((async()=>{
    try {
      if(event.data?.type==='prepare') {
        if(preparing) {port.postMessage({type:'error',message:'Preparation already running'});return;}
        preparing=prepare(port);
        try {port.postMessage({type:'ready',ready:await preparing});} finally {preparing=undefined;}
      } else if(event.data?.type==='status') port.postMessage({type:'ready',ready:await ready(await caches.open(CONFIG.cache))});
    } catch {port.postMessage({type:'error',message:'Download interrupted or browser storage insufficient. Partial files retained for retry; offline readiness not confirmed.'});}
  })());
});
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin||url.search) return;
  const path=url.pathname==='/'?'/index.html':url.pathname;
  if(path!=='/model-info'&&!CONFIG.assets.includes(path)) return;
  event.respondWith((async()=>{
    const cache=await caches.open(CONFIG.cache);
    if(path==='/model-info') {
      if(await ready(cache)) {
        const info=await (await cache.match(path)).json();
        return new Response(JSON.stringify({...info,offlineReady:true}),{headers:{'Content-Type':'application/json'}});
      }
      return fetch(event.request);
    }
    const cached=await (await assetCache(path)).match(path);
    return cached || fetch(event.request);
  })());
});
