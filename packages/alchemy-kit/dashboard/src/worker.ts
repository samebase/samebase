// The dashboard as a ready Worker, for a stack that needs no Worker class of its own. Cloudflare
// Access lets in the members of the Cloudflare account that the stack deploys to, the stacks come
// from the account's state store, and a Durable Object keeps the UI state. This module is the
// Worker's `main`: Alchemy bundles it for workerd, so it imports nothing of a stack.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import {
  AccessGate,
  CloudflareStateStore,
  dashboardWorkerProps,
  DurableObjectUiState,
} from "./cloudflare.ts";
import { alchemyDashboard } from "./index.ts";

/** The name of the Worker and of its Access application, which the sign-in page shows. */
const NAME = "alchemy-dashboard";

export default class Dashboard extends Cloudflare.Worker<Dashboard>()(
  "Dashboard",
  Effect.gen(function* () {
    const { accountId } = yield* Cloudflare.CloudflareEnvironment.current;
    return {
      ...dashboardWorkerProps,
      main: import.meta.url,
      name: NAME,
      access: {
        name: NAME,
        policies: [
          { decision: "allow" as const, include: [{ cloudflareAccountMember: accountId }] },
        ],
        // Only the "Cloudflare" login method, with no method picker.
        allowedIdps: [
          Cloudflare.Access.IdentityProvider.lookup({ type: "cloudflare" }).identityProviderId,
        ],
        autoRedirectToIdentity: true,
      },
    };
  }),
  alchemyDashboard().pipe(
    Effect.provide(Layer.mergeAll(CloudflareStateStore(), AccessGate, DurableObjectUiState)),
  ),
) {}
