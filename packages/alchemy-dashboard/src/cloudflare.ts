// The dashboard on Cloudflare: the layers and props that an app's own `Cloudflare.Worker` class
// gives `alchemyDashboard()`. This module runs at deploy and in the Worker, so it imports no Node
// module.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Output from "alchemy/Output";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { verifyAccessToken } from "./accessJwt.ts";
import { AlchemyState, Gate } from "./services.ts";
import {
  DEFAULT_STATE_STORE_WORKER,
  stateStoreClient,
  stateStoreSecretName,
} from "./stateStore.ts";

/**
`AlchemyState` from the account's Alchemy state store: a service binding to the store's Worker, and
the store's token from the Secrets Store. Both are looked up, never managed: destroying the stack
leaves them in place.
*/
export const CloudflareStateStore = (
  options: {
    /** The Worker name of the state store. @default "alchemy-state-store" */
    readonly worker?: string | undefined;
    /** The Secrets Store that holds the store's token. @default { name: "default_secrets_store" } */
    readonly secretsStore?: { readonly storeId: string } | { readonly name: string } | undefined;
  } = {},
) =>
  Layer.effect(
    AlchemyState,
    Effect.gen(function* () {
      const worker = options.worker ?? DEFAULT_STATE_STORE_WORKER;
      const store = Cloudflare.SecretsStore.Store.lookup(
        options.secretsStore ?? { name: "default_secrets_store" },
      );
      const fetch = yield* Cloudflare.Workers.Fetch(Cloudflare.Worker.lookup({ name: worker }));
      const token = yield* Cloudflare.SecretsStore.ReadSecret(
        Cloudflare.SecretsStore.Secret.lookup({
          storeId: store.storeId,
          name: stateStoreSecretName(worker),
        }),
      );
      // The bindings read the Worker's env, which a request has; RuntimeContext only marks that.
      return stateStoreClient({
        fetch: (request) => fetch(request).pipe(Effect.provide(RuntimeContext.phantom)),
        token: token.pipe(Effect.provide(RuntimeContext.phantom)),
      });
    }),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(Cloudflare.Workers.FetchBinding, Cloudflare.SecretsStore.ReadSecretBinding),
    ),
  );

/**
A `Gate` that lets in only a request with a valid Cloudflare Access token of the Worker's own Access
application, the one of its `access` prop. Every other request is refused, also in the first seconds
after a deploy, before the application is in front of the Worker.

The Worker checks the token itself: Cloudflare does not give `ctx.access` to a Worker with static
assets. Alchemy names the application of the `access` prop `<Worker>/Access`; its audience is bound
to the Worker as `CLOUDFLARE_ACCESS_AUD`.
*/
export const AccessGate = Layer.effect(
  Gate,
  Effect.gen(function* () {
    const worker = yield* Cloudflare.Worker;
    const application = yield* Cloudflare.Access.Application.ref(`${worker.LogicalId}/Access`);
    const audience = yield* Output.named(application.aud, "CLOUDFLARE_ACCESS_AUD");
    return Gate.of({
      allows: (request) =>
        Effect.gen(function* () {
          return yield* verifyAccessToken(
            request.headers["cf-access-jwt-assertion"],
            yield* audience,
            Date.now(),
            (url) => fetch(url).then((response) => response.json()),
          );
        }),
    });
  }),
);

/**
A `Gate` that lets everyone in: anyone with the dashboard's URL sees every stack, stage and resource
name of the store. Use it only for a dashboard that no one else can reach.
*/
export const PublicGate = Layer.succeed(Gate, Gate.of({ allows: () => Effect.succeed(true) }));

/** The props of the dashboard's Worker, for the app's own Worker class to spread. */
export const dashboardWorkerProps = {
  compatibility: { date: "2026-10-28" },
  assets: {
    // The built UI, beside `src` in the repository and beside `lib` in the package.
    directory: `${import.meta.dirname}/../dist/ui`,
    notFoundHandling: "single-page-application" as const,
    runWorkerFirst: ["/api/*"],
  },
  // No invocation logs: a request URL names stacks and stages. The Worker logs only the operation
  // and status of a failed store request.
  observability: { enabled: true, logs: { enabled: true, invocationLogs: false } },
};
