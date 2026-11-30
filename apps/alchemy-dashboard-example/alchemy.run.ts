// A stack with one Worker: the dashboard of @samebase/alchemy-dashboard (src/dashboard.ts) for the
// account's Alchemy state store, which also holds this stack's state. A run needs a Cloudflare login
// (`alchemy login`) or CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import Dashboard from "./src/dashboard.ts";

const stateStoreWorker = process.env["ALCHEMY_STATE_STORE_WORKER"]?.trim() || undefined;

export default Alchemy.Stack(
  "alchemy-dashboard",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(stateStoreWorker === undefined ? {} : { workerName: stateStoreWorker }),
  },
  Effect.gen(function* () {
    const dashboard = yield* Dashboard;
    return { url: dashboard.url };
  }),
);
