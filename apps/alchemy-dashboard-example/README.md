# Alchemy dashboard example

An Alchemy v2 stack that deploys [`@samebase/alchemy-dashboard`](../../packages/alchemy-dashboard)
for the Cloudflare state store of your account. The stack keeps its own state in the same store.

## Set up

1. Sign in to Cloudflare: `pnpm exec alchemy login`, or set `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID`.
2. Deploy once with any Alchemy stack that uses `Cloudflare.state()`, so the account has a state
   store and its token in the Secrets Store. This stack's first deploy does it too.

## Run locally

```sh
pnpm --filter @samebase/alchemy-dashboard dev
```

This serves the dashboard with sample stacks and no Cloudflare account.

## Deploy

```sh
DASHBOARD_ACCESS_EMAIL=you@example.com pnpm --filter @samebase/alchemy-dashboard-example run deploy
```

The command builds the UI, then runs `alchemy deploy`. `DASHBOARD_ACCESS_EMAIL` is required: it
lists the emails, separated by commas, that Cloudflare Access lets in. It needs Cloudflare Zero
Trust on the account. Previews of the Worker are behind the same Access application. Without an
email, the deploy fails, unless you set `DASHBOARD_ALLOW_PUBLIC=true` to deploy a dashboard that
anyone with its URL can open.

These variables are optional:

| Variable                     | Effect                                                           |
| ---------------------------- | ---------------------------------------------------------------- |
| `DASHBOARD_ALLOW_PUBLIC`     | `true` deploys without Cloudflare Access when no email is set    |
| `DASHBOARD_NAME`             | The Worker's script name, `alchemy-dashboard` by default         |
| `DASHBOARD_DOMAIN`           | A custom domain in a zone of the account, instead of workers.dev |
| `ALCHEMY_STATE_STORE_WORKER` | The state store's Worker name, `alchemy-state-store` by default  |
| `ALCHEMY_SECRETS_STORE_NAME` | The name of the Secrets Store of the store's token               |
| `ALCHEMY_SECRETS_STORE_ID`   | The id of that Secrets Store, instead of its name                |

Alchemy keeps the state store's token in the account's Secrets Store: it adopts the store that the
account already has, or makes `default_secrets_store`. Set `ALCHEMY_SECRETS_STORE_NAME` or
`ALCHEMY_SECRETS_STORE_ID` when the account had a Secrets Store with another name before Alchemy
made its state store.

To remove the dashboard:

```sh
pnpm --filter @samebase/alchemy-dashboard-example run destroy
```
