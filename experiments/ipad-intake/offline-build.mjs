import {readdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {URL} from 'node:url';
export async function buildOfflineWorker(dist) {
  const files = [];
  async function walk(dir,prefix='') {for(const entry of await readdir(dir,{withFileTypes:true})) {
    if(entry.isDirectory()) await walk(join(dir,entry.name),prefix+entry.name+'/');
    else if(entry.name!=='offline-sw.js') files.push('/'+prefix+entry.name);
  }}
  await walk(dist);files.sort();
  const fingerprint=createHash('sha256');
  const worker=await readFile(new URL('./offline-sw.js',import.meta.url),'utf8');
  fingerprint.update(worker);
  const modelIdentity = createHash('sha256').update(await readFile(new URL('./model-probe/model-manifest.json',import.meta.url))).update('transformers.js@3.8.1;wasm-q4-single-thread').digest('hex').slice(0,16);
  fingerprint.update(modelIdentity);
  for(const file of files) fingerprint.update(await readFile(join(dist,file.slice(1))));
  const model=['config.json','generation_config.json','tokenizer.json','tokenizer_config.json','onnx/model_q4.onnx'].map(p=>'/models/qwen/'+p);
  const runtime=['transformers.js','ort-wasm-simd-threaded.jsep.mjs','ort-wasm-simd-threaded.jsep.wasm'].map(p=>'/model-runtime/'+p);
  const config={cache:'paperbridge-offline-'+fingerprint.digest('hex').slice(0,16),modelCache:'paperbridge-model-'+modelIdentity,assets:[...files,...model,...runtime]};
  await writeFile(join(dist,'offline-sw.js'),'const CONFIG = '+JSON.stringify(config)+';\n'+worker);
}
