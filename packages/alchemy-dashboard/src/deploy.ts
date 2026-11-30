// The dashboard in an Alchemy v2 stack. This module runs only at deploy: it declares the Worker and
// its bindings, and Alchemy bundles the Worker's own module, src/worker.ts, as an ordinary Worker.
// So the Node modules here never reach workerd, and the props below are never evaluated there.
import { fileURLToPath } from "node:url";
import * as Cloudflare from "@alchemy.run/cloudflare";
import type { WorkerAccessConfig } from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import { STATE_STORE_BINDING, STATE_STORE_TOKEN_BINDING } from "./bindings.ts";

/** The Worker name of the account's default Alchemy state store. */
const DEFAULT_STATE_STORE_WORKER = "alchemy-state-store";

/**
The name of the state store's bearer token in the account's Secrets Store: `AlchemyStateStoreToken`
for the default store, with the store's Worker name after it for another store.

@see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.87/packages/cloudflare/src/StateStore/Token.ts
*/
export const defaultStateStoreSecretName = (stateStoreWorker: string) =>
  stateStoreWorker === DEFAULT_STATE_STORE_WORKER
    ? "AlchemyStateStoreToken"
    : `AlchemyStateStoreToken_${stateStoreWorker.replace(/[^A-Za-z0-9_]/g, "_")}`;

/** A Cloudflare Access application of the Worker that lets in only `emails`, of which one is needed. */
export function allowEmails(emails: ReadonlyArray<string>) {
  const allowed = emails.map((email) => email.trim()).filter((email) => email !== "");
  if (allowed.length === 0) {
    throw new Error("allowEmails needs at least one email");
  }
  return {
    policies: [{ decision: "allow", include: allowed.map((email) => ({ email })) }],
  } satisfies WorkerAccessConfig;
}

/** The module of the Worker and the built UI, beside this module in the source and in `lib`. */
const SOURCE = import.meta.url.endsWith(".ts");
const WORKER_MAIN = new URL(SOURCE ? "./worker.ts" : "./worker.js", import.meta.url).href;
const UI_DIRECTORY = fileURLToPath(new URL("../dist/ui", import.meta.url));

/**
Who can open the dashboard. The state holds secrets that the dashboard leaves out, but it lists
every resource of the account's stacks, so the dashboard needs Cloudflare Access unless `public`
says that anyone with its URL may see them.
*/
export type DashboardAccess =
  | {
      /**
       * Cloudflare Access in front of the Worker, such as `allowEmails(["alice@example.com"])`, or
       * any `access` of `Cloudflare.Worker` with at least one policy.
       */
      readonly access: WorkerAccessConfig;
      readonly public?: false | undefined;
    }
  | {
      /** No Cloudflare Access: anyone with the URL sees every resource name of the stacks. */
      readonly public: true;
      readonly access?: undefined;
    };

export type DashboardOptions = DashboardAccess & {
  /** The Worker's script name. @default "alchemy-dashboard" */
  readonly name?: string | undefined;
  /** A custom domain in a zone of the account, such as `alchemy.example.com`; else workers.dev. */
  readonly domain?: string | undefined;
  /** The Worker name of the state store. @default "alchemy-state-store" */
  readonly stateStoreWorker?: string | undefined;
  /** The store's token in the Secrets Store. @default defaultStateStoreSecretName(stateStoreWorker) */
  readonly stateStoreSecretName?: string | undefined;
  /** The Secrets Store that holds the token. @default { name: "default_secrets_store" } */
  readonly secretsStore?: { readonly storeId: string } | { readonly name: string } | undefined;
};

/**
The `access` of the Worker: undefined only for `public: true`. A dedicated application of the
Worker needs at least one policy, which says who gets in.
*/
function workerAccess(options: DashboardOptions) {
  if (options.public === true) {
    return undefined;
  }
  const access: unknown = options.access;
  if (access === undefined || access === null || typeof access !== "object") {
    throw new Error(
      "dashboardWorker needs `access` with at least one policy, such as allowEmails([...]), or `public: true` for a dashboard without Cloudflare Access",
    );
  }
  if (Cloudflare.Access.isApplication(access) || Effect.isEffect(access)) {
    return options.access;
  }
  if (!("policies" in access) || !Array.isArray(access.policies) || access.policies.length === 0) {
    throw new Error(
      "dashboardWorker needs `access` with at least one policy, such as allowEmails([...]), or `public: true` for a dashboard without Cloudflare Access",
    );
  }
  if ("previews" in access && access.previews === false) {
    throw new Error(
      "dashboardWorker cannot disable `access.previews`, because preview URLs would be reachable without Cloudflare Access",
    );
  }
  return options.access;
}

/**
Declares the dashboard Worker in the current stack: the UI as static assets, `/api/*` through the
Worker, a service binding to the state store Worker, and the store's token from the Secrets Store.
The token secret is looked up, never managed: destroying the stack leaves it in place. Options
without `access` and without `public: true` throw.
*/
export function dashboardWorker(options: DashboardOptions) {
  const access = workerAccess(options);
  return Effect.gen(function* () {
    const stateStoreWorker = options.stateStoreWorker ?? DEFAULT_STATE_STORE_WORKER;
    const store = Cloudflare.SecretsStore.Store.lookup(
      options.secretsStore ?? { name: "default_secrets_store" },
    );
    const token = Cloudflare.SecretsStore.Secret.lookup({
      storeId: store.storeId,
      name: options.stateStoreSecretName ?? defaultStateStoreSecretName(stateStoreWorker),
    });
    const worker = yield* Cloudflare.Worker("Dashboard", {
      name: options.name ?? "alchemy-dashboard",
      main: WORKER_MAIN,
      ...(options.domain === undefined
        ? { workersDev: true }
        : { domain: options.domain, workersDev: false }),
      ...(access === undefined ? {} : { access }),
      compatibility: { date: "2026-10-28" },
      assets: {
        directory: UI_DIRECTORY,
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/api/*"],
      },
      // No invocation logs: a request URL names stacks and stages. The Worker logs only the
      // operation and status of a failed store request.
      observability: { enabled: true, logs: { enabled: true, invocationLogs: false } },
    });
    yield* worker.bind("StateStore", {
      bindings: [
        { type: "service", name: STATE_STORE_BINDING, service: stateStoreWorker },
        {
          type: "secrets_store_secret",
          name: STATE_STORE_TOKEN_BINDING,
          secretName: token.secretName,
          storeId: token.storeId,
        },
      ],
    });
    return worker;
  });
}
