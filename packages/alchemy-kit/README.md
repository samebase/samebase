# @samebase/alchemy-kit

[![npm](https://img.shields.io/npm/v/@samebase/alchemy-kit)](https://www.npmjs.com/package/@samebase/alchemy-kit)
[![license](https://img.shields.io/npm/l/@samebase/alchemy-kit)](https://github.com/samebase/samebase/blob/main/packages/alchemy-kit/LICENSE)

Parts for [Alchemy v2](https://alchemy.run). Each part is its own entry, so your stack loads only
the part that it imports.

| Part                                          | Entry                                  | What it is                                                                      |
| --------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------- |
| [Dashboard](#dashboard)                       | `@samebase/alchemy-kit/dashboard`      | A dashboard for the stacks of your Cloudflare state store, in your own account. |
| [GitHub state store](#github-state-store)     | `@samebase/alchemy-kit/github-state`   | The state of a stack on a branch of its GitHub repository, secrets sealed.      |
| [Run record](#run-record)                     | `@samebase/alchemy-kit/run-record`     | A record of the run in each stage output, over any state layer.                 |
| [Run record](#run-record)                     | `@samebase/alchemy-kit/deployment-run` | The reader of that record, with no Node import.                                 |
| [Resource type UI](#resource-type-ui)         | `@samebase/alchemy-kit/ui`             | A name, a Lucide icon, a colour and a category for each resource type.          |
| [Stack diagram](#stack-diagram)               | `@samebase/alchemy-kit/stack`          | The resources of a stage as boxes, with a line from each box to what it uses.   |
| [Pull request comment](#pull-request-comment) | `@samebase/alchemy-kit/stack-comment`  | One comment on a pull request with the stacks of the repository.                |

> The source is in
> [`packages/alchemy-kit`](https://github.com/samebase/samebase/tree/main/packages/alchemy-kit) of
> the Samebase monorepo. Use [GitHub Issues](https://github.com/samebase/samebase/issues) to report
> a problem or request a change.

## Dashboard

A dashboard for the stacks in an Alchemy v2 Cloudflare state store, which you deploy to your own
Cloudflare account. It lists every stack and stage of the store and draws each stage as a diagram:
every resource shows by name, as a box or in the boxes it belongs to, with its addresses, schedules
and status, and a line from each box to the boxes it uses.

The dashboard reads the store through a service binding to the store's Worker, with the store's
bearer token from the account's Secrets Store. Alchemy state holds secrets in clear text, so the
dashboard's API never returns a whole resource state or stage output: it returns only listed fields,
URLs without a query, fragment or credentials (it leaves out any other URL), only the origins of the
URLs of a stage output, and the [run record](#run-record).

### Use it in a stack

```sh
pnpm add -D @samebase/alchemy-kit @alchemy.run/cloudflare@2.0.0-beta.88 alchemy@2.0.0-beta.88 effect @effect/platform-node
```

`@samebase/alchemy-kit/dashboard/worker` is the predefined Worker. Yield its default export:

```ts
// alchemy.run.ts
import * as Cloudflare from "@alchemy.run/cloudflare";
import Dashboard from "@samebase/alchemy-kit/dashboard/worker";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

export default Alchemy.Stack(
  "alchemy-dashboard",
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const dashboard = yield* Dashboard;
    return { url: dashboard.url };
  }),
);
```

The Worker runs on workers.dev and reads the state store of the Cloudflare account that the stack
deploys to. Cloudflare Access lets in only the members of that account, and they sign in with their
own Cloudflare account: the address goes straight to the Cloudflare sign-in. The Worker keeps the
[UI state](#the-dashboards-ui-state) in a Durable Object.

These variables of the shell that deploys are optional:

| Variable                     | Effect                                                            | Default                                                         |
| ---------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------- |
| `DASHBOARD_NAME`             | The name of the Worker and of its Access application              | `alchemy-dashboard` at `prod`, else `alchemy-dashboard-<stage>` |
| `DASHBOARD_DOMAIN`           | A custom domain in a zone of the account                          | workers.dev                                                     |
| `DASHBOARD_ALLOW_PUBLIC`     | `true` deploys without Cloudflare Access, for anyone with the URL | `false`                                                         |
| `ALCHEMY_STATE_STORE_WORKER` | The Worker name of the state store                                | `alchemy-state-store`                                           |
| `ALCHEMY_SECRETS_STORE_NAME` | The name of the Secrets Store with the store's token              | `default_secrets_store`                                         |
| `ALCHEMY_SECRETS_STORE_ID`   | The id of that Secrets Store, instead of its name                 |                                                                 |

[samebase/alchemy-dashboard](https://github.com/samebase/alchemy-dashboard) is a small repository
with a dashboard stack and a deploy on each push.

### Build the Worker yourself

For other needs, such as another Access rule, write the Worker class yourself.
`@samebase/alchemy-kit/dashboard` gives an Effect, `alchemyDashboard()`, which needs two services:
`AlchemyState`, which reads the stacks, and `Gate`, which says who may read them. A third,
`UiState`, is optional: it keeps the UI state on the server (see
[UI state](#the-dashboards-ui-state)). Your class completes it with layers from
`@samebase/alchemy-kit/dashboard/cloudflare`, and your stack yields it:

```ts
// src/dashboard.ts
import * as Cloudflare from "@alchemy.run/cloudflare";
import { alchemyDashboard } from "@samebase/alchemy-kit/dashboard";
import {
  AccessGate,
  CloudflareStateStore,
  dashboardWorkerProps,
  DurableObjectUiState,
} from "@samebase/alchemy-kit/dashboard/cloudflare";
import { Effect, Layer } from "effect";

export default class Dashboard extends Cloudflare.Worker<Dashboard>()(
  "Dashboard",
  {
    ...dashboardWorkerProps,
    main: import.meta.url,
    name: "alchemy-dashboard",
    access: {
      name: "alchemy-dashboard",
      // Everyone with an email address of one domain.
      policies: [{ decision: "allow", include: [{ emailDomain: "example.com" }] }],
    },
  },
  alchemyDashboard().pipe(
    Effect.provide(Layer.mergeAll(CloudflareStateStore(), AccessGate, DurableObjectUiState)),
  ),
) {}
```

The predefined Worker is such a class: its source is
[`dashboard/src/worker.ts`](https://github.com/samebase/samebase/blob/main/packages/alchemy-kit/dashboard/src/worker.ts).

`@samebase/alchemy-kit/dashboard/cloudflare` has:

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

### What the Cloudflare account needs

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

### The dashboard's UI state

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

### The dashboard's API

Every route is under `/api`, and passes the gate first. Stack names can hold `/`, so they are query
parameters. The schemas of the answers are in `dashboard/src/schema.ts` and
`dashboard/src/uiStateSchema.ts`.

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

### Develop the dashboard

```sh
pnpm --filter @samebase/alchemy-kit run dashboard:dev
```

The dev server serves the UI and the API over a mock store with sample stacks, through the same
dashboard Effect, client and sanitizer as the Worker. It needs no Cloudflare account. It keeps the
UI state in memory, for one person, until it stops. Set `DASHBOARD_SIGN_OUT` to an address to show
the sign-out button.

The UI in `dashboard/ui/` is built with [Effect UI](https://github.com/Effect-TS/ui), which is not
on npm yet. It is pinned to one snapshot build of
[commit `9a74c82`](https://github.com/Effect-TS/ui/commit/9a74c8278e18ceea2ef0aa153d1b78fb69a8694a)
from pkg.pr.new. Its guide ships as `node_modules/@effect/ui/AGENTS.md`. The tests of the UI's logic
(`dashboard/ui/*.story.test.ts`) are Effect UI Stories and Scenes, beside their components. The
package holds the built UI in `dist/dashboard-ui`, so a stack that installs it needs none of this.

## GitHub state store

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/samebase/samebase/main/packages/alchemy-kit/docs/github-state-dark.svg">
  <img src="https://raw.githubusercontent.com/samebase/samebase/main/packages/alchemy-kit/docs/github-state-light.svg" alt="A deploy, on your laptop or in GitHub Actions, holds the passphrase ALCHEMY_STATE_PASSPHRASE and seals each secret before it leaves the run. In your GitHub repository, the deploy takes the lock on the branch alchemy-state-store-lock, then reads and commits the state on the branch alchemy-state-store: one JSON file for each resource. The branch main holds your code and alchemy.run.ts." width="100%">
</picture>

Alchemy keeps a record of each resource that it deployed. This store keeps that record on a branch
of the repository that the stack deploys from. The state needs no cloud account and no server: the
repository and its `GITHUB_TOKEN` are enough.

- **One JSON file for each resource.** You read the state on github.com, and each deploy is a commit
  that names what it changed.
- **Sealed secrets.** Alchemy's state encryption seals each secret with AES-256-GCM before it leaves
  the run. The passphrase is a repository secret.
- **One deploy of a stage at a time.** A second deploy of the same stage fails at once.

### Quick start

**1. Install.**

```sh
pnpm add -D @samebase/alchemy-kit alchemy@2.0.0-beta.88 effect
```

**2. Give the store to your stack**, in `alchemy.run.ts`. The store needs a state encryption:

```ts
import * as GitHubState from "@samebase/alchemy-kit/github-state";
import * as Alchemy from "alchemy";
import { passphraseEncryption } from "alchemy/State/PassphraseEncryption";
import * as Layer from "effect/Layer";

export default Alchemy.Stack(
  "my-app",
  {
    providers,
    state: GitHubState.state().pipe(Layer.provide(passphraseEncryption()), Layer.orDie),
  },
  program,
);
```

**3. Make the passphrase**, once, and keep it as a repository secret:

```sh
openssl rand -base64 32 | gh secret set ALCHEMY_STATE_PASSPHRASE
```

**4. Deploy from GitHub Actions.** The job needs write access to the contents of the repository:

```yaml
permissions:
  contents: write

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      # ... set up Node and install
      - run: pnpm exec alchemy deploy --stage prod --yes --no-input
        env:
          GITHUB_TOKEN: ${{ github.token }}
          ALCHEMY_STATE_PASSPHRASE: ${{ secrets.ALCHEMY_STATE_PASSPHRASE }}
```

The first deploy makes the two branches.

### Options

`GitHubState.state()` takes one object. Each field is optional.

| Option       | Default                                       | What it is                                                   |
| ------------ | --------------------------------------------- | ------------------------------------------------------------ |
| `repository` | `GITHUB_REPOSITORY`, else the `origin` remote | The repository, as `owner/name`.                             |
| `branch`     | `alchemy-state-store`                         | The state branch. The lock branch is this name with `-lock`. |

The token is `GITHUB_TOKEN`, else `GH_TOKEN`.

### The passphrase

Alchemy's state encryption seals the secrets
([alchemy-run/alchemy#3167](https://github.com/alchemy-run/alchemy/pull/3167)). Each deploy of the
repository uses the same passphrase.

- Without the passphrase, the store stops before it reads or writes anything.
- With a different passphrase, the store stops at the first file with a secret.
- If you lose the passphrase, you cannot open the secrets on the branch.

### From your laptop

The store reads the token from the environment of the process. A `.env` file does not set it. Keep
the passphrase in a file that git ignores, here `.state-passphrase`.

```sh
export GITHUB_TOKEN="$(gh auth token)"
export ALCHEMY_STATE_PASSPHRASE="$(cat .state-passphrase)"
pnpm exec alchemy deploy --stage dev-me
```

For a `dev-` stage that only you use, Alchemy's local state is simpler.

### What is on the branches

```
alchemy-state-store                 the state
  README.md
  {stack}/{stage}/{resource}.json
  {stack}/{stage}/__stack_output__.json
alchemy-state-store-lock            the deploy lock of each stage
  README.md
  {stack}/{stage}/__lease__.json
```

Both are orphan branches: they share no history with your code. A resource file is plain JSON,
except its secrets. A file with a secret starts with one line that names the encryption and holds
the wrapped data key of its stage. This is `my-app/prod/ApiKey.json`, shortened:

```
alchemy:sealed:1:passphrase:<wrapped data key>
{
  "status": "created",
  "resourceType": "Alchemy.Random",
  "props": { "bytes": 16 },
  "attr": {
    "text": { "__sealed__": "<iv, ciphertext, and tag>" }
  }
}
```

A sealed value opens only in the stack and stage that it was sealed for. A copy in a different file
of the same stage opens.

### How a deploy writes

- The deploy takes the lock of its stage and renews it while it runs. If the deploy stops without a
  release, the lock ends after 60 seconds.
- All the writes that are waiting go into one commit, with a message such as
  `my-app prod: set Worker, Bucket`.
- When another deploy moved the branch first, the store reads the new head and tries again.

### Limits

- Each write is a commit, about 2 seconds.
- Each read asks GitHub for the head of the branch, one API call, and a record that the run did not
  read before is one more. A destroy of 40 resources is about 350 calls. The `GITHUB_TOKEN` of
  GitHub Actions allows 1,000 requests per hour per repository.
- A run always sees its own writes. Just after a write of another run, GitHub can still answer with
  the branch from before that write, and the store cannot see that.
- In a public repository, the state is public, except the sealed secrets.
- A ruleset that requires pull requests on all branches, or a tool that deletes stale branches,
  breaks the store. Keep both branches out of such rules.
- There is no passphrase rotation. A new passphrase cannot open the secrets that the old one sealed.
- The store refuses a file with secrets that `@samebase/alchemy-kit` 0.3 or older sealed. Destroy
  the stage with that version, then deploy again.

## Run record

Alchemy state holds no time, commit, branch, or run. `withRunRecord` adds them to each stage output
that the state writes, under the key `__deployment_run__`:

```json
{
  "url": "https://my-app.example.workers.dev",
  "__deployment_run__": {
    "version": 1,
    "recordedAt": "2026-12-01T10:15:42.120Z",
    "stackFile": "apps/web/alchemy.run.ts",
    "repository": {
      "provider": "github",
      "serverUrl": "https://github.com",
      "id": "1021726325",
      "ownerId": "285392744",
      "name": "my-org/my-app"
    },
    "commit": "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c",
    "ref": "refs/heads/feature/upload",
    "change": {
      "id": "42",
      "url": "https://github.com/my-org/my-app/pull/42",
      "headCommit": "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c"
    },
    "ci": {
      "system": "github-actions",
      "url": "https://github.com/my-org/my-app/actions/runs/19876543210/attempts/1"
    }
  }
}
```

Put it over the state layer of your stack, in `alchemy.run.ts`:

```ts
import * as GitHubState from "@samebase/alchemy-kit/github-state";
import { withRunRecord } from "@samebase/alchemy-kit/run-record";
import * as Alchemy from "alchemy";
import { passphraseEncryption } from "alchemy/State/PassphraseEncryption";
import * as Layer from "effect/Layer";

export default Alchemy.Stack(
  "my-app",
  {
    providers,
    state: withRunRecord(
      GitHubState.state().pipe(Layer.provide(passphraseEncryption()), Layer.orDie),
    ),
  },
  program,
);
```

It works over any state layer, such as the Cloudflare state store of Alchemy. Every other call goes
to that layer as it is.

- **The record writes what the run knows.** `version`, `recordedAt` and `ci` are always there. Every
  other field that the run cannot find is left out, never `null`, and one warning in the log names
  each and why. A tarball without git, a checkout without a github.com `origin`, a detached HEAD, or
  a failed GitHub request still deploys, and its outputs still carry the time of the deploy.
- **Where the values come from.** On GitHub Actions, from the variables of the run, the event
  payload, and git: `commit` is the checked-out commit (else `GITHUB_SHA`), `ref` is the head branch
  of a pull request (else `GITHUB_REF`), and `change` is the pull request with its head commit.
  Elsewhere from git in the checkout: `commit` is `HEAD`, `ref` its branch, and there is no
  `change`.
- **`ci`** is `github-actions` with the URL of the run and attempt, `unknown` when another CI sets
  `CI`, and `null` for a deploy run by hand.
- **The repository** has the id of the repository, which a rename keeps, the id of its owner at
  deploy time, and its name `owner/name` for display. On GitHub Actions they are
  `GITHUB_REPOSITORY_ID`, `GITHUB_REPOSITORY_OWNER_ID`, and `GITHUB_REPOSITORY` on the server of
  `GITHUB_SERVER_URL`, GitHub Enterprise included. A checkout with a github.com `origin` remote gets
  them with one request `GET https://api.github.com/repos/{owner}/{name}`, which gives the current
  name after a rename; when the request fails, the record has the name of the remote and no ids. The
  request uses `GITHUB_TOKEN`, else `GH_TOKEN`, else the token of `gh auth login`, else no token,
  which is sufficient for a public repository. Another remote gives no `repository`.
- **The stack file** is the working directory of the run, from the repository root, plus
  `alchemy.run.ts`.
- **A new stack of a repository that has a stack stops.** At the first deploy of a stack that has no
  stage, the run stops when the `prod` output of another stack has a record with the same github.com
  repository id and `stackFile`, such as after a rename of the repository. The error names the other
  stack: write that name as the stack name in the stack file. A run without a github.com repository
  id or a stack file skips the check.
- **Reading a record.** `deploymentRunOf(output)` of `@samebase/alchemy-kit/deployment-run` gives
  the record of a stage output, from `__deployment_run__` or from a `samebase.run` record that
  releases before 0.9.0 wrote, in the same shape. A reader ignores fields it does not know.
- **An output with no place for the key**, such as a string, an array, or a Date, is stored as it
  is, with a warning in the log. A value that the stack itself put under the key stays.
- Alchemy writes the output only after a full successful apply, so the record names the last full
  successful deploy of the stage. It holds no secret.

## Resource type UI

`resourceTypeUI(type)` gives the `name`, `icon`, `color` and `category` of a resource type tag such
as `Cloudflare.R2.Bucket`. The icon is the Lucide drawing as `[tag, attributes]` pairs for a 24 by
24 stroked SVG, so any UI framework can draw it. The entry imports no Alchemy, Effect or React. A
type with no entry of its own gets the segments of its tag after the provider as its name, and the
`box` icon. `resourceTypeTags` lists every tag with an entry.

```tsx
import { resourceTypeUI } from "@samebase/alchemy-kit/ui";
import { createElement } from "react";

function ResourceTypeIcon({ type }: { type: string }) {
  const { name, icon, color } = resourceTypeUI(type);
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke={color ?? "currentColor"} strokeWidth={2}>
      <title>{name}</title>
      {icon.map(([tag, attributes], index) => createElement(tag, { key: index, ...attributes }))}
    </svg>
  );
}
```

`pnpm run ui:check` reads the Alchemy source at the tag of the pinned `alchemy` version, lists each
type that `Resource(...)` or `Platform(...)` declares there and in our own packages, and fails with
the list of types that have no entry. A weekly workflow runs it against the latest `alchemy` on npm
and opens an issue with the new types.

When it fails, add each type to `scripts/ui/resourceTypes.input.ts`: an entry in
`resourceTypeEntries` with a name, a Lucide icon, a colour and a category, one entry per line, or
its tag in `defaultResourceTypes` to use the default. Then run `pnpm run ui:generate`.
`scripts/ui/resourceTypes.haiku.input.ts` holds the entries that Claude Haiku picked for the types
that had no entry before.

## Stack diagram

`stageDiagram(rows)` takes the state rows of one stage, each as `{ fqn, state }` with the state
parsed from JSON, and gives:

- `boxes`: the main resources (compute, storage, databases, queues, AI, media and CDN). Each box has
  its name, type name, category, Lucide icon, link and URLs. Convex deployments with the same URL
  are one box. Every row of the stage shows by name: as a box, or in the boxes it belongs to.
- `folded` on each box: the rows without a box of their own that belong to it. A row belongs to the
  boxes that use it (the boxes in its `downstream`), else to the boxes it depends on, else to the
  boxes of the rows next to it. A row that then belongs to no box is a box of its own.
- What a box shows, in this order: `qualifier` (such as `production`), `addresses` (the hosts of its
  URLs and its route patterns), `schedules` (its crons in words), `providerNames` (such as a bucket
  name), then `parts`. A part is a label with items: a short fact (`Location`), the bindings of one
  kind that name no other box (their number when more than three), the rows of one type that belong
  to the box, `Variables` (how many, and how many are secret), `URL variable` (a variable that holds
  a URL of no box), and `Kept on destroy` or `Protected`.
- `variables` and `urlVariables` on each box: the names of its variables, each with `secret`, and
  the variables that hold a URL and are no secret, each with only the origin of the URL. A value is
  never read.
- `bindings` on each box: the resource bindings of its Workers, as the Cloudflare dashboard lists
  them: the `env` name, the kind (such as `Durable Object`), a Lucide icon, the target (such as the
  class `PageStore`), a detail (such as `SQLite`), and the other box that the binding names, if one
  does.
- `lines`: `{ from, to, labels }`, where the box `from` uses the box `to`. A label is a binding that
  names `to`, or a variable that holds a URL of `to`. A line without a label is a dependency of the
  rows. Two boxes that only share a row get no line.

A fact shows once: a binding that names another box is only the label of the line to it, and equal
names print once.

What the model knows of a resource type is one entry of a table (`RESOURCES` in
`src/stack/ResourceFacts.ts`): its addresses, name at the provider, schedules, summary and facts. A
type without an entry shows with its rows, bindings, variables and lines.

`stageTree(diagram)` gives the same boxes as a tree: each box under the box that uses it, with the
labels of their line, from the boxes that no box uses. A list or a comment draws the hierarchy from
it.

A row keeps only the fields that the diagram shows. Alchemy state holds secrets in clear text, so
the result never holds a row's whole `attr` or `props`.

```ts
import { stageDiagram } from "@samebase/alchemy-kit/stack";

const { boxes, lines } = stageDiagram(rows.map((row) => ({ fqn: row.fqn, state: row })));
for (const { from, to, labels } of lines) {
  console.log(`${from.name} uses ${to.name}`, labels);
}
```

## Pull request comment

`alchemy-kit stack-comment` keeps one comment on a pull request, with a card for each stack of the
repository at the stage `pr-<number>`. It reads the state store that your `alchemy.run.ts`
configures (Cloudflare, GitHub, Convex or any other), so run it from the folder of that file, after
the deploys, with `GITHUB_TOKEN` and the credentials of the store:

```yaml
- name: Update the stack comment
  if: github.event_name == 'pull_request'
  run: pnpm exec alchemy-kit stack-comment
  env:
    CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
    CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
    GITHUB_TOKEN: ${{ github.token }}
```

The job needs `pull-requests: write`. The entry gives `readStackCards`, `renderStackComment` and
`updateStackComment` over any `State` layer.
