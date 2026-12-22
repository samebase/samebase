# Changelog

## 0.16.0

- **Breaking change for the GitHub state store.** Supply Alchemy's `StateEncryption` layer to
  `GitHubState.state()`. The `key` option and `ALCHEMY_GITHUB_STATE_KEY` are no longer used. For
  passphrase encryption, set `ALCHEMY_STATE_PASSPHRASE` in deploy and destroy jobs.
- Plain records still work. Stages with secrets sealed by the old kit must stay on their previous
  version and key. See the [upgrade instructions](./README.md#upgrade-from-versions-before-0160).

## 0.15.0

The dashboard loses the parts that no deploy needs.

- Breaking: a dashboard is always behind its gate. `PublicGate` and the variable
  `DASHBOARD_ALLOW_PUBLIC` are gone.
- Breaking: a caller is always a person. `Caller.person` is a string, and `AccessGate` refuses a
  token with no `sub`, such as a service token's. `PUT /api/ui-state/personal/<part>` no longer
  answers `409`, and `personal` of `/api/ui-state` is never null.
- Breaking: `alchemyDashboard()` needs `UiState`, which was optional. `/api/ui-state` no longer
  answers `404`.
- Breaking: the variable `ALCHEMY_SECRETS_STORE_ID` is gone. `ALCHEMY_SECRETS_STORE_NAME` names the
  Secrets Store.
- `/api/stage/rows` takes no `limit`, which the page never sent.
- The store of the UI state has no limit of 200 stacks with box changes.
- The dashboard reads a state store of version 9 only. Alchemy 2.0.0-beta.88, which deploys the
  dashboard, brings the store to that version first and removes the old stack
  `CloudflareStateStore`, which the list of stacks no longer filters out.
- The dev server always shows the sign-out button. Its variable `DASHBOARD_SIGN_OUT` is gone.

## 0.14.0

- The dashboard reads again by itself while its tab is visible. It reads the lists of stacks and
  stages every 10 seconds, so a new stack or stage shows without Refresh. It reads the open stage
  every 2 seconds for a minute after each change, and every 10 seconds otherwise. A tab that shows
  again reads at once.
- The Live button is gone, and so is `live=true` in the address.
- A read that fails keeps the lists and the diagram that the page shows.
- An answer after the first one keeps the pan and zoom of the diagram, also after Refresh.

## 0.13.1

- The list of stacks of the dashboard has no filter field. Its top bar holds Refresh, the theme
  button and sign-out, which were in the header of the stage. Refresh now also reads the list of
  stacks, the stages of the open stacks and the version of the store again, with or without an open
  stage.
- Sign out leaves the page for the gate's logout. Before, the page kept the click and the session
  stayed.
- On a phone the panes have no buttons to switch between them: a swipe does it. Live is in the top
  right corner of the stage header.

## 0.13.0

- New entry `@samebase/alchemy-kit/dashboard/worker`: the predefined dashboard Worker. A stack
  yields its default export and needs no Worker class of its own. It reads the state store of the
  Cloudflare account, and Cloudflare Access lets in only the members of that account, through the
  "Cloudflare" login method.
- Optional variables of the shell that deploys set it up: `DASHBOARD_NAME` (`alchemy-dashboard` at
  the stage `prod`, `alchemy-dashboard-<stage>` at each other stage), `DASHBOARD_DOMAIN`,
  `DASHBOARD_ALLOW_PUBLIC`, `ALCHEMY_STATE_STORE_WORKER`, `ALCHEMY_SECRETS_STORE_NAME` and
  `ALCHEMY_SECRETS_STORE_ID`.
- The parts for a Worker class of your own did not change.

## 0.12.0

- Breaking: needs `alchemy` 2.0.0-beta.88 and Effect 4.2. The peers are `alchemy` 2.0.0-beta.88,
  `@alchemy.run/cloudflare` 2.0.0-beta.88, and `effect` ^4.2.0.
- The 97 resource types that Alchemy 2.0.0-beta.88 adds have a name and an icon: the types of
  DigitalOcean and of Alchemy's own Convex package, and new types of AWS, Infisical, and Stripe.
- To upgrade, move `alchemy`, each `@alchemy.run/*` package, `effect`, and each `@effect/*` package
  in one change. The first run of Alchemy 2.0.0-beta.88 raises a Cloudflare state store to version
  9, and Alchemy 2.0.0-beta.87 can no longer use that store.

## 0.11.1

- The dashboard reads a state store of version 9, the version of Alchemy 2.0.0-beta.88. Before, it
  read no state from such a store. A secret that a `StateEncryption` of Alchemy sealed reads as a
  secret.
- The list of stacks shows the version of the state store.

## 0.11.0

- The stage diagram of the dashboard shows every row of the state by name: as a box, as an item of
  the boxes it belongs to, or as a box of its own. No box says "N more". A box has a fixed order:
  its name and type, its addresses and schedules, its name at the provider, then what belongs to it.
  More than three bindings of one kind show as their number, and the details list each one.
- A fact shows once. A binding that names another box is only the label of the line to that box, a
  variable that holds the URL of a box is a line to it, and equal names print once.
- Every line has a direction, and a point of its own on the side of a box. Two boxes that only share
  a row get no line.
- The header of a stage shows its last run and, in amber, each row that is not finished. The number
  of resources and the numbers for each type are gone.
- The details of a box list `Uses` and `Used by` from the lines, each binding with its detail, and
  the name of each variable, with `secret` after a secret one and the host after one that holds a
  URL. A value of a variable is never read.
- A stage with one box, or with no box of the main types, shows on the canvas. The list that such a
  stage had is gone.
- Breaking, `@samebase/alchemy-kit/stack`: a line is `{ from, to, labels }`, where `from` uses `to`.
  `a`, `b` and a null `from` are gone, and so are the label of a row that two boxes share and
  `shared` of a `stageTree` node.
- Breaking, `@samebase/alchemy-kit/stack`: a row without a box of its own belongs to the boxes that
  use it, else to the boxes it depends on, else to the boxes of the rows next to it, and can be in
  `folded` of several boxes. A row that belongs to no box is a box. The Cloudflare Email rows are no
  box of their own, and `Cloudflare.Workers.IssueAutomation` is no box.
- Breaking, `@samebase/alchemy-kit/stack`: a fact has no `clock`, and a row has no `deploymentUrl`.
  A box has `schedules`, and a row has `identity`. `boxSubtitle` holds the qualifier of the box.
- New on a row and a box of `@samebase/alchemy-kit/stack`: `qualifier`, `addresses`, the name at the
  provider, `schedules`, `removalPolicy`, `variables`, `urlVariables` and `parts`; `detail` on a
  binding; `isSettled(status)`. A cron such as `17 */6 * * *` reads `Every 6 hours at :17`.
- Breaking, the dashboard API: `/api/stage` gives the new fields of a box and a row, a line as
  `{ from, to, labels }`, and `boxes` on a resource in place of `box`. `resourceCount`, `subtitle`
  and `schedule` are gone.

## 0.10.0

- New entries `@samebase/alchemy-kit/dashboard` and `@samebase/alchemy-kit/dashboard/cloudflare`: a
  dashboard for the stacks of an Alchemy v2 Cloudflare state store, which a stack deploys as a
  Worker behind Cloudflare Access. The package holds the built UI. The code was the unpublished
  package `@samebase/alchemy-dashboard`.
- `@alchemy.run/cloudflare` is an optional peer dependency. Only the dashboard needs it.

## 0.9.1

- The icons of the pull request comment are in `assets/stack-comment` of this package, and the
  comment loads them from there. They were in the folder of `@samebase/alchemy-convex`. A comment
  that an earlier version wrote shows no icons until its next update.

## 0.9.0

- Breaking: `withRunRecord` writes the run record under the key `__deployment_run__`, in a shape
  that names no product and no single host, in place of `samebase.run` version 2:
  `{ version: 1, recordedAt, stackFile, repository, commit, ref, change, ci }`. `repositoryId`,
  `repositoryOwnerId` and `repositoryName` are `repository.id`, `repository.ownerId` and
  `repository.name`, with `provider` and `serverUrl`. `branch` is `ref`, the full ref such as
  `refs/heads/feature`. `pullRequest` is `change.id`, a string, with the pull request's `url` and
  `headCommit`. `headCommit` is `commit`, the commit that was checked out. `runUrl` and `source` are
  `ci`: `{ system: "github-actions", url }`, `{ system: "unknown" }` for another CI that sets `CI`,
  or `null` for a deploy run by hand.
- New entry `@samebase/alchemy-kit/deployment-run`, which imports nothing from Node:
  `DEPLOYMENT_RUN_KEY`, the type `DeploymentRun`, and `deploymentRunOf(output)`, which reads
  `__deployment_run__`, else a `samebase.run` record of version 1 or 2, and gives both in the new
  shape. The Alchemy dashboard, the pull request comment and the rename check read both, so a stage
  shows its run until it deploys again with this release.
- A run writes what it knows. A field that the run cannot find is left out, never `null`, and the
  record is still written; one warning in the log names each such field and why. Before, a missing
  value wrote no record at all. A checkout without a github.com `origin`, a detached HEAD, or a
  failed GitHub API request now writes `{ version, recordedAt, ci }` and whatever else git gives. A
  GitHub Enterprise server is recorded with its own `serverUrl`.
- The rename check needs a github.com repository id and a stack file in the record of the run, and
  is skipped without them.
- Breaking: `RUN_RECORD_KEY`, `RunRecordError` and the type `RunRecord` are gone. Use
  `DEPLOYMENT_RUN_KEY` and `DeploymentRun` of `@samebase/alchemy-kit/deployment-run`. `runRecord`
  cannot fail and gives a `DeploymentRun`; `renamedStack` and `outputWithRunRecord` take one.

## 0.8.0

- The pull request comment moved here from `@samebase/alchemy-convex`: the entry
  `@samebase/alchemy-kit/stack-comment` and the command `alchemy-kit stack-comment`. The command
  reads the state store that the repository's `alchemy.run.ts` configures, opened for the stage
  `pr-<number>`, so a stack in any store gets the comment.

## 0.7.0

- Each box of `stageDiagram` has `bindings`: the resource bindings of its Workers, each with its
  `env` name, the kind as the Cloudflare dashboard names it (such as `Durable Object` or
  `D1 database`), a Lucide icon, the target that its own fields name (such as the class
  `PageStore`), and the other box that it names, if one does. Every binding type that Alchemy writes
  is read, not only R2. A binding that holds a value (plain text, secret, JSON, secret key) is left
  out. A binding to a box that `downstream` does not connect gets a line too.
- A binding names a row only of its target type, by the identifiers of that type: an R2 bucket by
  its name and jurisdiction, a D1 database by its id, a Worker by its name, and so on. A binding
  name that only looks like the logical id of a row no longer names it. A line carries only the
  binding names of the box that uses the other, and two Workers that bind each other get a line each
  way.

## 0.6.0

- The run record is version 2: `repositoryId` and `repositoryOwnerId`, the GitHub ids as digits, and
  `repositoryName` in place of `repository`. A rename of the repository keeps the ids. On GitHub
  Actions they come from `GITHUB_REPOSITORY_ID` and `GITHUB_REPOSITORY_OWNER_ID`. A checkout gets
  them, and the current name, from one request to the GitHub API, with `GITHUB_TOKEN`, `GH_TOKEN`,
  the `gh` login, or no token. Only github.com is supported. A run that cannot get the ids writes no
  record. Samebase must accept version 2 before an app deploys with this release.
- A deploy can now stop. `withRunRecord` stops a run at the first `list` of a stack that has no
  stage when the `prod` output of another stack has a version 2 record with the same `repositoryId`
  and `stackFile`: the repository was renamed, and the run would make a second, empty app. The error
  names the other stack. Write that name as the stack name in the stack file. `renamedStack` is the
  check without a store.

## 0.5.0

- New entry `@samebase/alchemy-kit/stack`: `stageDiagram(rows)` reads the state rows of a stage and
  gives its main resources as boxes, the other rows folded into them, and the lines between the
  boxes with their binding names. `stageTree(diagram)` gives the boxes as a tree, each under the box
  that uses it. Samebase draws its stack diagram, its resource list and its pull request comment
  from them. It keeps no secret of a row.

## 0.4.0

- New entry `@samebase/alchemy-kit/ui`: `resourceTypeUI(type)` gives a name, a Lucide icon, a colour
  and a category for each Alchemy resource type, from alchemy-run/alchemy pull request #1441. It
  imports no Alchemy, Effect or React.

## 0.3.0

- Breaking: needs `alchemy@2.0.0-beta.87` (was `2.0.0-beta.85`) and `effect` 4.1.4 or later.
- The layer of `GitHubState.state()` needs `SecureRandom` as well as `HttpClient`. An Alchemy stack
  provides both, so a stack does not change. Alchemy's `BucketState` makes its lease tokens with
  `SecureRandom` since beta.86.

## 0.2.2

- A preview that reads a resource of `prod` no longer fails with
  `another deploy holds the GitHub state lock` when a deploy of `prod` runs at the same time. Two
  previews that read `prod` also run at the same time now. `get` and `getOutput` take no lock on a
  stage that the run has not locked: they read the one file from the state branch. Everything else
  locks its stage as before, so a deploy holds the lock of its stage from its first `list`. A run
  gives the first answer of each such read again. A run that later locks a stage it read from stops
  with an error if another deploy changed those records in between.

## 0.2.1

- The GitHub state store lists a stack whose name has a `/`, such as `owner/name`, with its whole
  name, and lists only the stages of that stack. Before, the list of stacks gave `owner`, so the
  `alchemy state` commands and a tool that lists the stacks found no stack with such a name.

## 0.2.0

- New entry `@samebase/alchemy-kit/run-record`: `withRunRecord` adds the record of the run to each
  stage output, over any state layer. It moved from `@samebase/alchemy-convex`, which now takes it
  from this package.

## 0.1.2

- No code change. A new README: a diagram of the store, a quick start, the options, the laptop
  setup, and the shape of a state file.

## 0.1.1

- No code change. The first release that the release workflow publishes, through npm trusted
  publishing.

## 0.1.0

- First release: `@samebase/alchemy-kit/github-state`, an Alchemy state store on a branch of a
  GitHub repository, with each secret sealed with AES-256-GCM under the key in
  `ALCHEMY_GITHUB_STATE_KEY`.
