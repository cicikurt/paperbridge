import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {copyPwaAssets} from './pwa-build.mjs';
import {buildOfflineWorker} from './offline-build.mjs';
test('install assets are local, dimensioned and included in offline build; shell updates retain model cache identity',async()=>{
 const dist=await mkdtemp(join(tmpdir(),'pb-pwa-'));
 try {
  await copyPwaAssets(dist);await writeFile(join(dist,'index.html'),'<main>synthetic shell</main>');
  const manifest=JSON.parse(await readFile(join(dist,'manifest.webmanifest'),'utf8'));
  assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/');assert.equal(manifest.scope,'/');
  for(const [file,size] of [['icon-192.png',192],['icon-512.png',512],['apple-touch-icon.png',180]]) {
   const png=await readFile(join(dist,'icons',file));
   assert.equal(png.subarray(1,4).toString(),'PNG');assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);
  }
  await buildOfflineWorker(dist);
  const config=async()=>JSON.parse((await readFile(join(dist,'offline-sw.js'),'utf8')).split('\n')[0].slice('const CONFIG = '.length,-1));
  const first=await config();
  for(const path of ['/manifest.webmanifest','/icons/icon-192.png','/icons/icon-512.png','/icons/apple-touch-icon.png']) assert.ok(first.assets.includes(path));
  assert.ok(first.assets.every(path=>path.startsWith('/') && !path.startsWith('/v1/')));
  await writeFile(join(dist,'index.html'),'<main>new synthetic shell</main>');await buildOfflineWorker(dist);
  const next=await config();assert.notEqual(next.cache,first.cache);assert.equal(next.modelCache,first.modelCache);
 } finally {await rm(dist,{recursive:true,force:true});}
});
