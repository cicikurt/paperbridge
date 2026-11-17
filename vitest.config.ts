import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: {
    alias: Object.fromEntries(
      ["app", "app-check", "ai"].map((name) => [
        `firebase/${name}`,
        fileURLToPath(
          new URL(
            `./apps/extension/node_modules/firebase/${name}/dist/esm/index.esm.js`,
            import.meta.url,
          ),
        ),
      ]),
    ),
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "jsdom",
    restoreMocks: true,
  },
});
