# Alchemy dashboard example

An Alchemy v2 stack that deploys the
[dashboard of `@samebase/alchemy-kit`](../../packages/alchemy-kit/README.md#dashboard) for the
Cloudflare state store of your account. The stack keeps its own state in the same store. The Worker
is the predefined one, the default export of `@samebase/alchemy-kit/dashboard/worker`.

## Set up

1. Sign in to Cloudflare: `pnpm exec alchemy login`, or set `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID`.
2. Deploy once with any Alchemy stack that uses `Cloudflare.state()`, so the account has a state
   store and its token in the Secrets Store. This stack's first deploy does it too.
3. Give the account what Cloudflare Access needs: see
   [What the Cloudflare account needs](../../packages/alchemy-kit/README.md#what-the-cloudflare-account-needs).

## Run locally

```sh
pnpm --filter @samebase/alchemy-kit run dashboard:dev
```

This serves the dashboard with sample stacks and no Cloudflare account.

## Deploy

```sh
pnpm --filter @samebase/alchemy-dashboard-example run deploy
```

The command builds the UI, then runs `alchemy deploy`. The Worker is `alchemy-dashboard` at the
stage `prod`, and `alchemy-dashboard-<stage>` at each other stage. In this repository GitHub Actions
runs it: at `prod` on each push to `main`, where the workflow sets `DASHBOARD_NAME` to
`alchemy-dashboard-main`, and a preview Worker `alchemy-dashboard-pr-<number>` for each pull request
that changes the dashboard. In a copy of this folder, write your own stack name in `alchemy.run.ts`.
For a small stack to start from, see
[samebase/alchemy-dashboard](https://github.com/samebase/alchemy-dashboard).

By default Cloudflare Access lets in only the members of the Cloudflare account that the stack
deploys to, and only through the "Cloudflare" login method: the address goes straight to the
Cloudflare sign-in. For another rule or login method, write your own class: see
[Build the Worker yourself](../../packages/alchemy-kit/README.md#build-the-worker-yourself).

The Worker keeps the layout of the diagrams, shared by everyone, and each person's own state (the
stack list, the panes and the theme) in a Durable Object of its own (`DurableObjectUiState`): each
Worker name, such as a pull request's preview, starts with an empty one. The browser keeps a copy
for the first paint. With `DASHBOARD_ALLOW_PUBLIC`, anyone with the URL can change the layout, and
each person's own state stays in their browser.

These variables are optional:

| Variable                     | Effect                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------- |
| `DASHBOARD_ALLOW_PUBLIC`     | `true` deploys without Cloudflare Access, for anyone with the URL            |
| `DASHBOARD_NAME`             | The name of the Worker and of its Access application, instead of the default |
| `DASHBOARD_DOMAIN`           | A custom domain in a zone of the account, instead of workers.dev             |
| `ALCHEMY_STATE_STORE_WORKER` | The state store's Worker name, `alchemy-state-store` by default              |
| `ALCHEMY_SECRETS_STORE_NAME` | The name of the Secrets Store of the store's token                           |
| `ALCHEMY_SECRETS_STORE_ID`   | The id of that Secrets Store, instead of its name                            |

Alchemy keeps the state store's token in the account's Secrets Store: it adopts the store that the
account already has, or makes `default_secrets_store`. Set `ALCHEMY_SECRETS_STORE_NAME` or
`ALCHEMY_SECRETS_STORE_ID` when the account had a Secrets Store with another name before Alchemy
made its state store.

To remove the dashboard:

```sh
pnpm --filter @samebase/alchemy-dashboard-example run destroy
```
