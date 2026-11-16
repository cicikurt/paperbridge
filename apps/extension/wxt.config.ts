import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "PaperBridge",
    action: { default_title: "PaperBridge" },
    commands: {
      _execute_action: {
        suggested_key: { default: "Ctrl+Shift+Y" },
        description: "Open PaperBridge for this page",
      },
    },
    permissions: ["sidePanel", "activeTab", "scripting"],
  },
});
