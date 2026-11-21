import { defineConfig } from "wxt";
import process from "node:process";
import { prepareOcrAssets } from "../../scripts/prepare-ocr-assets.mjs";

function hubHost(mode: string) {
  if (mode !== "pb008-debug") return "";
  const host = process.env.PB008_HUB_HOST ?? "127.0.0.1";
  const parts = host.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^(0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255)) {
    throw new Error("PB008_HUB_HOST must be an IPv4 address");
  }
  return host;
}

export default defineConfig({
  hooks: { "build:before": async () => { await prepareOcrAssets(); } },
  modules: ["@wxt-dev/module-react"],
  vite: ({ mode }) => {
    const host = hubHost(mode);
    return {
      define: { __PB008_HUB_ORIGIN__: JSON.stringify(host ? `https://${host}:8443` : "") },
    };
  },
  manifest: ({ mode }) => ({
    name: "PaperBridge",
    ...(mode === "pb042" && { version: "0.1.1" }),
    action: { default_title: "PaperBridge" },
    commands: {
      _execute_action: {
        suggested_key: { default: "Ctrl+Shift+Y" },
        description: "Open PaperBridge for this page",
      },
    },
    permissions: ["sidePanel", "activeTab", "scripting", ...(mode === "offline" ? [] : ["alarms" as const])],
    ...(mode !== "offline" && { optional_host_permissions: ["https://*/*"] }),
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';" },
    ...(mode === "pb005-debug" && {
      name: "PaperBridge M1 — App Check Debug",
      host_permissions: ["https://content-firebaseappcheck.googleapis.com/*"],
    }),
    ...(mode === "pb008-debug" && {
      host_permissions: [`https://${hubHost(mode)}:8443/*`],
    }),
    ...(mode === "pb007-debug" && {
      host_permissions: [
        "https://content-firebaseappcheck.googleapis.com/*",
        "https://firebasevertexai.googleapis.com/*",
      ],
    }),
  }),
});
