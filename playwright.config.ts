import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 60000,
  outputDir: "tmp/e2e-results",
  reporter: "list",
  webServer: {
    command: "pnpm dev:demo -- --port 5173",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: false,
  },
});
