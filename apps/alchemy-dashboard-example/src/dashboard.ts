// The dashboard Worker. Alchemy bundles this module for workerd, so its settings come through Effect's
// Config, which Alchemy reads from the deploying shell and keeps for the Worker. Cloudflare Access
// lets in the members of the Cloudflare account that the stack deploys to.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { alchemyDashboard } from "@samebase/alchemy-kit/dashboard";
import {
  AccessGate,
  CloudflareStateStore,
  dashboardWorkerProps,
  DurableObjectUiState,
  PublicGate,
} from "@samebase/alchemy-kit/dashboard/cloudflare";
import * as Alchemy from "alchemy";
import { Config, Effect, Layer, Option } from "effect";

/** A variable of the deploying shell, or undefined when it is missing or blank. */
const optional = (name: string) =>
  Config.option(Config.String(name)).pipe(
    Config.map((value) => Option.getOrUndefined(value)?.trim() || undefined),
  );

/** `true` deploys a dashboard without Cloudflare Access, which anyone with its URL can open. */
const allowPublic = Config.Boolean("DASHBOARD_ALLOW_PUBLIC").pipe(Config.withDefault(false));

export default class Dashboard extends Cloudflare.Worker<Dashboard>()(
  "Dashboard",
  Effect.gen(function* () {
    const domain = yield* optional("DASHBOARD_DOMAIN");
    // The preview of a pull request is a Worker of its own, with the stage in its name. The name
    // `alchemy-dashboard` belongs to the stack of github.com/samebase/alchemy-dashboard.
    const { stage } = yield* Alchemy.Stack;
    const name =
      (yield* optional("DASHBOARD_NAME")) ??
      (/^pr-\d+$/.test(stage) ? `alchemy-dashboard-${stage}` : "alchemy-dashboard-main");
    const { accountId } = yield* Cloudflare.CloudflareEnvironment.current;
    return {
      ...dashboardWorkerProps,
      main: import.meta.url,
      name,
      ...(domain === undefined ? { workersDev: true } : { domain, workersDev: false }),
      ...((yield* allowPublic)
        ? {}
        : {
            access: {
              // The sign-in page shows this name: "Log in to alchemy-dashboard-main".
              name,
              policies: [
                { decision: "allow" as const, include: [{ cloudflareAccountMember: accountId }] },
              ],
              // Only the "Cloudflare" login method, with no method picker.
              allowedIdps: [
                Cloudflare.Access.IdentityProvider.lookup({ type: "cloudflare" })
                  .identityProviderId,
              ],
              autoRedirectToIdentity: true,
            },
          }),
    };
  }),
  Effect.gen(function* () {
    const secretsStoreId = yield* optional("ALCHEMY_SECRETS_STORE_ID");
    const secretsStoreName = yield* optional("ALCHEMY_SECRETS_STORE_NAME");
    const store = CloudflareStateStore({
      worker: yield* optional("ALCHEMY_STATE_STORE_WORKER"),
      secretsStore:
        secretsStoreId === undefined
          ? secretsStoreName === undefined
            ? undefined
            : { name: secretsStoreName }
          : { storeId: secretsStoreId },
    });
    const gate = (yield* allowPublic) ? PublicGate : AccessGate;
    return yield* alchemyDashboard().pipe(
      Effect.provide(Layer.mergeAll(store, gate, DurableObjectUiState)),
    );
  }),
) {}
