import { useMemo, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readAlchemySetupStatus } from "../../../shared/alchemyState";
import { repositoryExternalDataQueryKey } from "./repositoryExternalDataQueryKey";
import { TestRouterProvider } from "@/test/TestRouterProvider";
import {
  RepositoryOverviewLoadingPage,
  RepositoryOverviewPage,
} from "@/repository/dashboard/RepositoryOverviewPage";
import {
  type RepositoryFolderCallbacks,
  RepositoryOverviewOrganizationSidebar,
  RepositoryOverviewSidebarLoading,
} from "@/repository/dashboard/RepositoryOverviewSidebar";
import { buildAlchemyStackCards } from "@/repository/dashboard/repositoryEnvironmentRoots";
import type { RepositoryStackViewControl } from "@/repository/dashboard/RepositoryEnvironmentTree";
import type { RepositoryStackView } from "../../../convex/userPreferenceModel";
import type {
  RepositoryFolderState,
  RepositoryOrganizationTreeSettings,
  RepositoryWorkspaceSelected,
} from "@/repository/dashboard/repositoryWorkspaceModel";
import {
  type RepositoryOrganization,
  RepositoryOverviewListHeader,
  RepositoryOverviewPickerPane,
} from "@/repository/dashboard/RepositoryOverviewPickerPane";
import { SidebarLayoutFixtureFrame } from "@/components/SidebarLayoutFixtureFrame";
import type { UserRepositoryResult } from "../../../convex/repository/contracts/getUserRepositories";
import type {
  RepositoryDefaultBranchObservation,
  RepositoryPullRequest,
  RepositoryPullRequestsState,
} from "@/repository/dashboard/useRepositoryPullRequests";
import type { RepositorySidebarSummariesState } from "@/repository/dashboard/useRepositorySidebarSummaries";
import type { RepositoryAlchemyState } from "@/repository/dashboard/useRepositoryAlchemyState";
import type { RepositoryAlchemyStacks } from "@/repository/dashboard/useRepositoryProviderObservations";
import type { Id } from "../../../convex/_generated/dataModel";
import { observedSamebaseStackReply } from "../../../convex/repository/fixtures/observedSamebaseAlchemyState";
import { observedScoutR2Resources } from "../../../convex/repository/fixtures/observedScoutR2Resources";
import { ROLE_ACCESS_GRANTS } from "../../../shared/accessModel";
import type { AlchemyStateObservation } from "../../../shared/alchemyStateModel";
import {
  RepositoryOverviewDialogsVisualFixture,
  type RepositoryOverviewDialogsVisualMode,
} from "./RepositoryOverviewDialogsVisualFixture";
import {
  RepositoryConvexSchemaGraphVisualFixture,
  type RepositoryConvexSchemaGraphVisualMode,
} from "../../components/repository-dashboard/RepositoryConvexSchemaGraphVisualFixture";

export type RepositoryOverviewVisualMode =
  | RepositoryOverviewDialogsVisualMode
  | RepositoryConvexSchemaGraphVisualMode
  | "repository-overview-v2"
  | "repository-overview-v2-auto-pagination"
  | "repository-overview-v2-dev"
  | "repository-overview-v2-loading"
  | "repository-overview-v2-partial-loading"
  | "repository-overview-v2-provisioning-source"
  | "repository-overview-v2-provisioning-github"
  | "repository-overview-v2-provisioning-early-empty"
  | "repository-overview-v2-provisioning-complete-empty"
  | "repository-overview-v2-provisioning-stale-empty"
  | "repository-overview-v2-provisioning-commit"
  | "repository-overview-v2-provisioning-ready"
  | "repository-overview-v2-root"
  | "repository-overview-v2-r2"
  | "repository-overview-v2-disconnect-blocked"
  | "repository-overview-v2-store-unreadable";

const FIXTURE_NOW = Date.parse("2026-04-03T00:00:12Z");
function fakeRepositoryId(value = "jt7f8f6d9v7x5w4m3n2p1q0r1s7c9b8a"): Id<"repositories"> {
  // @ts-expect-error Convex ids are strings at runtime; this fixture only
  // needs a stable value for static rendering.
  return value;
}

function fakeOrganizationId(value: string): Id<"organizations"> {
  // @ts-expect-error Convex ids are strings at runtime; this fixture only
  // needs a stable value for static rendering.
  return value;
}

function fakeFolderId(value: string): Id<"ui_repositoryTree_folders"> {
  // @ts-expect-error Convex ids are strings at runtime; this fixture only
  // needs a stable value for static rendering.
  return value;
}

function fakeRepositoryProvisioningRunId(
  value: string,
): Id<"workflow_repositoryProvisioning_runs"> {
  // @ts-expect-error Convex ids are strings at runtime; this fixture only
  // needs a stable value for static rendering.
  return value;
}

const LIST_SPACING_REPOSITORY_ID = fakeRepositoryId();
const VISUAL_ORGANIZATION_ID = fakeOrganizationId("organization-samebase");
const VISUAL_NOTER_ORGANIZATION_ID = fakeOrganizationId("organization-noter");
const VISUAL_EMPTY_ORGANIZATION_ID = fakeOrganizationId("organization-empty");
const LIST_SPACING_REPOSITORY = {
  repositoryId: LIST_SPACING_REPOSITORY_ID,
  organizationId: VISUAL_ORGANIZATION_ID,
  cloudflareAccountId: "fe57d01d7ab41f60d00ba1aade20eb33",
  convexTeamId: "samebase-team-id",
  githubOwnerLogin: "samebase",
  githubRepositoryName: "samebase",
  githubRepositoryFullName: "samebase/samebase",
  defaultBranch: "main",
  fileCount: 18,
  sourceSetup: { status: "ready" },
  providerSetup: { status: "ready" },
  providerPlan: null,
  providerWrite: { status: "idle", lastWriteAt: {} },
  deletion: {
    state: "not_deleting",
    deleteAction: { state: "available" },
  },
  isSamebaseManaged: true,
  hasConnectedGitHubRepository: true,
} satisfies UserRepositoryResult;

/**
The Worker of the captured PosthogProxy row of samebase/samebase as `workerName`, served at its
workers.dev URL.
*/
function fixtureWorkerRow(workerName: string): string {
  const [, proxyRow] = observedSamebaseStackReply.value.stages[2].resources;
  const url = `https://${workerName}.samebase.workers.dev`;
  return proxyRow.value
    .replaceAll("samebase-posthog-proxy", workerName)
    .replace('"urls":[]', `"url":"${url}","urls":["${url}"]`);
}

const DOCS_SITE_ACCOUNT_ID = "0d0c5517e0000000000000000000a11c";

/**
The Worker `env` bindings as Alchemy beta.87 records them: the env key is the `sid`, and the data
holds the Cloudflare binding with the same name.

@see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.87/packages/cloudflare/src/Workers/WorkerAsyncBindings.ts#L292-L294
*/
const docsSiteBinding = (binding: { type: string; name: string } & Record<string, string>) => ({
  sid: binding.name,
  data: { bindings: [binding] },
});

/** A Worker row of the docs-site stack. */
const docsSiteWorker = (
  logicalId: string,
  url: string | null,
  bindings: ReturnType<typeof docsSiteBinding>[],
  downstream: string[],
  more: { attr: Record<string, unknown>; props: Record<string, unknown> },
) => ({
  fqn: logicalId,
  value: JSON.stringify({
    logicalId,
    status: "created",
    resourceType: "Cloudflare.Worker",
    attr: {
      workerName: `docs-site-${logicalId.toLowerCase()}-prod`,
      accountId: DOCS_SITE_ACCOUNT_ID,
      ...(url === null ? { urls: [] } : { url, urls: [url] }),
      ...more.attr,
    },
    props: more.props,
    bindings,
    downstream,
  }),
});

/** A row of the docs-site stack that a Worker binds. */
const docsSiteBound = (
  logicalId: string,
  resourceType: string,
  attr: Record<string, string>,
  props: Record<string, string>,
  downstream: string[],
) => ({
  fqn: logicalId,
  value: JSON.stringify({
    logicalId,
    status: "created",
    resourceType,
    attr: { ...attr, accountId: DOCS_SITE_ACCOUNT_ID },
    props,
    bindings: [],
    downstream,
  }),
});

/** The shape mirrors a real two-Worker stack: 2 Workers, 2 R2 buckets, 2 D1 databases, 5 bindings. */
const DOCS_SITE_RESOURCES = [
  docsSiteWorker(
    "Reader",
    "https://docs-site.example.workers.dev",
    [
      docsSiteBinding({ type: "r2_bucket", name: "SITE", bucketName: "docs-site-site-pages" }),
      docsSiteBinding({
        type: "d1",
        name: "SEARCH",
        databaseId: "5e4c0b1d-0000-4000-8000-00000000d0c5",
      }),
      docsSiteBinding({ type: "service", name: "INGEST", service: "docs-site-ingest-prod" }),
      docsSiteBinding({ type: "durable_object_namespace", name: "PAGES", className: "PageStore" }),
      docsSiteBinding({ type: "assets", name: "ASSETS" }),
    ],
    [],
    {
      attr: { urls: ["https://docs-site.example.workers.dev", "https://docs.example.com"] },
      props: { compatibility: { date: "2026-10-01" } },
    },
  ),
  docsSiteWorker(
    "Ingest",
    null,
    [
      docsSiteBinding({ type: "r2_bucket", name: "RAW", bucketName: "docs-site-raw-pages" }),
      docsSiteBinding({
        type: "d1",
        name: "FETCHES",
        databaseId: "fe7c4e50-0000-4000-8000-00000000d0c5",
      }),
    ],
    ["Reader"],
    {
      attr: { crons: ["0 3 * * *"] },
      props: { crons: ["0 3 * * *"], compatibility: { date: "2026-10-01" } },
    },
  ),
  docsSiteBound(
    "SitePages",
    "Cloudflare.R2.Bucket",
    {
      bucketName: "docs-site-site-pages",
      jurisdiction: "default",
      location: "weur",
      storageClass: "Standard",
    },
    {},
    ["Reader"],
  ),
  docsSiteBound(
    "Search",
    "Cloudflare.D1Database",
    {
      databaseId: "5e4c0b1d-0000-4000-8000-00000000d0c5",
      databaseName: "docs-site-search",
      jurisdiction: "default",
    },
    { primaryLocationHint: "weur" },
    ["Reader"],
  ),
  docsSiteBound(
    "RawPages",
    "Cloudflare.R2.Bucket",
    { bucketName: "docs-site-raw-pages", jurisdiction: "default" },
    {},
    ["Ingest"],
  ),
  docsSiteBound(
    "Fetches",
    "Cloudflare.D1Database",
    { databaseId: "fe7c4e50-0000-4000-8000-00000000d0c5", databaseName: "docs-site-fetches" },
    {},
    ["Ingest"],
  ),
];

/**
The stacks of samebase/samebase from the captured rows of its stages `prod` and `pr-1768`: the root
stack, whose Site deployment serves at its custom domain samebase.com and binds the `mail` component
to the namespace `Mail` of an inbox Worker and a Scout bucket, and the stack of apps/sidebars-example
with only a Worker. The root stack has the captured preview of pull request 1768 as the stage
`pr-1260` of the first fixture pull request. Each stage deployed the head commit that the overview
shows, so no card has a run line.
*/
const FIXTURE_STACKS = ((): RepositoryAlchemyStacks => {
  const [, preview, prod] = observedSamebaseStackReply.value.stages;
  const [, , projectRow, siteRow] = prod.resources;
  const [, , previewSiteRow] = preview.resources;
  const [, workspacesProdRow] = observedScoutR2Resources;
  const inMail = (value: string) => value.replace(/}$/, ',"namespace":{"Id":"Mail"}}');
  // The captured run record of the stage with the stack file at the repository root, for the head
  // commit of the fixture default branch.
  const record = {
    version: 1,
    recordedAt: "2026-10-22T08:22:58.152Z",
    stackFile: "alchemy.run.ts",
    repository: { provider: "github", serverUrl: "https://github.com", name: "samebase/samebase" },
    commit: "81145b7d2a32186823452c7515b2d5ba2d79b350",
    ref: "refs/heads/main",
    ci: {
      system: "github-actions",
      url: "https://github.com/samebase/samebase/actions/runs/39746887572/attempts/1",
    },
  } as const;
  // The head commit of the fixture pull request 1260.
  const pullRequestHead = "0000000000000000000000000000000000000001";
  return {
    store: "found",
    liveDeployments: [
      {
        deploymentName: "clear-butterfly-858",
        dashboardUrl: "https://dashboard.convex.dev/t/nicu/samebase/clear-butterfly-858",
        region: "aws-us-east-1",
        customDomains: [
          { domain: "api.samebase.com", requestDestination: "convexSite" },
          { domain: "cloud.samebase.com", requestDestination: "convexCloud" },
          { domain: "samebase.com", requestDestination: "convexSite" },
        ],
      },
    ],
    stacks: [
      {
        name: "samebase/samebase",
        store: "convex",
        stages: [
          {
            name: "pr-1260",
            // The captured run record of `pr-1768`, for the head commit of the pull request.
            run: {
              ...record,
              ref: "refs/heads/alchemy-root-stack",
              commit: pullRequestHead,
              change: {
                id: "1260",
                url: "https://github.com/samebase/samebase/pull/1260",
                headCommit: pullRequestHead,
              },
              ci: {
                system: "github-actions",
                url: "https://github.com/samebase/samebase/actions/runs/39756039340/attempts/1",
              },
              recordedAt: "2026-10-22T09:34:35.577Z",
            },
            resources: [previewSiteRow],
            output: '{"url":"https://aware-bobcat-542.convex.site"}',
          },
          {
            name: "prod",
            run: record,
            resources: [
              {
                fqn: "Mail/Inbox",
                value: inMail(fixtureWorkerRow("samebasemail-inbox-prod-lozzg2cltoglxke7")),
              },
              { fqn: "Mail/WorkspacesProd", value: inMail(workspacesProdRow.value) },
              projectRow,
              {
                fqn: "Site",
                value: siteRow.value
                  .replace('"type":"prod"', '"type":"prod","rootDir":"apps/samebase"')
                  .replace(
                    '"bindings":[]',
                    '"bindings":[{"sid":"convex.component:[\\"Mail\\"]","data":{"type":"component","path":"mail","namespace":["Mail"]}}]',
                  ),
              },
            ],
            output: '{"url":"https://clear-butterfly-858.convex.site"}',
          },
        ],
      },
      {
        name: "samebase/samebase/apps/sidebars-example",
        store: "convex",
        stages: [
          {
            name: "prod",
            run: {
              ...record,
              repository: { ...record.repository, id: "1021726325", ownerId: "285392744" },
              stackFile: "apps/sidebars-example/alchemy.run.ts",
            },
            resources: [
              { fqn: "Site", value: fixtureWorkerRow("samebase-monorepo-sidebars-example") },
            ],
            output: "{}",
          },
        ],
      },
      {
        name: "samebase/samebase/apps/docs-site",
        store: "convex",
        stages: [
          {
            name: "prod",
            run: { ...record, stackFile: "apps/docs-site/alchemy.run.ts" },
            resources: DOCS_SITE_RESOURCES,
            output: '{"url":"https://docs-site.example.workers.dev"}',
          },
        ],
      },
    ],
  };
})();

function loadedStore(observation: AlchemyStateObservation): RepositoryAlchemyState {
  return { state: "loaded", observation, refreshFailed: false, reload: () => {} };
}

/** A store that holds no stack of the repository, such as the store of an old app's team. */
const NO_STACK_STORE = loadedStore({ store: "found", stacks: [], liveDeployments: [] });

const SIDEBAR_LIST_SELECTED_REPOSITORY_ID = fakeRepositoryId("jt7f8f6d9v7x5w4m3n2p1q0r1s7c9b8c");
const SIDEBAR_LIST_REPOSITORIES = [
  {
    ...LIST_SPACING_REPOSITORY,
    repositoryId: LIST_SPACING_REPOSITORY_ID,
    githubOwnerLogin: "samebase",
    githubRepositoryName: "samebase",
    githubRepositoryFullName: "samebase/samebase",
  },
  {
    ...LIST_SPACING_REPOSITORY,
    repositoryId: SIDEBAR_LIST_SELECTED_REPOSITORY_ID,
    githubOwnerLogin: "samebase",
    githubRepositoryName: "marketing-site",
    githubRepositoryFullName: "samebase/marketing-site",
  },
  {
    ...LIST_SPACING_REPOSITORY,
    repositoryId: fakeRepositoryId("jt7f8f6d9v7x5w4m3n2p1q0r1s7c9b8d"),
    organizationId: VISUAL_NOTER_ORGANIZATION_ID,
    githubOwnerLogin: "noter",
    githubRepositoryName: "guestbook",
    githubRepositoryFullName: "noter/guestbook",
  },
] satisfies UserRepositoryResult[];

const FIXTURE_FOLDER_CALLBACKS = {
  onDeleteRepositoryFolder: async () => {},
  onMoveRepositoryFolder: async () => {},
  onMoveRepositoryToFolder: async () => {},
  onRenameRepositoryFolder: async () => {},
  onSetRepositoryFolderCollapsed: async () => {},
} satisfies RepositoryFolderCallbacks;

const VISUAL_PRODUCTS_FOLDER_ID = fakeFolderId("folder-products");
const VISUAL_FOLDER_STATE = {
  assignments: [
    {
      folderId: VISUAL_PRODUCTS_FOLDER_ID,
      repositoryId: SIDEBAR_LIST_SELECTED_REPOSITORY_ID,
    },
  ],
  folders: [
    {
      _id: VISUAL_PRODUCTS_FOLDER_ID,
      collapsed: false,
      name: "Products",
      organizationId: VISUAL_ORGANIZATION_ID,
      position: 0,
    },
    {
      _id: fakeFolderId("folder-archive"),
      collapsed: false,
      name: "Archive",
      organizationId: VISUAL_ORGANIZATION_ID,
      position: 1,
    },
  ],
} satisfies RepositoryFolderState;

const FIXTURE_REPOSITORY_FOLDER_PROPS = {
  ...FIXTURE_FOLDER_CALLBACKS,
  folderState: VISUAL_FOLDER_STATE,
  onCreateRepositoryFolder: async () => {},
  onSetRepositoryOrganizationCollapsed: async () => {},
  organizationTreeSettings: [],
};

const VISUAL_ORGANIZATIONS = [
  {
    canCreateRepository: true,
    githubOwnerId: "github-owner-empty",
    githubOwnerLogin: "empty-owner",
    githubOwnerType: "organization",
    organizationId: VISUAL_EMPTY_ORGANIZATION_ID,
    role: "owner",
  },
  {
    canCreateRepository: true,
    githubOwnerId: "github-owner-noter",
    githubOwnerLogin: "noter",
    githubOwnerType: "user",
    organizationId: VISUAL_NOTER_ORGANIZATION_ID,
    role: "owner",
  },
  {
    canCreateRepository: true,
    githubOwnerId: "github-owner-samebase",
    githubOwnerLogin: "samebase",
    githubOwnerType: "organization",
    organizationId: VISUAL_ORGANIZATION_ID,
    role: "owner",
  },
] satisfies RepositoryOrganization[];

const FIXTURE_NO_CHECKS = {
  state: "none",
  totalCount: 0,
  successCount: 0,
  failureCount: 0,
  runningCount: 0,
  neutralCount: 0,
  unknownCount: 0,
} as const;

type FixturePullRequest = RepositoryPullRequest;

const FIXTURE_SUCCESSFUL_STATUS_CHECK_ROLLUP = {
  complete: true,
  checks: [
    {
      kind: "check_run",
      name: "supply-chain",
      status: "COMPLETED",
      conclusion: "SUCCESS",
      detailsUrl: "https://github.com/samebase/samebase/actions/runs/1/job/1",
      title: null,
    },
    {
      kind: "check_run",
      name: "checks (24.x)",
      status: "COMPLETED",
      conclusion: "SUCCESS",
      detailsUrl: "https://github.com/samebase/samebase/actions/runs/1/job/2",
      title: null,
    },
    {
      kind: "check_run",
      name: "Workers Builds: samebase",
      status: "COMPLETED",
      conclusion: "SUCCESS",
      detailsUrl:
        "https://dash.cloudflare.com/account-1/workers/services/view/samebase/production/builds/build-1",
      title: "Workers Builds: samebase",
    },
    {
      kind: "status_context",
      context: "Cloudflare Workers",
      state: "SUCCESS",
      targetUrl: "https://dash.cloudflare.com/builds/legacy-1",
      description: "Deployment completed",
    },
  ],
} satisfies NonNullable<FixturePullRequest["statusCheckRollup"]>;

const FIXTURE_DEFAULT_BRANCH_CHECKS = {
  headCommitOid: "81145b7d2a32186823452c7515b2d5ba2d79b350",
  headCommitTitle: "Keep repository provider observations explicit",
  headCommitCommittedAt: "2026-07-21T09:30:00Z",
  headCommitUrl:
    "https://github.com/samebase/samebase/commit/81145b7d2a32186823452c7515b2d5ba2d79b350",
  statusCheckRollup: FIXTURE_SUCCESSFUL_STATUS_CHECK_ROLLUP,
  checks: {
    ...FIXTURE_NO_CHECKS,
    state: "success",
    totalCount: 4,
    successCount: 4,
  },
} satisfies RepositoryDefaultBranchObservation;

const FIXTURE_SIDEBAR_SUMMARIES = {
  state: "loaded",
  summaries: SIDEBAR_LIST_REPOSITORIES.map((repository) => ({
    repositoryId: repository.repositoryId,
    openPullRequestCount: 3,
    checks: FIXTURE_DEFAULT_BRANCH_CHECKS.checks,
  })),
} satisfies RepositorySidebarSummariesState;

const FIXTURE_ROOT_SIDEBAR_SUMMARIES = {
  state: "loaded",
  summaries: SIDEBAR_LIST_REPOSITORIES.map((repository) => ({
    repositoryId: repository.repositoryId,
    openPullRequestCount: repository.githubRepositoryFullName === "noter/guestbook" ? 0 : 3,
    checks: FIXTURE_DEFAULT_BRANCH_CHECKS.checks,
  })),
} satisfies RepositorySidebarSummariesState;

function fixturePullRequest({
  index,
  labels = [],
  checks = FIXTURE_NO_CHECKS,
  statusCheckRollup = null,
  isDraft = false,
}: {
  index: number;
  labels?: FixturePullRequest["labels"];
  checks?: FixturePullRequest["checks"];
  statusCheckRollup?: FixturePullRequest["statusCheckRollup"];
  isDraft?: boolean;
}): FixturePullRequest {
  const number = 1_260 - index;
  const id = `pull-request:${number}`;
  const branchName = `codex/live-provider-truth-${String(index + 1).padStart(2, "0")}`;
  const headRefOid = (index + 1).toString(16).padStart(40, "0");

  return {
    id,
    number,
    title:
      index === 0
        ? "Show the exact preview for each pull request"
        : `Live provider update ${number}`,
    url: `https://github.com/samebase/samebase/pull/${number}`,
    isDraft,
    isCrossRepository: false,
    additions: 40 + index,
    deletions: 10 + index,
    changedFiles: 3 + index,
    updatedAt: new Date(FIXTURE_NOW - index * 60_000).toISOString(),
    baseRefName: "main",
    headRefName: branchName,
    headRefOid,
    headRepository: {
      id: "repository:samebase/samebase",
      nameWithOwner: "samebase/samebase",
      owner: { login: "samebase" },
    },
    labels,
    statusCheckRollup,
    checks,
  };
}

const LIST_SPACING_PULL_REQUESTS = [
  fixturePullRequest({
    index: 0,
    labels: [
      { name: "needs review", color: "bf8700" },
      { name: "customer", color: "1a7f37" },
    ],
    checks: {
      ...FIXTURE_NO_CHECKS,
      state: "success",
      totalCount: 4,
      successCount: 4,
    },
    statusCheckRollup: FIXTURE_SUCCESSFUL_STATUS_CHECK_ROLLUP,
  }),
  fixturePullRequest({
    index: 1,
    labels: [{ name: "research", color: "0969da" }],
    checks: {
      ...FIXTURE_NO_CHECKS,
      state: "running",
      totalCount: 3,
      successCount: 1,
      runningCount: 2,
    },
  }),
  fixturePullRequest({ index: 2, isDraft: true }),
];

type RepositoryOverviewProvisioningVisualMode = Extract<
  RepositoryOverviewVisualMode,
  | "repository-overview-v2-provisioning-source"
  | "repository-overview-v2-provisioning-github"
  | "repository-overview-v2-provisioning-early-empty"
  | "repository-overview-v2-provisioning-complete-empty"
  | "repository-overview-v2-provisioning-stale-empty"
  | "repository-overview-v2-provisioning-commit"
  | "repository-overview-v2-provisioning-ready"
>;

// Captured from a real Samebase-managed repository. The first five states occurred
// during provisioning. Reloading the stuck empty state exposed the commit, then the stack.
const PROVISIONING_RUN_ID = fakeRepositoryProvisioningRunId("repository-provisioning-run-fixture");
const PROVISIONING_ORGANIZATION = {
  canCreateRepository: true,
  githubOwnerId: "github-owner-nicu-chiciuc",
  githubOwnerLogin: "nicu-chiciuc",
  githubOwnerType: "user",
  organizationId: VISUAL_ORGANIZATION_ID,
  role: "owner",
} satisfies RepositoryOrganization;
const PROVISIONING_REPOSITORY = {
  ...LIST_SPACING_REPOSITORY,
  cloudflareAccountId: "fixture-cloudflare-account",
  convexTeamId: "38516",
  githubOwnerLogin: "nicu-chiciuc",
  githubRepositoryName: "tmp-f149-repository-loading-states",
  githubRepositoryFullName: "nicu-chiciuc/tmp-f149-repository-loading-states",
  providerPlan: {
    provisioning: "repository_actions",
    convexConfigPath: "convex.json",
    ciSecrets: { state: "written", writtenAt: FIXTURE_NOW, credentialRevision: 1 },
  },
} satisfies UserRepositoryResult;

/** The stack of the repository after its first deployment. */
const PROVISIONING_STACK_STORE = ((): RepositoryAlchemyState => {
  const stage = FIXTURE_STACKS.stacks[0].stages[1];
  return loadedStore({
    store: "found",
    liveDeployments: [],
    stacks: [
      {
        name: PROVISIONING_REPOSITORY.githubRepositoryFullName,
        store: "convex",
        stages: [
          {
            ...stage,
            resources: stage.resources
              .filter((resource) => resource.fqn === "Site")
              .map((resource) => ({
                ...resource,
                value: resource.value.replaceAll("clear-butterfly-858", "dazzling-pheasant-894"),
              })),
          },
        ],
      },
    ],
  });
})();

const PROVISIONING_DEFAULT_BRANCH = {
  headCommitOid: "e027945fddf37a983c3b44e88dcdb7d55ebe2109",
  headCommitTitle: "Initialize Samebase app",
  headCommitCommittedAt: "2026-07-25T15:40:42Z",
  headCommitUrl:
    "https://github.com/nicu-chiciuc/tmp-f149-repository-loading-states/commit/e027945fddf37a983c3b44e88dcdb7d55ebe2109",
  statusCheckRollup: null,
  checks: FIXTURE_NO_CHECKS,
} satisfies RepositoryDefaultBranchObservation;

function fixturePullRequests(
  pullRequests: readonly FixturePullRequest[],
  defaultBranch: RepositoryDefaultBranchObservation | null,
  alchemyState: RepositoryAlchemyState = NO_STACK_STORE,
): Extract<RepositoryPullRequestsState, { state: "current" | "stale" }> {
  return {
    state: "current",
    defaultBranch,
    openPullRequestCount: pullRequests.length,
    refreshing: false,
    allPullRequests: [...pullRequests],
    resourcesByPullRequestId: new Map(
      pullRequests.map((pullRequest) => [
        pullRequest.id,
        alchemyState.state === "loaded"
          ? {
              state: "loaded",
              stackCards:
                alchemyState.observation.store === "found"
                  ? buildAlchemyStackCards({
                      stacks: alchemyState.observation,
                      stage: {
                        name: `pr-${pullRequest.number}`,
                        headCommit: pullRequest.headRefOid,
                      },
                    })
                  : [],
            }
          : { state: alchemyState.state },
      ]),
    ),
    loadMore: { state: "exhausted" },
  };
}

/** The overview of a fixture without stack cards shows no view toggle. */
const DIAGRAM_STACK_VIEW: RepositoryStackViewControl = { view: "diagram", onChange: () => {} };

const AUTO_PAGINATION_PULL_REQUESTS = [
  ...LIST_SPACING_PULL_REQUESTS.slice(0, 2),
  ...Array.from({ length: 6 }, (_, index) => fixturePullRequest({ index: index + 3 })),
];

function buildFixtureWorkspace({
  alchemyState,
  githubRepositoryUrl,
  pullRequests,
  repository,
}: {
  alchemyState: RepositoryAlchemyState;
  githubRepositoryUrl: string;
  pullRequests: RepositoryPullRequestsState;
  repository: UserRepositoryResult;
}) {
  const workspace = {
    alchemyState,
    access: { state: "ready", accessKeys: ROLE_ACCESS_GRANTS.role_member },
    githubRepositoryUrl,
    productionCards:
      repository.defaultBranch &&
      alchemyState.state === "loaded" &&
      alchemyState.observation.store === "found"
        ? buildAlchemyStackCards({
            stacks: alchemyState.observation,
            stage: {
              name: "prod",
              headCommit:
                pullRequests.state === "current" || pullRequests.state === "stale"
                  ? (pullRequests.defaultBranch?.headCommitOid ?? null)
                  : null,
              branch: repository.defaultBranch,
              owner: repository.githubOwnerLogin,
              repoName: repository.githubRepositoryName,
              schemaGraphEnabled: ROLE_ACCESS_GRANTS.role_member.includes("access_schema_graph"),
              repository,
            },
          })
        : [],
    pullRequests,
    repository,
  } satisfies RepositoryWorkspaceSelected;

  return workspace;
}

function RepositoryOverviewProvisioningFixture({
  mode,
}: {
  mode: RepositoryOverviewProvisioningVisualMode;
}) {
  let repository: UserRepositoryResult;
  let pullRequests: RepositoryPullRequestsState;
  let alchemyState: RepositoryAlchemyState = NO_STACK_STORE;

  switch (mode) {
    case "repository-overview-v2-provisioning-source":
      repository = {
        ...PROVISIONING_REPOSITORY,
        defaultBranch: undefined,
        hasConnectedGitHubRepository: false,
        sourceSetup: {
          status: "running",
          runId: PROVISIONING_RUN_ID,
          step: "create_github_repository",
          updatedAt: FIXTURE_NOW,
        },
        providerSetup: { status: "not_applicable" },
      };
      pullRequests = { state: "not_requested" };
      alchemyState = { state: "loading" };
      break;
    case "repository-overview-v2-provisioning-github":
      repository = {
        ...PROVISIONING_REPOSITORY,
        sourceSetup: {
          status: "running",
          runId: PROVISIONING_RUN_ID,
          step: "sync_tree",
          updatedAt: FIXTURE_NOW,
        },
        providerSetup: { status: "not_applicable" },
      };
      pullRequests = { state: "loading" };
      alchemyState = { state: "loading" };
      break;
    case "repository-overview-v2-provisioning-early-empty":
      repository = {
        ...PROVISIONING_REPOSITORY,
        sourceSetup: { status: "ready" },
        providerSetup: {
          status: "running",
          provider: "cloudflare",
          runId: PROVISIONING_RUN_ID,
          step: "attach_worker",
          updatedAt: FIXTURE_NOW,
        },
      };
      pullRequests = fixturePullRequests([], null);
      break;
    case "repository-overview-v2-provisioning-complete-empty":
      repository = PROVISIONING_REPOSITORY;
      pullRequests = fixturePullRequests([], null);
      break;
    case "repository-overview-v2-provisioning-stale-empty":
      repository = PROVISIONING_REPOSITORY;
      pullRequests = {
        ...fixturePullRequests([], null),
        state: "stale",
      };
      break;
    case "repository-overview-v2-provisioning-commit":
      repository = PROVISIONING_REPOSITORY;
      pullRequests = fixturePullRequests([], PROVISIONING_DEFAULT_BRANCH);
      alchemyState = { state: "loading" };
      break;
    case "repository-overview-v2-provisioning-ready":
      repository = PROVISIONING_REPOSITORY;
      pullRequests = fixturePullRequests([], PROVISIONING_DEFAULT_BRANCH);
      alchemyState = PROVISIONING_STACK_STORE;
      break;
  }

  const queryClient = useMemo(() => {
    const client = new QueryClient();
    client.setQueryData(
      [...repositoryExternalDataQueryKey(repository.repositoryId), "setup-stack"],
      readAlchemySetupStatus(
        alchemyState.state === "loaded" && alchemyState.observation.store === "found"
          ? alchemyState.observation.stacks
          : [],
      ),
    );
    return client;
  }, [alchemyState, repository]);
  const workspace = buildFixtureWorkspace({
    alchemyState,
    githubRepositoryUrl: `https://github.com/${repository.githubRepositoryFullName}`,
    pullRequests,
    repository,
  });
  const sidebarSummaries = {
    state: "loaded",
    summaries: [
      {
        repositoryId: repository.repositoryId,
        openPullRequestCount: 0,
        checks: PROVISIONING_DEFAULT_BRANCH.checks,
      },
    ],
  } satisfies RepositorySidebarSummariesState;
  return (
    <TestRouterProvider initialEntries={[`/repo/${repository.githubRepositoryFullName}`]}>
      <SidebarLayoutFixtureFrame
        left={{
          header: <RepositoryOverviewListHeader />,
          content: (
            <RepositoryOverviewOrganizationSidebar
              {...FIXTURE_REPOSITORY_FOLDER_PROPS}
              organizations={[
                {
                  ...PROVISIONING_ORGANIZATION,
                  githubOwnerId: `github-owner-${repository.githubOwnerLogin}`,
                  githubOwnerLogin: repository.githubOwnerLogin,
                },
              ]}
              organizationsCollapsible
              selectedRepositoryId={repository.repositoryId}
              sidebarSummaries={sidebarSummaries}
              repositories={[repository]}
              workspace={workspace}
            />
          ),
        }}
        main={{
          content: (
            <QueryClientProvider client={queryClient}>
              <RepositoryOverviewPage
                developerToolsVisible={false}
                isRetryingRepositoryAction={false}
                workspace={workspace}
                onOpenDeleteDialog={() => {}}
                onRetryInfrastructureProvisioning={() => {}}
                onRetryRepositoryDeletion={() => {}}
                stackView={DIAGRAM_STACK_VIEW}
              />
            </QueryClientProvider>
          ),
        }}
        shortcutPaneSide="left"
      />
    </TestRouterProvider>
  );
}

function RepositoryOverviewDisconnectBlockedFixture() {
  const repository: UserRepositoryResult = {
    ...PROVISIONING_REPOSITORY,
    providerPlan: null,
    providerSetup: {
      status: "running",
      provider: "cloudflare",
      runId: PROVISIONING_RUN_ID,
      step: "attach_worker",
      updatedAt: FIXTURE_NOW,
    },
    providerWrite: {
      status: "active",
      owner: { kind: "managed_run" },
      lastWriteAt: {},
    },
    deletion: {
      state: "not_deleting",
      deleteAction: {
        state: "disabled",
        reason: "Repository setup is still running.",
      },
    },
  };
  const workspace = buildFixtureWorkspace({
    alchemyState: NO_STACK_STORE,
    githubRepositoryUrl: "https://github.com/nicu-chiciuc/tmp-f149-repository-loading-states",
    pullRequests: fixturePullRequests([], PROVISIONING_DEFAULT_BRANCH),
    repository,
  });

  return (
    <TestRouterProvider initialEntries={["/repo/nicu-chiciuc/tmp-f149-repository-loading-states"]}>
      <SidebarLayoutFixtureFrame
        left={{
          header: <RepositoryOverviewListHeader />,
          content: (
            <RepositoryOverviewOrganizationSidebar
              {...FIXTURE_REPOSITORY_FOLDER_PROPS}
              organizations={[PROVISIONING_ORGANIZATION]}
              organizationsCollapsible
              selectedRepositoryId={repository.repositoryId}
              sidebarSummaries={{
                state: "loaded",
                summaries: [
                  {
                    repositoryId: repository.repositoryId,
                    openPullRequestCount: 0,
                    checks: PROVISIONING_DEFAULT_BRANCH.checks,
                  },
                ],
              }}
              repositories={[repository]}
              workspace={workspace}
            />
          ),
        }}
        main={{
          content: (
            <RepositoryOverviewPage
              developerToolsVisible={false}
              isRetryingRepositoryAction={false}
              workspace={workspace}
              onOpenDeleteDialog={() => {}}
              onRetryInfrastructureProvisioning={() => {}}
              onRetryRepositoryDeletion={() => {}}
              stackView={DIAGRAM_STACK_VIEW}
            />
          ),
        }}
        shortcutPaneSide="left"
      />
    </TestRouterProvider>
  );
}

export function RepositoryOverviewVisualFixture({ mode }: { mode: RepositoryOverviewVisualMode }) {
  const [nextPullRequestPageLoaded, setNextPullRequestPageLoaded] = useState(false);
  const [stackView, setStackView] = useState<RepositoryStackView>("diagram");
  const [organizationTreeSettings, setOrganizationTreeSettings] =
    useState<RepositoryOrganizationTreeSettings>([]);
  switch (mode) {
    case "repository-overview-v2-delete-dialog":
      return <RepositoryOverviewDialogsVisualFixture mode={mode} />;
    case "repository-overview-v2-convex-schema":
      return <RepositoryConvexSchemaGraphVisualFixture mode={mode} />;
    case "repository-overview-v2-provisioning-source":
    case "repository-overview-v2-provisioning-github":
    case "repository-overview-v2-provisioning-early-empty":
    case "repository-overview-v2-provisioning-complete-empty":
    case "repository-overview-v2-provisioning-stale-empty":
    case "repository-overview-v2-provisioning-commit":
    case "repository-overview-v2-provisioning-ready":
      return <RepositoryOverviewProvisioningFixture mode={mode} />;
    case "repository-overview-v2-disconnect-blocked":
      return <RepositoryOverviewDisconnectBlockedFixture />;
  }

  if (mode === "repository-overview-v2-root") {
    return (
      <TestRouterProvider initialEntries={["/repo"]}>
        <SidebarLayoutFixtureFrame
          main={{
            content: (
              <RepositoryOverviewPickerPane
                {...FIXTURE_REPOSITORY_FOLDER_PROPS}
                globalInventory
                organizations={VISUAL_ORGANIZATIONS}
                organizationTreeSettings={organizationTreeSettings}
                onSetRepositoryOrganizationCollapsed={async (setting) => {
                  setOrganizationTreeSettings((currentSettings) =>
                    currentSettings
                      .filter(
                        (currentSetting) =>
                          currentSetting.organizationId !== setting.organizationId,
                      )
                      .concat(setting),
                  );
                }}
                sidebarSummaries={FIXTURE_ROOT_SIDEBAR_SUMMARIES}
                repositories={SIDEBAR_LIST_REPOSITORIES}
              />
            ),
          }}
          shortcutPaneSide="left"
        />
      </TestRouterProvider>
    );
  }

  if (mode === "repository-overview-v2-loading") {
    return (
      <TestRouterProvider initialEntries={["/repo/samebase/samebase"]}>
        <SidebarLayoutFixtureFrame
          left={{
            header: <RepositoryOverviewListHeader />,
            content: <RepositoryOverviewSidebarLoading />,
          }}
          main={{
            content: <RepositoryOverviewLoadingPage owner="samebase" repoName="samebase" />,
          }}
          shortcutPaneSide="left"
        />
      </TestRouterProvider>
    );
  }

  let alchemyState = NO_STACK_STORE;
  switch (mode) {
    case "repository-overview-v2-r2":
      alchemyState = loadedStore(FIXTURE_STACKS);
      break;
    case "repository-overview-v2-partial-loading":
      alchemyState = { state: "loading" };
      break;
    case "repository-overview-v2-store-unreadable":
      alchemyState = {
        state: "failed",
        error: new Error("Alchemy state is temporarily unavailable."),
        reload: () => {},
      };
      break;
  }
  const sourcePullRequests =
    mode === "repository-overview-v2-auto-pagination"
      ? AUTO_PAGINATION_PULL_REQUESTS.slice(0, nextPullRequestPageLoaded ? 8 : 6)
      : LIST_SPACING_PULL_REQUESTS;
  const currentPullRequests = fixturePullRequests(
    sourcePullRequests,
    FIXTURE_DEFAULT_BRANCH_CHECKS,
    alchemyState,
  );
  const pullRequests: RepositoryPullRequestsState =
    mode === "repository-overview-v2-auto-pagination"
      ? {
          ...currentPullRequests,
          openPullRequestCount: AUTO_PAGINATION_PULL_REQUESTS.length,
          loadMore: nextPullRequestPageLoaded
            ? { state: "exhausted" }
            : {
                state: "available",
                load: () => setNextPullRequestPageLoaded(true),
              },
        }
      : currentPullRequests;
  const workspace = buildFixtureWorkspace({
    alchemyState,
    githubRepositoryUrl: "https://github.com/samebase/samebase",
    pullRequests,
    repository: LIST_SPACING_REPOSITORY,
  });

  return (
    <SidebarLayoutFixtureFrame
      left={{
        header: <RepositoryOverviewListHeader />,
        content: (
          <RepositoryOverviewOrganizationSidebar
            {...FIXTURE_REPOSITORY_FOLDER_PROPS}
            organizations={VISUAL_ORGANIZATIONS}
            organizationsCollapsible
            selectedRepositoryId={LIST_SPACING_REPOSITORY_ID}
            sidebarSummaries={FIXTURE_SIDEBAR_SUMMARIES}
            repositories={SIDEBAR_LIST_REPOSITORIES}
            workspace={workspace}
          />
        ),
      }}
      main={{
        content: (
          <RepositoryOverviewPage
            developerToolsVisible={mode === "repository-overview-v2-dev"}
            isRetryingRepositoryAction={false}
            workspace={workspace}
            onOpenDeleteDialog={() => {}}
            onRetryInfrastructureProvisioning={() => {}}
            onRetryRepositoryDeletion={() => {}}
            stackView={{ view: stackView, onChange: setStackView }}
          />
        ),
      }}
      shortcutPaneSide="left"
    />
  );
}
