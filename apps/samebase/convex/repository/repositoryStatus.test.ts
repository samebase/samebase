import { describe, expect, it } from "vite-plus/test";

import { deployedHeadCommit, readDeployedStacks } from "../../shared/alchemyState";
import type { AlchemyStack, AlchemyStateObservation } from "../../shared/alchemyStateModel";
import type { Id } from "../_generated/dataModel";
import type { RepositoryStatus } from "./contracts/getRepositoryStatus";
import { observedBaseAlchemyRepositoryReply } from "./fixtures/observedAlchemyState";
import type { RepositoryPullRequest, RepositoryStatusCheckRollup } from "./pullRequestModel";
import {
  buildRepositoryAttention,
  buildRepositorySetupStackStatus,
  buildRepositoryStacksStatus,
  projectRepositoryStatusForMcp,
  type RepositoryObservations,
  type RepositoryStatusRepository,
} from "./repositoryStatus";

const headCommitOid = "3f9c2b7e1a4d8c6f0b5e9a2d7c1f4b8e6a3d9c2f";

const repository: RepositoryStatusRepository = {
  githubRepositoryFullName: "samebase/chess-merge",
  providerSetup: { status: "ready" },
  providerPlan: null,
};

/** The newest run of each check, as the GitHub read returns them. */
function checkRollup(
  checks: Array<{ name: string; conclusion: "SUCCESS" | "FAILURE" | "UNKNOWN" | null }>,
  complete = true,
): RepositoryStatusCheckRollup {
  return {
    complete,
    checks: checks.map((check) => ({
      kind: "check_run" as const,
      name: check.name,
      status: check.conclusion === null ? ("IN_PROGRESS" as const) : ("COMPLETED" as const),
      conclusion: check.conclusion,
      detailsUrl: `https://github.com/samebase/chess-merge/actions/runs/18234567890/job/51928374650`,
      title: null,
    })),
  };
}

function pullRequest(args: {
  number: number;
  title: string;
  headRefName: string;
  checks: RepositoryStatusCheckRollup;
}): RepositoryPullRequest {
  return {
    id: `PR_kwDOOx7Rc86hY2${args.number}`,
    number: args.number,
    title: args.title,
    url: `https://github.com/samebase/chess-merge/pull/${args.number}`,
    isDraft: false,
    isCrossRepository: false,
    additions: 184,
    deletions: 37,
    changedFiles: 9,
    updatedAt: "2026-10-03T08:41:12Z",
    baseRefName: "main",
    headRefName: args.headRefName,
    headRefOid: headCommitOid,
    headRepository: {
      id: "R_kgDOOx7Rcw",
      nameWithOwner: "samebase/chess-merge",
      owner: { login: "samebase" },
    },
    labels: { nodes: [{ name: "enhancement", color: "a2eeef" }] },
    statusCheckRollup: args.checks,
  };
}

const pullRequests = [
  pullRequest({
    number: 42,
    title: "Add an undo button to the move history",
    headRefName: "undo-move-history",
    checks: checkRollup([
      { name: "lint", conclusion: "SUCCESS" },
      { name: "test", conclusion: "FAILURE" },
      { name: "Workers Builds: chess-merge", conclusion: "SUCCESS" },
    ]),
  }),
  pullRequest({
    number: 41,
    title: "Animate merged pieces on small screens",
    headRefName: "merge-animation-mobile",
    checks: checkRollup([
      { name: "lint", conclusion: "SUCCESS" },
      { name: "test", conclusion: "SUCCESS" },
      { name: "Workers Builds: chess-merge", conclusion: null },
    ]),
  }),
];

const defaultBranch = {
  name: "main",
  headCommitOid,
  headCommitTitle: "Fix the merge animation on small screens",
  headCommitCommittedAt: "2026-10-02T17:20:44Z",
  headCommitUrl: `https://github.com/samebase/chess-merge/commit/${headCommitOid}`,
  statusCheckRollup: checkRollup([
    { name: "lint", conclusion: "SUCCESS" },
    { name: "test", conclusion: "SUCCESS" },
    { name: "Workers Builds: chess-merge", conclusion: "SUCCESS" },
  ]),
};
const githubRepository = {
  id: "R_kgDOOx7Rcw",
  databaseId: 1029384756,
  nameWithOwner: "samebase/chess-merge",
  defaultBranch,
  pullRequests: {
    totalCount: 2,
    pageInfo: {
      hasNextPage: false,
      endCursor: "Y3Vyc29yOnYyOpK5MjAyNi0xMC0wM1QwODo0MToxMiswMzowMM6hY2Mq",
    },
    nodes: pullRequests,
  },
};

/** The captured stack of samebase/base-alchemy as a store read gives it: only `prod` has a run. */
const [capturedStack] = readDeployedStacks(
  observedBaseAlchemyRepositoryReply.stacks,
  { githubRepositoryDatabaseId: undefined, githubRepositoryFullName: "samebase/base-alchemy" },
  "convex",
);
const [capturedStage] = capturedStack.stages;
/** The captured Deployment row with `rootDir`, which the row of a store from 0.7.0 lacks. */
const capturedResources = capturedStage.resources.map((resource) => ({
  ...resource,
  value: resource.value.replace('"type":"prod"', '"type":"prod","rootDir":"."'),
}));
const stack: AlchemyStack = {
  name: capturedStack.name,
  store: "convex",
  stages: [{ ...capturedStage, resources: capturedResources }],
};
const deployedCommit = deployedHeadCommit(capturedStage.run);
if (deployedCommit === null) {
  throw new Error("Expected the captured commit.");
}
const productionUrl = "https://ideal-dolphin-15.convex.site";
const availableStack = {
  name: "samebase/base-alchemy",
  productionUrl,
  deployedCommit,
  deployedCommitState: "matches_head" as const,
  previews: [],
};

function foundStore(
  stacks: AlchemyStack[],
  liveDeployments: Extract<AlchemyStateObservation, { store: "found" }>["liveDeployments"] = [],
): AlchemyStateObservation {
  return { store: "found", stacks, liveDeployments };
}

const healthyObservations: RepositoryObservations = {
  pullRequests: { state: "available", page: { repository: githubRepository } },
  stacks: { state: "available", stacks: [availableStack] },
  setupStack: null,
};

describe("buildRepositoryStacksStatus", () => {
  it("gives each stack its production URL, deployed commit, and preview URLs", () => {
    const preview = {
      ...stack.stages[0],
      name: "pr-42",
      run: {
        ...capturedStage.run,
        ref: "refs/heads/undo",
        change: { id: "42", headCommit: headCommitOid },
      },
    };
    const earlierPreview = {
      ...preview,
      name: "pr-7",
      run: {
        ...preview.run,
        ref: "refs/heads/redo",
        change: { id: "7", headCommit: deployedCommit },
      },
    };
    expect(
      buildRepositoryStacksStatus({
        read: foundStore([{ ...stack, stages: [preview, stack.stages[0], earlierPreview] }]),
        headCommit: deployedCommit,
      }),
    ).toEqual({
      state: "available",
      stacks: [
        {
          ...availableStack,
          previews: [
            { pullRequestNumber: 7, url: productionUrl, deployedCommit },
            { pullRequestNumber: 42, url: productionUrl, deployedCommit: headCommitOid },
          ],
        },
      ],
    });
  });

  it("selects production and preview runs independently of store order", () => {
    const prod = stack.stages[0];
    const preview = { ...prod, name: "pr-12" };
    const newer = { ...prod.run, recordedAt: "2026-12-31T12:00:00.000Z", commit: headCommitOid };
    const convex: AlchemyStack = { ...stack, stages: [{ ...prod, run: newer }, preview] };
    const github: AlchemyStack = {
      ...stack,
      store: "github",
      stages: [prod, { ...preview, run: newer, resources: [] }],
    };
    for (const stacks of [
      [convex, github],
      [github, convex],
    ]) {
      expect(
        buildRepositoryStacksStatus({ read: foundStore(stacks), headCommit: headCommitOid }),
      ).toEqual({
        state: "available",
        stacks: [
          {
            name: stack.name,
            productionUrl,
            deployedCommit: headCommitOid,
            deployedCommitState: "matches_head",
            previews: [{ pullRequestNumber: 12, url: null, deployedCommit: headCommitOid }],
          },
        ],
      });
    }
  });

  it("gives the address that the overview shows, such as a custom domain", () => {
    expect(
      buildRepositoryStacksStatus({
        read: foundStore(
          [stack],
          [
            {
              deploymentName: "ideal-dolphin-15",
              dashboardUrl: null,
              region: null,
              customDomains: [{ domain: "chessmerge.com", requestDestination: "convexSite" }],
            },
          ],
        ),
        headCommit: null,
      }),
    ).toMatchObject({
      state: "available",
      stacks: [{ productionUrl: "https://chessmerge.com", deployedCommitState: "unknown" }],
    });
  });

  it("compares the deployed commit with the default branch head", () => {
    expect(
      buildRepositoryStacksStatus({ read: foundStore([stack]), headCommit: headCommitOid }),
    ).toMatchObject({ stacks: [{ deployedCommit, deployedCommitState: "behind_head" }] });
  });

  it("reports a stack without a production deploy", () => {
    const previewOnly = { ...stack.stages[0], name: "pr-3" };
    expect(
      buildRepositoryStacksStatus({
        read: foundStore([{ ...stack, stages: [previewOnly] }]),
        headCommit: headCommitOid,
      }),
    ).toMatchObject({
      stacks: [{ productionUrl: null, deployedCommit: null, deployedCommitState: "unknown" }],
    });
  });

  it.each([
    ["the store is unreadable", null, { state: "unreadable" }],
    ["the team has no store", { store: "missing" }, { state: "no_store" }],
    [
      "there is no Convex connection",
      { store: "no_connection" },
      { state: "no_convex_connection" },
    ],
    ["the store holds no stack", foundStore([]), { state: "available", stacks: [] }],
  ] as const)("says so when %s", (_name, read, expected) => {
    expect(buildRepositoryStacksStatus({ read, headCommit: headCommitOid })).toEqual(expected);
  });

  it("returns no resource row, output, or secret of the stage", () => {
    const secret = "convex-deploy-key-value";
    const withSecret: AlchemyStack = {
      ...stack,
      stages: [
        {
          ...stack.stages[0],
          output: JSON.stringify({ url: productionUrl, secret }),
          resources: [
            ...stack.stages[0].resources,
            { fqn: "Key", value: JSON.stringify({ attr: { deployKey: secret } }) },
          ],
        },
      ],
    };
    const serialized = JSON.stringify(
      buildRepositoryStacksStatus({ read: foundStore([withSecret]), headCommit: null }),
    );

    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain("resourceType");
  });
});

describe("buildRepositorySetupStackStatus", () => {
  it("reports the first deployment from the same read", () => {
    expect(buildRepositorySetupStackStatus({ read: foundStore([stack]) })).toEqual({
      state: "done",
    });
    expect(buildRepositorySetupStackStatus({ read: foundStore([]) })).toEqual({
      state: "no_successful_deployment",
    });
    // A team's first run creates the store.
    expect(buildRepositorySetupStackStatus({ read: { store: "missing" } })).toEqual({
      state: "no_successful_deployment",
    });
  });

  it("is unavailable when the store cannot be read", () => {
    expect(buildRepositorySetupStackStatus({ read: null })).toEqual({ state: "unavailable" });
    expect(buildRepositorySetupStackStatus({ read: { store: "no_connection" } })).toEqual({
      state: "unavailable",
    });
  });
});

describe("buildRepositoryAttention", () => {
  it("reports nothing for a repository with a stack", () => {
    expect(buildRepositoryAttention({ repository, observations: healthyObservations })).toEqual([]);
  });

  describe("what the store leaves open", () => {
    const attention = (stacks: RepositoryObservations["stacks"]) =>
      buildRepositoryAttention({
        repository,
        observations: { ...healthyObservations, stacks },
      });

    it("says that an empty store is no sign of a deleted app", () => {
      expect(attention({ state: "available", stacks: [] })).toEqual([
        {
          tool: null,
          problem:
            "The team's Alchemy state store holds no stack for samebase/chess-merge, so Samebase cannot see what is deployed. An app deployed another way keeps running. Move it to Alchemy to see it here: https://samebase.com/docs/the-big-migration",
        },
      ]);
    });

    it("says that the team has no store yet", () => {
      expect(attention({ state: "no_store" })).toEqual([
        {
          tool: null,
          problem:
            "The Convex team of samebase/chess-merge has no Alchemy state store yet, so Samebase cannot see what is deployed. The first Alchemy deploy creates it: https://samebase.com/docs/the-big-migration",
        },
      ]);
    });

    it("says that there is no Convex connection", () => {
      expect(attention({ state: "no_convex_connection" })).toEqual([
        {
          tool: null,
          problem:
            "Samebase has no Convex connection for samebase/chess-merge, so it cannot read the team's Alchemy state store. Connect Convex in the organization's providers page in the dashboard.",
        },
      ]);
    });

    it("never reads an unreadable store as nothing deployed", () => {
      expect(attention({ state: "unreadable" })).toEqual([
        {
          tool: null,
          problem:
            "The team's Alchemy state store could not be read, so this status does not say what samebase/chess-merge has deployed. Call repository_getStatus again.",
        },
      ]);
    });
  });

  describe("reads the provider setup state before anything else", () => {
    // @ts-expect-error Run IDs are strings at runtime; the rules ignore them.
    const runId: Id<"workflow_repositoryProvisioning_runs"> = "run-1";
    const providerSetups: Record<
      RepositoryStatusRepository["providerSetup"]["status"],
      RepositoryStatusRepository["providerSetup"]
    > = {
      not_applicable: { status: "not_applicable" },
      running: {
        status: "running",
        provider: "github",
        runId,
        step: "write_actions_secrets",
        updatedAt: 1,
      },
      failed: {
        status: "failed",
        provider: "github",
        runId,
        step: "write_actions_secrets",
        message: "private provider diagnostic",
        updatedAt: 1,
      },
      ready: { status: "ready" },
    };
    const noStackObservations: RepositoryObservations = {
      ...healthyObservations,
      stacks: { state: "available", stacks: [] },
    };
    const runningItem = {
      tool: null,
      problem:
        "Repository setup is running. Call repository_getStatus again when repository_list shows repository setup ready or failed.",
    };
    const retryItem = {
      tool: "repository_retryProviderSetup",
      problem: "Repository setup failed.",
    };

    it.each([
      ["running", [runningItem]],
      ["failed", [retryItem]],
    ] as const)("provider setup %s", (status, expected) => {
      expect(
        buildRepositoryAttention({
          repository: {
            ...repository,
            providerSetup: providerSetups[status],
            providerPlan: {
              provisioning: "repository_actions",
              convexConfigPath: "convex.json",
              ciSecrets: { state: "planned" },
            },
          },
          observations: noStackObservations,
        }),
      ).toEqual(expected);
    });

    it.each(["not_applicable", "ready"] as const)("provider setup %s", (status) => {
      expect(
        buildRepositoryAttention({
          repository: { ...repository, providerSetup: providerSetups[status] },
          observations: noStackObservations,
        }),
      ).toHaveLength(1);
    });
  });

  describe("a repository that its GitHub Actions set up", () => {
    const repositoryActionsRepository = (
      ciSecrets: NonNullable<RepositoryStatusRepository["providerPlan"]>["ciSecrets"],
    ): RepositoryStatusRepository => ({
      ...repository,
      providerPlan: {
        provisioning: "repository_actions",
        convexConfigPath: "convex.json",
        ciSecrets,
      },
    });

    const writtenSecrets = { state: "written", writtenAt: 2, credentialRevision: 1 } as const;
    const setupStackAttention = (setupStack: RepositoryObservations["setupStack"]) =>
      buildRepositoryAttention({
        repository: repositoryActionsRepository(writtenSecrets),
        observations: { ...healthyObservations, setupStack },
      });

    it("gives nothing for a done setup status", () => {
      expect(setupStackAttention({ state: "done" })).toEqual([]);
      expect(setupStackAttention(null)).toEqual([]);
    });

    it("gives only the store item for an unreadable setup status", () => {
      expect(
        buildRepositoryAttention({
          repository: repositoryActionsRepository(writtenSecrets),
          observations: {
            ...healthyObservations,
            stacks: { state: "unreadable" },
            setupStack: { state: "unavailable" },
          },
        }),
      ).toEqual([
        {
          tool: null,
          problem:
            "The team's Alchemy state store could not be read, so this status does not say what samebase/chess-merge has deployed. Call repository_getStatus again.",
        },
      ]);
    });

    it("reports no recorded successful deployment with the Actions page", () => {
      const emptyReads: RepositoryObservations["stacks"][] = [
        { state: "no_store" },
        { state: "available", stacks: [] },
      ];
      for (const stacks of emptyReads) {
        expect(
          buildRepositoryAttention({
            repository: repositoryActionsRepository(writtenSecrets),
            observations: {
              ...healthyObservations,
              stacks,
              setupStack: { state: "no_successful_deployment" },
            },
          }),
        ).toEqual([
          {
            tool: null,
            problem:
              "No successful deployment recorded yet. Check GitHub Actions. https://github.com/samebase/chess-merge/actions",
          },
        ]);
      }
    });

    it("says that the Actions secrets are not written yet", () => {
      expect(
        buildRepositoryAttention({
          repository: repositoryActionsRepository({ state: "planned" }),
          observations: {
            ...healthyObservations,
            stacks: { state: "no_store" },
            setupStack: { state: "no_successful_deployment" },
          },
        }),
      ).toEqual([
        {
          tool: null,
          problem:
            "The GitHub Actions secrets of samebase/chess-merge are not written yet, so its deploy workflow cannot run.",
        },
      ]);
    });

    it("names repository setup after it failed", () => {
      // @ts-expect-error Run IDs are strings at runtime; the rules ignore them.
      const runId: Id<"workflow_repositoryProvisioning_runs"> = "run-2";
      expect(
        buildRepositoryAttention({
          repository: {
            ...repositoryActionsRepository({ state: "planned" }),
            providerSetup: {
              status: "failed",
              provider: "github",
              runId,
              step: "write_actions_secrets",
              message: "The Samebase GitHub App is missing the Secrets repository permission.",
              updatedAt: 1,
            },
          },
          observations: healthyObservations,
        }),
      ).toEqual([
        {
          tool: "repository_retryProviderSetup",
          problem: "Repository setup failed.",
        },
      ]);
    });
  });
});

describe("projectRepositoryStatusForMcp", () => {
  const status: RepositoryStatus = { ...healthyObservations, attention: [] };

  it("keeps the typical result (1 stack, 2 open PRs) under 4 KB", () => {
    const mcpResult = projectRepositoryStatusForMcp({ repository, status });
    const mcpBytes = Buffer.byteLength(JSON.stringify(mcpResult));

    expect(mcpBytes).toBeLessThan(4096);
    expect(mcpBytes).toBeLessThanOrEqual(Buffer.byteLength(JSON.stringify(status)));
  });

  it("projects what the overview shows, with failed check names and no internal IDs or SHAs", () => {
    const mcpResult = projectRepositoryStatusForMcp({ repository, status });

    expect(mcpResult).toMatchObject({
      repository: "samebase/chess-merge",
      defaultBranch: {
        name: "main",
        checks: {
          total: 3,
          failed: 0,
          pending: 0,
          unknown: 0,
          failedNames: [],
          failedNamesComplete: true,
        },
      },
      openPullRequestCount: 2,
      stacks: { state: "available", stacks: [availableStack] },
      pullRequests: [
        { number: 42, checks: { total: 3, failed: 1, pending: 0, failedNames: ["test"] } },
        { number: 41, checks: { total: 3, failed: 0, pending: 1, failedNames: [] } },
      ],
      attention: [],
    });
    const serialized = JSON.stringify(mcpResult);
    for (const internalValue of ["PR_kwDOOx7Rc86hY2", "enhancement", "headRefOid"]) {
      expect(serialized).not.toContain(internalValue);
    }
  });

  it("says that failed names can miss a check when GitHub has more than 100 runs", () => {
    const checks = checkRollup(
      [
        { name: "license scan", conclusion: "UNKNOWN" },
        { name: "deploy preview", conclusion: "FAILURE" },
        { name: "e2e", conclusion: null },
      ],
      false,
    );
    const mcpResult = projectRepositoryStatusForMcp({
      repository,
      status: {
        ...status,
        pullRequests: {
          state: "available",
          page: {
            repository: {
              ...githubRepository,
              defaultBranch: { ...defaultBranch, statusCheckRollup: checks },
            },
          },
        },
      },
    });

    expect(mcpResult.defaultBranch?.checks).toEqual({
      total: 3,
      failed: 1,
      pending: 1,
      unknown: 1,
      failedNames: ["deploy preview"],
      failedNamesComplete: false,
    });
  });

  it("reports an unreadable GitHub and an unreadable store as such", () => {
    const mcpResult = projectRepositoryStatusForMcp({
      repository,
      status: {
        ...status,
        pullRequests: { state: "unavailable" },
        stacks: { state: "unreadable" },
      },
    });

    expect(mcpResult).toMatchObject({
      defaultBranch: null,
      openPullRequestCount: null,
      stacks: { state: "unreadable" },
      pullRequests: [],
    });
  });
});
