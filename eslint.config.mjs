import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/.output/",
    "**/.wxt/",
    "**/dist/",
    "**/tmp/",
    "apps/extension/public/ocr/",
    "packages/contracts/src/validators.{js,d.ts}",
  ]),
  {
    files: ["**/*.{js,mjs}"],
    extends: [js.configs.recommended],
  },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
);
