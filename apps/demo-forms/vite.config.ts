import { defineConfig } from "vite";
import { resolve } from "node:path";
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        certificate: resolve(import.meta.dirname, "certificate.html"),
        independent: resolve(import.meta.dirname, "independent.html"),
        coverage: resolve(import.meta.dirname, "coverage.html"),
        labelVariants: resolve(import.meta.dirname, "label-variants.html"),
        controlled: resolve(import.meta.dirname, "controlled.html"),
        stepOne: resolve(import.meta.dirname, "step-one.html"),
        stepTwo: resolve(import.meta.dirname, "step-two.html"),
      },
    },
  },
});
