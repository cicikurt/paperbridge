export default {
  forbidden: [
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
