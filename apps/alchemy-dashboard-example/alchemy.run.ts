// A stack with one Worker: the dashboard of @samebase/alchemy-dashboard (src/dashboard.ts) for the
// account's Alchemy state store, which also holds this stack's state. .github/workflows/alchemy.yml
// runs it from this folder through the shared alchemy-deploy.yml: the stage `prod` on each push to
// main, and the stage `pr-<number>` on each pull request that changes the dashboard, a Worker of
// its own that `alchemy destroy` deletes when the pull request closes.
//
// The stack name is the repository and the folder of this file. In a copy of this folder, write
// your own. A run needs a Cloudflare login (`alchemy login`) or CLOUDFLARE_API_TOKEN and
// CLOUDFLARE_ACCOUNT_ID.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import Dashboard from "./src/dashboard.ts";

const stateStoreWorker = process.env["ALCHEMY_STATE_STORE_WORKER"]?.trim() || undefined;

export default Alchemy.Stack(
  "samebase/samebase/apps/alchemy-dashboard-example",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(stateStoreWorker === undefined ? {} : { workerName: stateStoreWorker }),
  },
  Effect.gen(function* () {
    const dashboard = yield* Dashboard;
    return { url: dashboard.url };
  }),
);
