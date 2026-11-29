import { cp, copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { URL } from 'node:url';
/** Copy only public install assets. Credentials and user library never enter dist. */
export async function copyPwaAssets(dist) {
  await mkdir(dist,{recursive:true});
  await copyFile(new URL('./pwa/manifest.webmanifest',import.meta.url),join(dist,'manifest.webmanifest'));
  await cp(new URL('./pwa/icons/',import.meta.url),join(dist,'icons'),{recursive:true});
}
