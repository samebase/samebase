# @samebase/alchemy-dashboard

A dashboard for the stacks in an Alchemy v2 Cloudflare state store, which you deploy to your own
Cloudflare account. It lists every stack and stage of the store and draws each stage as a diagram of
its resources, with their bindings, URLs and status.

The dashboard reads the store through a service binding to the store's Worker, with the store's
bearer token from the account's Secrets Store. Alchemy state holds secrets in clear text, so the
dashboard's API never returns a whole resource state or stage output: it returns only listed fields,
URLs without a query, fragment or credentials (it leaves out any other URL), only the origins of the
URLs of a stage output, and the run record of `@samebase/alchemy-kit/run-record`.

## Use it in a stack

The package gives an Effect, `alchemyDashboard()`, which needs two services: `AlchemyState`, which
reads the stacks, and `Gate`, which says who may read them. A third, `UiState`, is optional: it
keeps the UI state on the server (see [UI state](#ui-state)). Your own Worker class completes it
with layers from `@samebase/alchemy-dashboard/cloudflare`:

```ts
// src/dashboard.ts
import * as Cloudflare from "@alchemy.run/cloudflare";
import { alchemyDashboard } from "@samebase/alchemy-dashboard";
import {
  AccessGate,
  CloudflareStateStore,
  dashboardWorkerProps,
  DurableObjectUiState,
} from "@samebase/alchemy-dashboard/cloudflare";
import { Effect, Layer } from "effect";

export default class Dashboard extends Cloudflare.Worker<Dashboard>()(
  "Dashboard",
  Effect.gen(function* () {
    const { accountId } = yield* Cloudflare.CloudflareEnvironment.current;
    return {
      ...dashboardWorkerProps,
      main: import.meta.url,
      name: "alchemy-dashboard",
      access: {
        name: "alchemy-dashboard",
        policies: [
          { decision: "allow" as const, include: [{ cloudflareAccountMember: accountId }] },
        ],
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
```

```ts
// alchemy.run.ts
export default Alchemy.Stack(
  "alchemy-dashboard",
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const dashboard = yield* Dashboard;
    return { url: dashboard.url };
  }),
);
```

This class lets in the members of the Cloudflare account that the stack deploys to, and they sign in
with their own Cloudflare account. Another rule or login method goes in your own `access`, such as
everyone with an email address of one domain:

```ts
access: { policies: [{ decision: "allow", include: [{ emailDomain: "example.com" }] }] },
```

`@samebase/alchemy-dashboard/cloudflare` has:

- `CloudflareStateStore(options?)`: `AlchemyState` from the account's state store. `worker` is the
  store's Worker name, `alchemy-state-store` by default, and `secretsStore` is `{ name }` or
  `{ storeId }` of the Secrets Store with the store's token, `default_secrets_store` by default. The
  store's Worker and its token are looked up, never managed: destroying the stack leaves them.
- `AccessGate`: lets in only a request with a valid Cloudflare Access token of the Worker's own
  `access` application. The Worker checks the token itself (signature by the team's keys, the
  application's audience, the expiry), so in the seconds after a first deploy, before the Access
  application is in front of the Worker, `/api/*` answers 403 and no data. Cloudflare does not give
  `ctx.access` to a Worker with static assets, so the gate does not use it. The person of a caller
  is the token's `sub`; a service token has none. Its sign-out is the Access logout on the
  dashboard's host, `/cdn-cgi/access/logout`, which ends the Access session.
- `PublicGate`: lets everyone in, as no person. Anyone with the URL sees every stack, stage and
  resource name of the store, and can change the shared layout of the diagrams. Use it only without
  `access`.
- `DurableObjectUiState`: `UiState` in a SQLite Durable Object, `DashboardUiStateObject`, that the
  Worker hosts. The Worker's name, the class name `DashboardUiState` and the instance name
  `ui-state` are the address of the data: a new name of one of them starts from an empty state, and
  removing the Worker removes it.
- `dashboardWorkerProps`: the compatibility date, the UI as static assets with the single-page
  fallback, `/api/*` to the Worker first, observability without invocation logs (a request URL names
  stacks and stages), and Durable Object code updated at once on a deploy.

## What the Cloudflare account needs

- Cloudflare Zero Trust, turned on once in the account.
- A deploy credential that may write Access applications and read identity providers: the API token
  permissions "Access: Apps and Policies Edit" and "Access: Identity Providers Read". An
  `alchemy login` has them.
- The "Cloudflare" login method in the Zero Trust organization. Cloudflare adds it to a newly
  created Zero Trust organization as the default login method, with "Restrict to account members"
  on. An organization made before that adds it once: in the Cloudflare dashboard, go to **Zero
  Trust** > **Integrations** > **Identity providers**, select **Add new identity provider**, select
  **Cloudflare**, turn on **Restrict to account members**, and select **Save**. Or declare it in a
  stack that you keep (destroying that stack removes the method):

  ```ts
  yield * Cloudflare.Access.IdentityProvider("Cloudflare", { type: "cloudflare" });
  ```

Access on a Worker refuses WebSocket connections; the dashboard uses none.

## UI state

With a `UiState`, the server keeps the UI state, and its answer replaces the browser's copy on each
load:

- The moved and resized boxes of the diagrams are one state for everyone. The last write of a stack
  wins; other people's changes show on the next load.
- Each person that the gate names has their own state, in parts that are written one at a time: the
  stack list (its folded groups and open stacks), the desktop panes (the list open or closed, and
  the widths), the pane that a phone shows, and the theme. A phone's pane and a desktop's widths do
  not overwrite each other. Without a person, these stay in the browser.

The browser keeps a copy of all of it in its local storage and draws from it at once, so the first
paint shows the last state; what the person changes before the server answers wins and is written.
The details open on the stage when the address names no box (`?box=`). Without a `UiState`, the
dashboard keeps all of it in the browser only.

## API

Every route is under `/api`, and passes the gate first. Stack names can hold `/`, so they are query
parameters. The schemas of the answers are in `src/schema.ts` and `src/uiStateSchema.ts`.

- `/api/health`: `{ ok, stateStoreVersion }`, or `503` when the store cannot be read or has a
  version that the dashboard does not read.
- `/api/session`: `{ signOut }`, the address that ends the session, or `null` when the gate has
  none.
- `/api/stacks`: `{ stacks }`.
- `/api/stages?stack=<stack>`: `{ stack, stages }`.
- `/api/stage?stack=<stack>&stage=<stage>`: for a stage of at most 20 resources, `complete: true`
  with the stage's diagram, a summary of each resource, the origins of the URLs of the stage output
  and the run record. For a larger stage, `complete: false` with its first 20 rows and `nextAfter`.
- `/api/stage/rows?stack=<stack>&stage=<stage>&after=<fqn>&limit=<limit>`: the rows strictly after
  `after`, at most 20, and `nextAfter`, null after the last row.
- `/api/ui-state`: `{ boxes, personal }`, with the parts that the caller's person saved, or
  `personal: null` when the gate names none; `404` when the app gives no `UiState`.
- `PUT /api/ui-state/boxes?stack=<stack>`: replaces the box changes of the stack; `{}` removes them.
  The store keeps the box changes of at most 200 stacks, and refuses a new stack after that with
  `502`.
- `PUT /api/ui-state/personal/<part>`: replaces one part of the caller's person's state, or `409`
  when the gate names none: `stackList` (`{ foldedGroups, openStacks }`), `desktopPanes`
  (`{ leftDesktopOpen, leftDesktopWidthPx, rightDesktopWidthPx }`, widths from 160 to 10000),
  `mobilePane` (`"left"`, `"main"` or `"right"`) or `theme` (`"dark"` or `"light"`).

The other routes are `GET`. A `PUT` needs a JSON body of at most 64 KiB and
`content-type: application/json`, and a request with an `Origin` of another site answers `403`.

Cloudflare allows a Worker request 32 calls to service bindings, so a request reads at most 20 rows
of the store. The UI reads the other rows of a larger stage and draws the diagram from all of them.

A request that the gate refuses answers `403`. A failed request to the store answers `502` with the
operation and the store's status.

## Develop

```sh
pnpm --filter @samebase/alchemy-dashboard dev
```

The dev server serves the UI and the API over a mock store with sample stacks, through the same
dashboard Effect, client and sanitizer as the Worker. It needs no Cloudflare account. It keeps the
UI state in memory, for one person, until it stops. Set `DASHBOARD_SIGN_OUT` to an address to show
the sign-out button.

The UI in `ui/` is built with [Effect UI](https://github.com/Effect-TS/ui), which is not on npm yet.
It is pinned to one snapshot build of
[commit `9a74c82`](https://github.com/Effect-TS/ui/commit/9a74c8278e18ceea2ef0aa153d1b78fb69a8694a)
from pkg.pr.new. Its guide ships as `node_modules/@effect/ui/AGENTS.md`. The tests of the UI's logic
(`ui/*.story.test.ts`) are Effect UI Stories and Scenes, beside their components.
