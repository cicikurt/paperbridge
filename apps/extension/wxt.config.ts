import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: ({ mode }) => ({
    name: "PaperBridge",
    action: { default_title: "PaperBridge" },
    commands: {
      _execute_action: {
        suggested_key: { default: "Ctrl+Shift+Y" },
        description: "Open PaperBridge for this page",
      },
    },
    permissions: ["sidePanel", "activeTab", "scripting"],
    ...(mode === "pb007-debug" && {
      host_permissions: [
        "https://content-firebaseappcheck.googleapis.com/*",
        "https://firebasevertexai.googleapis.com/*",
      ],
    }),
  }),
});
