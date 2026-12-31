# The stack

The Samebase stack is [Alchemy](https://alchemy.run) and a
[reusable GitHub Actions workflow](https://github.com/samebase/samebase/blob/main/.github/workflows/alchemy-deploy.yml).
You can use it for one HTML page or an app with a database. Keep your framework, build command and
backend. You can deploy without a Samebase account.

## Deploy an existing app

1. Start in the repository that builds your app. If you exported a site, check that it builds
   outside the original host. Account for any sign-in, stored files or data that stayed there.
2. Install Alchemy and the providers you use. Define your resources in `alchemy.run.ts` and choose a
   state store that every run can reach. Give previews separate resource names and attach your
   custom domain only to production.
3. Save the workflow below as `.github/workflows/alchemy.yml`. Use a root npm or pnpm lockfile. For
   pnpm, set `packageManager` in `package.json`. Replace `<commit>` with the full SHA of a reviewed
   [Samebase commit](https://github.com/samebase/samebase/commits/main/) that includes the
   `stack-comment` input. Use your default branch in place of `main`.

## Example with a static site

For one HTML page, put `index.html` in `public`. For a compiled site, use your build output
directory instead. This example needs `alchemy`, `@alchemy.run/cloudflare`, `effect` and
`@effect/platform-node`. See the
[example project's dependencies](https://github.com/samebase/samebase/blob/main/apps/sidebars-example/package.json)
for matching versions. You can leave out Alchemy Kit.

In `alchemy.run.ts`, replace `owner/my-site` with your repository name and `my-site` with your
Worker name. Keep the stack name stable after the first deploy.

```ts
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

export default Alchemy.Stack(
  "owner/my-site",
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;
    const site = yield* Cloudflare.Worker("Site", {
      name: stage === "prod" ? "my-site" : `my-site-${stage}`,
      assets: { directory: "./public" },
      compatibility: { date: "2026-05-14" },
      workersDev: { enabled: true, previewsEnabled: true },
    }).pipe(Alchemy.RemovalPolicy.retain(stage === "prod"));
    return { url: site.url };
  }),
);
```

## Call the workflow

For this example, check your account's
[workers.dev subdomain](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/).
Give the Cloudflare API token
[Workers Scripts](https://developers.cloudflare.com/fundamentals/api/reference/permissions/) and
[Secrets Store](https://developers.cloudflare.com/api/resources/secrets_store/subresources/stores/methods/create/)
write access on that account. Alchemy uses Secrets Store to manage access to its state. Save the
token as the repository secret `CLOUDFLARE_API_TOKEN` and the account ID as the repository variable
`CLOUDFLARE_ACCOUNT_ID`.

For another provider, pass its credentials in `ALCHEMY_ENV` instead. If your site needs a build, add
your command under `with`, for example `build: npm run build`.

```yaml
name: Alchemy
on:
  push: { branches: [main] }
  pull_request: { types: [opened, synchronize, reopened, closed] }
  workflow_dispatch: { inputs: { adopt: { type: boolean, default: false } } }
permissions: { contents: read, pull-requests: read }
jobs:
  alchemy:
    uses: samebase/samebase/.github/workflows/alchemy-deploy.yml@<commit>
    with:
      stack-comment: false
      adopt: ${{ inputs.adopt == true }}
    secrets:
      ALCHEMY_ENV: |
        CLOUDFLARE_API_TOKEN=${{ secrets.CLOUDFLARE_API_TOKEN }}
        CLOUDFLARE_ACCOUNT_ID=${{ vars.CLOUDFLARE_ACCOUNT_ID }}
```

Open a pull request from the same repository and check the preview URL in the deploy log. The
workflow skips forks. Closing the pull request removes its preview. A push to the default branch
deploys production.

If you already have a live Worker,
[review the adoption plan](/docs/the-big-migration#move-a-worker-site) before merging. Keep the
Worker's current name, bindings and settings in the stack. Only run
`gh workflow run alchemy.yml -f adopt=true` once you have checked the plan. This manual run deploys
immediately. Pushes and pull requests leave adoption off.

## Add comments or dashboard access

[Alchemy Kit](https://github.com/samebase/samebase/tree/main/packages/alchemy-kit) provides two
features you can use independently. Install `@samebase/alchemy-kit` in the stack's package for
either.

- **Pull request comments** are on by default. Set `stack-comment: true` and give the job
  `pull-requests: write` to post one diagram of the preview stacks and their URLs. To keep previews
  without the comment, use the example above.
- **The Samebase dashboard** shows stages with a run record for your repository. Import
  `withRunRecord` from `@samebase/alchemy-kit/run-record` and wrap the state layer, for example
  `state: withRunRecord(Cloudflare.state())`. Deploy and connect the repository to see which commit
  and GitHub Actions run produced each stage. Connecting alone does not deploy the app.

## Start a new app

The [Samebase starter](https://github.com/samebase/base) uses the same workflow with comments and
run records. It includes React, TanStack Start, Vite+, Tailwind and shadcn/ui. Convex provides the
database, functions, hosting and state store.

Choose **New App** in the dashboard or [set up the starter yourself](/docs/do-it-yourself).
