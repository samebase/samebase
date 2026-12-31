# Samebase

Tools for shipping fast, in your own accounts.

I'm Nicu. I build a lot of small projects. I got tired of setting up deployments from scratch and
losing track of what was running where. Samebase is the collection of tools I use to solve that.

I use the same [GitHub Actions workflow](.github/workflows/alchemy-deploy.yml) to deploy a single
HTML page or a full app with [Alchemy](https://alchemy.run). [Alchemy Kit](packages/alchemy-kit)
records which commit went live so I can look it up on [samebase.com](https://samebase.com). When a
project needs sign-in, I use [Samebase Login](https://login.samebase.com).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/samebase/.github/main/profile/map-dark.svg">
  <img src="https://raw.githubusercontent.com/samebase/.github/main/profile/map-light.svg" alt="A push to your GitHub repository runs Alchemy in GitHub Actions. Alchemy deploys to your Convex team: production and one preview per pull request, each serving the backend and the site. The identity hub gives each deployment its own sign-in client. samebase.com reads the Alchemy state and shows what is deployed." width="100%">
</picture>

## Deploy an existing app

Keep your app, build command and backend. Define the infrastructure in Alchemy and call the
[reusable GitHub Actions workflow](.github/workflows/alchemy-deploy.yml) from your repository. It
deploys production and creates and removes pull request previews.
[The stack](https://samebase.com/docs/the-stack) shows how to use it with or without Alchemy Kit.

## Start a new app

[samebase/base](https://github.com/samebase/base) is the starter. Add one secret and push: Alchemy
deploys a Convex app with Google sign-in and a preview for each pull request. It needs no Samebase
account. At [samebase.com](https://samebase.com), New App does the same steps for you.

## The parts

| Package                                                                                                                                                                                                                                                                                                                               | What it is                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`samebase/base`](https://github.com/samebase/base)                                                                                                                                                                                                                                                                                   | The starter: a Convex app that deploys with Alchemy, with Google sign-in and a preview for each pull request.                                                 |
| [`@samebase/identity-broker`](packages/identity-broker) [![Convex Component](https://www.convex.dev/components/badge/samebase/identity-broker)](https://www.convex.dev/components/samebase/identity-broker) [![npm](https://img.shields.io/npm/v/@samebase/identity-broker)](https://www.npmjs.com/package/@samebase/identity-broker) | An OpenID Provider on Convex. One Google and GitHub registration signs users in to every app, preview, and dev checkout.                                      |
| [`@samebase/alchemy-convex`](packages/alchemy-convex) [![npm](https://img.shields.io/npm/v/@samebase/alchemy-convex)](https://www.npmjs.com/package/@samebase/alchemy-convex)                                                                                                                                                         | Convex for Alchemy v2: projects, deployments, environment variables, the push, state in your own Convex team, and the `IdentityHub.Client` resource.          |
| [`@samebase/alchemy-kit`](packages/alchemy-kit) [![npm](https://img.shields.io/npm/v/@samebase/alchemy-kit)](https://www.npmjs.com/package/@samebase/alchemy-kit)                                                                                                                                                                     | Parts for Alchemy v2. The first is `github-state`: state on a branch of your GitHub repository, with sealed secrets.                                          |
| [`@samebase/sidebars`](packages/sidebars) [![npm](https://img.shields.io/npm/v/@samebase/sidebars)](https://www.npmjs.com/package/@samebase/sidebars)                                                                                                                                                                                 | The unstyled React sidebar layout of samebase.com: left and right panes, resizing, and mobile scroll snapping.                                                |
| [`samebase/plugin`](packages/plugin)                                                                                                                                                                                                                                                                                                  | The agent plugin, exported to [samebase/plugin](https://github.com/samebase/plugin). Its actions are the [MCP action catalog](https://samebase.com/llms.txt). |
| [`samebase/public-identity-broker`](https://github.com/samebase/public-identity-broker)                                                                                                                                                                                                                                               | Google and GitHub sign-in for any site, with no registration: the public broker at login.samebase.com.                                                        |
| [`@samebase/convex-hosting`](https://github.com/samebase/convex-hosting) [![npm](https://img.shields.io/npm/v/@samebase/convex-hosting)](https://www.npmjs.com/package/@samebase/convex-hosting)                                                                                                                                      | Hosts a web app on Convex: static files and server-rendered TanStack Start pages, from the deployment that runs the backend.                                  |

## The dashboard

[`apps/samebase`](apps/samebase) is the dashboard, the MCP server, the provider integrations, and
the Convex backend. TypeScript, React, TanStack Start, Convex, Tailwind CSS, Base UI, and shadcn/ui.
Vite+ runs the build, lint, format, and test tasks in a pnpm workspace.

What it does:

- Connects GitHub repositories and shows each one's Alchemy stacks, from state kept in a Convex
  project, in Cloudflare, or on a branch of the repository. A monorepo's stacks are grouped by path.
- Shows production URLs, deployed commits, checks, and the preview of each pull request.
- Creates a GitHub repository from the starter. Its first push deploys it, with Google sign-in
  through the identity hub.

Your apps run in your own GitHub, Convex, and Cloudflare accounts, and deleting your Samebase
account does not stop them. Repair lives in the repository: the GitHub Actions log, Alchemy, and
your agent. Samebase has no built-in AI chat.

Also here: [`packages/git-editor`](packages/git-editor) (the file editor),
[`packages/sure`](packages/sure) and [`packages/dependent`](packages/dependent) (validation and
TypeScript utilities), [`apps/remotion-studio`](apps/remotion-studio) and
[`apps/identity-broker-explainer`](apps/identity-broker-explainer) (video and animation sources),
and [specs](specs), [docs](docs), [research](research), and [archive](archive).

## Work on the source

Read [Contributing](CONTRIBUTING.md) for the toolchain and checks. Running the full service needs
maintainer configuration; a fresh clone is not yet a self-hosting setup. The
[development runbook](docs/samebase-development.md) covers local setup, deployment, and sign-in, and
[repository exports](docs/repository-exports.md) how packages and templates reach their public
repositories.

Bugs and feature requests: [GitHub Issues](https://github.com/samebase/samebase/issues). Private
vulnerability reports: [SECURITY.md](SECURITY.md).

## License

The Samebase app is [FSL-1.1-ALv2](LICENSE): any use except a competing commercial service, and each
version becomes Apache-2.0 two years after its release. The packages and templates above are
Apache-2.0 or MIT. The video workbench and its recordings are all rights reserved. See
[LICENSING.md](LICENSING.md) for the folder-by-folder terms.
