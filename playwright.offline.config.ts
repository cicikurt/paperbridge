import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/release",
  workers: 1,
  timeout: 60000,
  outputDir: "tmp/offline-e2e",
  reporter: "list",
});
