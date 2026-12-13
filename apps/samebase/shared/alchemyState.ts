import {
  decodeDeploymentRun,
  decodeSamebaseRun,
  DEPLOYMENT_RUN_KEY,
  gitHubRepositoryIdOf,
  RUN_RECORD_KEYS,
  SAMEBASE_RUN_KEY,
} from "@samebase/alchemy-kit/deployment-run";
import { namespaceOf, type StateRow } from "@samebase/alchemy-kit/stack";
import { isRecord } from "@samebase/dependent/main";
import { validate } from "convex-helpers/validators";
import { v } from "convex/values";
import type {
  AlchemyDeploymentRun,
  AlchemySetupStatus,
  AlchemyStack,
  AlchemyStateObservation,
  AlchemyStoredStage,
} from "./alchemyStateModel";
import { REPOSITORY_ROOT_DIRECTORY } from "./repositoryRootDirectory";

const { array, literal, number, object, optional, string, union } = v;

/**
Alchemy's `encodeState` writes a `Redacted` value in clear text as `{ "__redacted__": <value> }`, and
its `reviveState` reads every object with this key as a secret.

@see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.80/packages/alchemy/src/State/StateEncoding.ts#L87-L91
@see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.80/packages/alchemy/src/State/StateEncoding.ts#L138-L140
*/
export const ALCHEMY_REDACTED_MARKER = "__redacted__";

/**
A state file that Alchemy's state encryption sealed starts with an `alchemy:sealed:1:<by>:<wrapped
key>` line, then the JSON of the state, in which each secret is `{ "__sealed__": <ciphertext> }`.

@see https://github.com/alchemy-run/alchemy/blob/44fd6d06fb28929e843553b228b7734aadd00908/packages/alchemy/src/State/StateEncryption.ts#L32-L52
*/
const ALCHEMY_SEALED_PREFIX = "alchemy:sealed:1:";
const ALCHEMY_SEALED_MARKER = "__sealed__";

/**
Alchemy state holds each `Redacted` value in clear text, or sealed. This parses a text of the state,
keeps the key of each secret, and replaces its value with `{ "__redacted__": null }`, so neither the
value nor its ciphertext leaves the action.
*/
export function parseWithoutSecretValues(text: string): unknown {
  const json = text.startsWith(ALCHEMY_SEALED_PREFIX) ? text.slice(text.indexOf("\n") + 1) : text;
  return JSON.parse(json, (_key, current: unknown) =>
    isRecord(current) && (ALCHEMY_REDACTED_MARKER in current || ALCHEMY_SEALED_MARKER in current)
      ? { [ALCHEMY_REDACTED_MARKER]: null }
      : current,
  );
}

/** The rows of a stage as the store gives them, each with its state parsed. */
export function stateRows(resources: readonly { fqn: string; value: string }[]): StateRow[] {
  return resources.map(({ fqn, value }) => {
    const state: unknown = JSON.parse(value);
    return { fqn, state };
  });
}

/**
A binding that `bindComponent` writes on a `Convex.Deployment` row: the installed component `path`
from the app's `convex.config.ts`, such as `mail` or `workspace/mail`, owns the resources of the
Alchemy `namespace` in the same stack and stage. `namespace` lists the namespace ids from the stack
root, such as `["Mail/Shared", "Inbox"]`, and `[]` is the stack root.

@see https://github.com/samebase/alchemy-convex/blob/v0.10.0/src/Component.ts#L22-L54
*/
const vAlchemyConvexComponentBinding = object({
  data: object({ type: literal("component"), path: string(), namespace: array(string()) }),
});

/**
The state of a `Convex.Deployment` resource. `props.project` holds every attribute of the project
when the stack passes a `Convex.Project` resource, and only `projectId` otherwise (measured).
`props.rootDir` is the app directory relative to the directory of the stack file, "." included.
`props.source` is the Convex functions directory relative to `rootDir`, as a path or as an object
with `path`; a deployment without `source` pushes nothing. `attr.url` is the client URL, such as
`https://happy-animal-123.convex.cloud`, and `attr.siteUrl` the HTTP actions URL. Alchemy writes
`bindings` on every row, and a `Convex.Deployment` takes only component bindings.

@see https://github.com/samebase/alchemy-convex/blob/v0.8.0/src/Deployment.ts#L86-L120
@see https://github.com/samebase/alchemy-convex/blob/v0.8.0/src/Deployment.ts#L178-L194
@see https://github.com/samebase/alchemy-convex/blob/v0.10.0/src/Deployment.ts#L145-L151
@see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.83/packages/alchemy/src/Apply.ts#L521-L547
*/
export const vAlchemyConvexDeploymentState = object({
  resourceType: literal("Convex.Deployment"),
  props: object({
    project: object({ projectId: number(), slug: optional(string()), teamId: optional(number()) }),
    rootDir: string(),
    source: optional(union(string(), object({ path: string() }))),
  }),
  attr: object({ projectId: number(), name: string(), url: string(), siteUrl: string() }),
  bindings: array(vAlchemyConvexComponentBinding),
});

/**
The state of a `Convex.Project` resource.

@see https://github.com/samebase/alchemy-convex/blob/v0.7.0/src/Project.ts#L57-L64
*/
export const vAlchemyConvexProjectState = object({
  resourceType: literal("Convex.Project"),
  attr: object({ projectId: number(), slug: string(), teamId: number() }),
});

/**
The state of a `Cloudflare.Worker` resource. `attr.url` is the most significant URL of the Worker:
its custom domain, else an alias, else its workers.dev URL. A Worker that no URL reaches has none.
`attr.urls` lists every URL that serves the Worker, `attr.url` first, and no zone route.
`attr.routes` lists the zone routes, such as `e.samebase.com/*`: the `url` of a route is the origin
of its host, and a route with a wildcard host, such as `*.json.md/*`, has none.

@see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.83/packages/alchemy/src/Cloudflare/Workers/Worker.ts#L1149-L1198
@see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.83/packages/alchemy/src/Cloudflare/Workers/RoutePattern.ts#L88-L95
*/
export const vAlchemyCloudflareWorkerState = object({
  resourceType: literal("Cloudflare.Worker"),
  attr: object({
    workerName: string(),
    url: optional(string()),
    urls: array(string()),
    routes: array(object({ pattern: string(), url: optional(string()) })),
  }),
});

/**
The state of a `Cloudflare.R2.Bucket` resource. These attributes identify the bucket in Cloudflare.

@see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.83/packages/alchemy/src/Cloudflare/R2/Bucket.ts#L263-L280
*/
export const vAlchemyCloudflareR2BucketState = object({
  resourceType: literal("Cloudflare.R2.Bucket"),
  attr: object({ bucketName: string(), accountId: string(), jurisdiction: string() }),
});

/**
The path from the repository root of `paths` joined below the directory of the stack file, such as
`apps/x/convex` for `apps/x/alchemy.run.ts` with `.` and `./convex`, or `.` for the root. Null for an
absolute path or a path outside the repository.
*/
export function stackPath(stackFile: string, ...paths: readonly string[]): string | null {
  if (paths.some((path) => path.startsWith("/"))) {
    return null;
  }
  const parts: string[] = [];
  for (const part of [
    ...stackFile.split("/").slice(0, -1),
    ...paths.flatMap((path) => path.split("/")),
  ]) {
    if (part === "..") {
      if (parts.pop() === undefined) {
        return null;
      }
    } else if (part !== "" && part !== ".") {
      parts.push(part);
    }
  }
  return parts.length === 0 ? "." : parts.join("/");
}

/**
The deployed resources of one stage of a stack, by type. `stackFile` is the stack file of the
stage's run record. The code location of a Convex deployment is its `source` below `props.rootDir`
below the directory of the stack file, and null without `source` or without a known stack file. A
row that no validator accepts, such as one without `attr` from an interrupted deploy, and a
deployment whose `rootDir` leaves the repository are left out. One deployment can have two rows,
because a stack creates it in one resource to learn its URL and pushes to it in another: it has one
entry here, the row with the code.
*/
export function stageResources(stage: {
  stackFile: string | undefined;
  resources: readonly { fqn: string; value: string }[];
}) {
  const { stackFile } = stage;
  const states = stateRows(stage.resources);

  const convexDeployments = states.flatMap(({ fqn, state }) => {
    if (!validate(vAlchemyConvexDeploymentState, state, { allowUnknownFields: true })) {
      return [];
    }
    const { rootDir, source } = state.props;
    const sourcePath = typeof source === "string" ? source : source?.path;
    if (stackFile === undefined) {
      return [{ fqn, state, codeLocation: null }];
    }
    return stackPath(stackFile, rootDir) === null
      ? []
      : [
          {
            fqn,
            state,
            codeLocation:
              sourcePath === undefined ? null : stackPath(stackFile, rootDir, sourcePath),
          },
        ];
  });
  const deploymentByName = new Map<string, (typeof convexDeployments)[number]>();
  for (const deployment of convexDeployments) {
    const { name } = deployment.state.attr;
    const seen = deploymentByName.get(name);
    if (seen === undefined || seen.codeLocation === null) {
      deploymentByName.set(name, deployment);
    }
  }

  return {
    convexDeployments: [...deploymentByName.values()],
    workers: states.flatMap(({ fqn, state }) =>
      validate(vAlchemyCloudflareWorkerState, state, { allowUnknownFields: true })
        ? [{ fqn, state }]
        : [],
    ),
    r2Buckets: states.flatMap(({ fqn, state }) =>
      validate(vAlchemyCloudflareR2BucketState, state, { allowUnknownFields: true })
        ? [{ fqn, state }]
        : [],
    ),
  };
}

/** A GitHub repository: its numeric id and `owner/name`. */
export type AlchemyRepository = {
  githubRepositoryDatabaseId: string;
  githubRepositoryFullName: string;
};

/**
The run record of a stage output, if it is a run of `repository`: a record with a github.com
repository id matches by that id, in any format. A repository without a known id has no such run.
*/
function runOf(
  output: Record<string, unknown>,
  repository: { githubRepositoryDatabaseId: string | undefined; githubRepositoryFullName: string },
): AlchemyDeploymentRun | undefined {
  const current = decodeDeploymentRun(output[DEPLOYMENT_RUN_KEY]);
  if (current !== undefined) {
    const id = gitHubRepositoryIdOf(current);
    return id !== undefined && id === repository.githubRepositoryDatabaseId ? current : undefined;
  }
  const old = decodeSamebaseRun(output[SAMEBASE_RUN_KEY]);
  if (old === undefined) {
    return undefined;
  }
  const id = gitHubRepositoryIdOf(old);
  // Version 1 of `samebase.run` has no ids and names the repository by `owner/name`: delete once no store holds one.
  const matches =
    id === undefined
      ? old.repository?.name === repository.githubRepositoryFullName
      : id === repository.githubRepositoryDatabaseId;
  return matches ? old : undefined;
}

/**
The commit that a stage deployed, as a person sees it: the head of the pull request, else the
deployed commit. Null when the record names neither.
*/
export function deployedHeadCommit(run: AlchemyDeploymentRun): string | null {
  return run.change?.headCommit ?? run.commit ?? null;
}

/** The run line of a stack card (see `stackCards`), or null when it deployed `headCommit`. */
function runLine(run: AlchemyDeploymentRun, headCommit: string | null) {
  const deployed = deployedHeadCommit(run);
  return !headCommit || deployed === null || deployed === headCommit
    ? null
    : { deployedHeadCommit: deployed, recordedAt: run.recordedAt, runUrl: run.ci?.url ?? null };
}

/**
The stacks of `repository` that Samebase shows, from the stages that the store gives. Samebase shows
a stage only after its first full successful deploy: its output is a JSON object whose run record,
under `__deployment_run__` or `samebase.run`, is of `repository` (`runOf`). A stage while its first
deploy runs, a stage whose deploys did not complete, and a stage that an older stack wrote without a
run record have no such output. The `output` of a stage is the JSON of its output without the run
record keys. A stack without a stage that Samebase shows is left out. Stacks and stages keep the
order of the store. A store read on the server removes the secret values before it calls this.
`store` is the store that gave the stages.
*/
export function readDeployedStacks(
  stacks: readonly { name: string; stages: readonly AlchemyStoredStage[] }[],
  repository: Parameters<typeof runOf>[1],
  store: AlchemyStack["store"],
): AlchemyStack[] {
  return stacks.flatMap((stack) => {
    const stages = stack.stages.flatMap((stage) => {
      const output: unknown = stage.output === null ? null : JSON.parse(stage.output);
      if (!isRecord(output)) {
        return [];
      }
      const run = runOf(output, repository);
      const stackOutput = Object.fromEntries(
        Object.entries(output).filter(([key]) => !RUN_RECORD_KEYS.includes(key)),
      );
      return run === undefined
        ? []
        : [
            {
              name: stage.name,
              run,
              resources: stage.resources,
              output: JSON.stringify(stackOutput),
            },
          ];
    });
    return stages.length === 0 ? [] : [{ name: stack.name, store, stages }];
  });
}

/**
The setup status of a repository_actions repository from its stacks. A stage of the repository has
the run record of a completed deploy, so a `prod` stage of any of its stacks is a completed
production deploy.
*/
export function readAlchemySetupStatus(stacks: readonly AlchemyStack[]): AlchemySetupStatus {
  return stacks.some((stack) => stack.stages.some((stage) => stage.name === "prod"))
    ? { state: "done" }
    : { state: "no_successful_deployment" };
}

/**
The stacks of a repository as the overview shows them at the stage `stage`, such as `prod` for the
default branch or `pr-12` for pull request 12: one card for each stack with that stage, in stack
file order. `folder` is the directory of the stack file, `/` for the root, and null when the repository has one stack
and its stack file is at the root, on every stage. A stack file outside the repository, or one the
run record does not name, has no card.

`run` is the run line of the card: the last completed deploy of the stage, from the one run record of
that deploy: its commit as `deployedHeadCommit` (`deployedHeadCommit`), with its `recordedAt` and
the CI run as `runUrl`. A record that names no commit gives none. The overview
shows `headCommit` above the cards, the head of the default branch or of the pull request, so a
stage that deployed that commit has no run line. A `headCommit` that is not known yet (null) also
gives none. The run record and GitHub both give full commit hashes.

`address` is where the stack serves: the first Convex deployment by fqn at its `convexSite` custom
domain with the fewest labels, such as samebase.com before api.samebase.com (the oldest on a tie),
else at its `siteUrl`, which a failed read of the custom domains also gives. Only the
production deployments have a live read, so a preview deployment serves at its `siteUrl`. A stack
without a Convex deployment serves at the URL of its first Worker that has one, `addressWorker` (its
fqn), and a stack with neither has no address. The row of `addressWorker` in the card does not
repeat the address.
*/
export function stackCards({
  stacks,
  liveDeployments,
  stage: stageName,
  headCommit,
}: Pick<Extract<AlchemyStateObservation, { store: "found" }>, "stacks" | "liveDeployments"> & {
  stage: string;
  headCommit: string | null;
}) {
  const cards = stacks
    .flatMap((stack) => {
      const stage = stack.stages.find((candidate) => candidate.name === stageName);
      const stackFile = stage?.run.stackFile;
      const directory = stackFile === undefined ? null : stackPath(stackFile);
      if (!stage || stackFile === undefined || directory === null) {
        return [];
      }

      const { run } = stage;
      const resources = stageResources({ stackFile, resources: stage.resources });
      // The store gives the rows of a stage in fqn order.
      const deployment = resources.convexDeployments.at(0);
      const siteDomain = deployment
        ? liveDeployments
            .find((live) => live.deploymentName === deployment.state.attr.name)
            ?.customDomains.filter((domain) => domain.requestDestination === "convexSite")
            .sort((left, right) => left.domain.split(".").length - right.domain.split(".").length)
            .at(0)
        : undefined;
      const addressWorker = deployment
        ? undefined
        : resources.workers.find(({ state }) => state.attr.url);
      return [
        {
          stack: stack.name,
          store: stack.store,
          stackFile,
          folder: directory === "." ? REPOSITORY_ROOT_DIRECTORY : directory,
          run: runLine(run, headCommit),
          address: !deployment
            ? (addressWorker?.state.attr.url ?? null)
            : siteDomain
              ? `https://${siteDomain.domain}`
              : deployment.state.attr.siteUrl,
          addressWorker: addressWorker?.fqn ?? null,
          resources,
          /** The rows of the stage, each with its state parsed. */
          stageRows: stateRows(stage.resources),
        },
      ];
    })
    .sort(
      (left, right) =>
        left.stackFile.localeCompare(right.stackFile) ||
        left.stack.localeCompare(right.stack) ||
        left.store.localeCompare(right.store),
    );

  return cards.map((card) => ({
    ...card,
    folder: stacks.length === 1 && card.folder === REPOSITORY_ROOT_DIRECTORY ? null : card.folder,
  }));
}

/**
The resources of a stage under the installed Convex components that own them, by the `bindings` of
the `Convex.Deployment` rows of the stage. A resource belongs to the component of the longest bound
namespace that its row's `namespace` starts with, so a child namespace bound to another component
takes precedence. The fqn does not decide: a slash in a logical id or in a namespace id, such as
`Mail/Shared`, is not a namespace boundary. A component is installed in one deployment, so
`deployment` is the row whose binding names it. `others` are the resources outside every bound
namespace. Components are in path order, then in the order of their first resource, and each list
keeps the order of `resources`.
*/
export function groupResourcesByComponent<Resource extends { state: unknown }>(
  resources: readonly Resource[],
) {
  const bindings = resources
    .flatMap((deployment) =>
      validate(vAlchemyConvexDeploymentState, deployment.state, { allowUnknownFields: true })
        ? deployment.state.bindings.map(({ data }) => ({ deployment, ...data }))
        : [],
    )
    .sort((left, right) => right.namespace.length - left.namespace.length);
  const others: Resource[] = [];
  const components: { path: string; deployment: Resource; resources: Resource[] }[] = [];

  for (const resource of resources) {
    const namespace = namespaceOf(isRecord(resource.state) ? resource.state["namespace"] : null);
    const owner = bindings.find((binding) =>
      binding.namespace.every((id, index) => namespace[index] === id),
    );
    if (owner === undefined) {
      others.push(resource);
      continue;
    }
    const component = components.find(
      ({ deployment, path }) => deployment === owner.deployment && path === owner.path,
    );
    if (component === undefined) {
      components.push({ path: owner.path, deployment: owner.deployment, resources: [resource] });
    } else {
      component.resources.push(resource);
    }
  }

  return {
    others,
    components: components.sort((left, right) => left.path.localeCompare(right.path)),
  };
}
