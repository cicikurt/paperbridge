import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'PaperBridge',
    action: { default_title: 'PaperBridge' },
    permissions: ['sidePanel'],
  },
});
