export default {
  forbidden: [
    {
      name: "local-rules-no-public-results",
      severity: "error",
      from: {
        path: "^(packages/(test-fixtures/rules/|core/src/form-knowledge[.])|apps/extension/entrypoints/sidepanel/FormKnowledge[.])",
      },
      to: {
        path: "^apps/extension/(lib/public-|entrypoints/public-lookup/)",
        reachable: true,
      },
    },
    {
      name: "public-results-no-local-rules",
      severity: "error",
      from: {
        path: "^apps/extension/(lib/public-|entrypoints/public-lookup/)",
      },
      to: {
        path: "^(packages/(test-fixtures/rules/|core/src/form-knowledge[.])|apps/extension/entrypoints/sidepanel/FormKnowledge[.])",
        reachable: true,
      },
    },
    {
      name: "public-lookup-no-private-modules",
      severity: "error",
      from: {
        path: "^apps/extension/(lib/public-(query|cloud|lookup)([./-]|$)|entrypoints/public-lookup/)",
      },
      to: {
        path: "(^apps/extension/(lib/(memory|controller|hub-origin|hub-transport|sync-client|sync-types|local-ai|document-import|image-import|image-ocr|import-confirmation|dom)([./-]|$)|entrypoints/form([./-]|$)))|((^|/)node_modules/(dexie|tesseract[.]js)(/|$))",
        reachable: true,
      },
    },
    {
      name: "shared-no-products",
      severity: "error",
      from: { path: "^packages/(contracts|core)/" },
      to: { path: "^(apps|services|infra)/" },
    },
    {
      name: "fixtures-no-apps-or-services",
      severity: "error",
      from: { path: "^packages/test-fixtures/" },
      to: { path: "^(apps|services)/" },
    },
    {
      name: "demo-no-extension-android-or-hub",
      severity: "error",
      from: { path: "^apps/demo-forms/" },
      to: { path: "^(apps/(extension|android)|services/memory-hub)/" },
    },
    {
      name: "extension-no-android-or-hub",
      severity: "error",
      from: { path: "^apps/extension/" },
      to: { path: "^(apps/android|services/memory-hub)/" },
    },
  ],
  options: {
    doNotFollow: { path: "(^|/)node_modules/" },
    exclude: "(^|/)(node_modules|\\.wxt|\\.output|dist|tmp)/",
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "apps/extension/tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["types", "import", "default"],
    },
  },
};
