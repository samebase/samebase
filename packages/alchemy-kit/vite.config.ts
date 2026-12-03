import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      "github-state": "src/github-state/GitHubState.ts",
      "deployment-run": "src/run-record/DeploymentRun.ts",
      "run-record": "src/run-record/RunRecord.ts",
      ui: "src/ui/ResourceTypeUI.ts",
      stack: "src/stack/StackDiagram.ts",
      "stack-comment": "src/stack-comment/StackComment.ts",
      cli: "src/cli.ts",
      // In lib/dashboard: dashboard/src/cloudflare.ts names the built UI from its own folder.
      "dashboard/index": "dashboard/src/index.ts",
      "dashboard/cloudflare": "dashboard/src/cloudflare.ts",
      // The Worker's `main` is the `import.meta.url` of this module.
      "dashboard/worker": "dashboard/src/worker.ts",
    },
    // dashboard/src/worker.ts imports the two entries above by the package's own name. Bundled,
    // they would move to a shared file in lib, outside the folder that names the built UI.
    deps: { neverBundle: [/^@samebase\/alchemy-kit\//] },
    outDir: "lib",
    // "type": "module" makes the ESM output `github-state.js`, the file that `publishConfig` names.
    fixedExtension: false,
    sourcemap: true,
    dts: { sourcemap: true },
  },
});
