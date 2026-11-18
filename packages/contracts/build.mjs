import { copyFileSync } from "node:fs";
import { URL } from "node:url";
for (const file of ["validators.js", "validators.d.ts"]) {
  copyFileSync(
    new URL(`./src/${file}`, import.meta.url),
    new URL(`./dist/${file}`, import.meta.url),
  );
}
