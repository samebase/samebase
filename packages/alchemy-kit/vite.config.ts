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
      // dashboard/src/cloudflare.ts names the built UI from its own folder, two below the package's
      // root. Its code is in an entry of lib/dashboard or in a shared chunk of lib/chunks: both are
      // two below the root too. scripts/dashboard/check-built-ui.ts checks it after a build.
      "dashboard/index": "dashboard/src/index.ts",
      "dashboard/cloudflare": "dashboard/src/cloudflare.ts",
      "dashboard/worker": "dashboard/src/worker.ts",
    },
    outDir: "lib",
    outputOptions: { chunkFileNames: "chunks/[name]-[hash].js" },
    // "type": "module" makes the ESM output `github-state.js`, the file that `publishConfig` names.
    fixedExtension: false,
    sourcemap: true,
    dts: { sourcemap: true },
  },
});
