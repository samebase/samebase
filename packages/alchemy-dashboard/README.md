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

```ts
import * as Cloudflare from "@alchemy.run/cloudflare";
import { allowEmails, dashboardWorker } from "@samebase/alchemy-dashboard";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

export default Alchemy.Stack(
  "alchemy-dashboard",
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const dashboard = yield* dashboardWorker({
      access: allowEmails(["alice@example.com"]),
    });
    return { url: dashboard.url };
  }),
);
```

`dashboardWorker` needs one of these two options:

- `access`: Cloudflare Access in front of the Worker. `allowEmails(emails)` makes an application
  that lets in only those emails, and throws without an email; any other `access` value of
  `Cloudflare.Worker` with at least one policy works too.
- `public: true`: no Cloudflare Access. Anyone with the URL sees every resource name of the
  account's stacks.

Without either, with an empty list of policies, or with `previews: false`, `dashboardWorker` throws.
These options are optional:

- `name`: the Worker's script name, `alchemy-dashboard` by default.
- `domain`: a custom domain in a zone of the account. Without it, the Worker is on workers.dev.
- `stateStoreWorker`: the store's Worker name, `alchemy-state-store` by default.
- `stateStoreSecretName`: the token's name in the Secrets Store. By default it is the name that
  Alchemy gives it: `AlchemyStateStoreToken`, or `AlchemyStateStoreToken_<store>` for another store.
- `secretsStore`: `{ name }` or `{ storeId }` of the Secrets Store, `default_secrets_store` by
  default.

The token secret is looked up, never managed: destroying the stack leaves it in place.

Turn on Cloudflare Zero Trust in the account before you deploy with `access`.

## API

Every route is a `GET` under `/api`. Stack names can hold `/`, so they are query parameters. The
schemas of the answers are in `src/schema.ts`.

- `/api/health`: `{ ok, stateStoreVersion }`, or `503` when the store cannot be read or has a
  version that the dashboard does not read.
- `/api/stacks`: `{ stacks }`.
- `/api/stages?stack=<stack>`: `{ stack, stages }`.
- `/api/stage?stack=<stack>&stage=<stage>`: for a stage of at most 20 resources, `complete: true`
  with the stage's diagram, a summary of each resource, the origins of the URLs of the stage output
  and the run record. For a larger stage, `complete: false` with its first 20 rows and `nextAfter`.
- `/api/stage/rows?stack=<stack>&stage=<stage>&after=<fqn>&limit=<limit>`: the rows strictly after
  `after`, at most 20, and `nextAfter`, null after the last row.

Cloudflare allows a Worker request 32 calls to service bindings, so a request reads at most 20 rows
of the store. The UI reads the other rows of a larger stage and draws the diagram from all of them.

A failed request to the store answers `502` with the operation and the store's status.

## Develop

```sh
pnpm --filter @samebase/alchemy-dashboard dev
```

The dev server serves the UI and the API over a mock store with sample stacks, through the same
router, client and sanitizer as the Worker. It needs no Cloudflare account.
