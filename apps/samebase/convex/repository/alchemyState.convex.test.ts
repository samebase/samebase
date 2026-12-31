import { afterEach, describe, expect, it, vi } from "vite-plus/test";

// The installation token of the repository, without a GitHub App: its requests reach the `fetch`
// stub.
vi.mock("../githubApp", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../githubApp")>();
  const { Octokit } = await import("@octokit/rest");
  return { ...actual, createGitHubRepositoryInstallationOctokit: async () => new Octokit() };
});

import { api, internal } from "../_generated/api";
import { isRecord } from "../jsonUtils";
import {
  insertTestOrganizationBillingAccount,
  makeConvexTest,
  sealTestCredentials,
  testCredential,
} from "../test.setup";
import { readAlchemyStacks } from "./alchemyState";
import {
  answerCloudflareRequest,
  cloudflareAccountId,
  cloudflareApi,
  cloudflareStore,
} from "./fixtures/cloudflareStateStore";
import {
  observedAlchemyStackReply,
  observedBaseAlchemyProductionDeployment,
  observedBaseAlchemyProject,
  observedBaseAlchemyRepositoryReply,
} from "./fixtures/observedAlchemyState";
import { observedCustomDomainsReply } from "./fixtures/observedConvexCustomDomains";
import githubStateRefs from "./fixtures/githubStateStore/matchingRefs.json";
import githubStateTree from "./fixtures/githubStateStore/tree.json";

const storeProject = {
  createTime: 1710000000000,
  id: 3300001,
  name: "alchemy-state-store",
  slug: "alchemy-state-store",
  teamId: 38516,
  teamSlug: "nicu",
  tags: [],
};
const appProject = {
  createTime: 1710000000000,
  id: 3245938,
  name: "base-alchemy",
  slug: "base-alchemy",
  teamId: 38516,
  teamSlug: "nicu",
  tags: [],
};
const [, , prod] = observedAlchemyStackReply.value.stages;
/** The inspection target that `readTarget` gives for the API key of the seeded organization. */
const target = { authMethod: "api_key", teamId: "38516", token: "convex-api-key" } as const;
const baseAlchemy = {
  githubRepositoryDatabaseId: "123",
  githubRepositoryFullName: "samebase/base-alchemy",
};

const apiKeyAuth = {
  method: "api_key" as const,
  credential: testCredential("cloudflare-api-token"),
};
const exampleRun = {
  version: 1,
  repository: "acme/app",
  stackFile: "alchemy.run.ts",
  branch: "main",
  pullRequest: null,
  headCommit: "0123456789abcdef0123456789abcdef01234567",
  runUrl: null,
  source: "checkout",
  recordedAt: "2026-11-12T10:00:00.000Z",
};

type RecordedRequest = {
  authorization: string | null;
  body: unknown;
  url: string;
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

/** The captured reply with the stage `prod` changed by `change`. */
function withProdStage(change: (stage: typeof prod) => void): typeof observedAlchemyStackReply {
  const reply = structuredClone(observedAlchemyStackReply);
  const stage = reply.value.stages.find((candidate) => candidate.name === "prod");
  if (!stage) {
    throw new Error("Expected the captured prod stage.");
  }
  change(stage);
  return reply;
}

/** The captured reply with the run record in the output of `prod` changed by `change`. */
function withProdRun(change: (run: Record<string, unknown>) => void) {
  return withProdStage((stage) => {
    const output: unknown = JSON.parse(stage.output);
    if (!isRecord(output) || !isRecord(output["samebase.run"])) {
      throw new Error("Expected the captured run record.");
    }
    change(output["samebase.run"]);
    stage.output = JSON.stringify(output);
  });
}

/** The captured reply as the stack of samebase/samebase: its prod run record names samebase/samebase. */
const samebaseStackReply = withProdRun((run) => {
  run["repository"] = "samebase/samebase";
});

/**
What Samebase reads from the captured store for samebase/base-alchemy: the outputs of `pr-24` and
`pr-25` have no run record, so only `prod` is a stage of the repository.
*/
const deployedBaseAlchemy = {
  store: "found",
  stacks: [
    {
      name: "samebase/base-alchemy",
      store: "convex",
      stages: [
        {
          name: "prod",
          // The captured version 1 `samebase.run` record, in the new shape.
          run: {
            version: 1,
            recordedAt: "2026-10-21T19:58:06.882Z",
            stackFile: "alchemy.run.ts",
            repository: {
              provider: "github",
              serverUrl: "https://github.com",
              name: "samebase/base-alchemy",
            },
            commit: "a4d98f2ad150dee07e19fa9c348e70240aca1dac",
            ref: "refs/heads/main",
            ci: {
              system: "github-actions",
              url: "https://github.com/samebase/base-alchemy/actions/runs/39666079880/attempts/1",
            },
          },
          resources: prod.resources,
          output: '{"url":"https://ideal-dolphin-15.convex.site"}',
        },
      ],
    },
  ],
};

async function seedAlchemyRepository(t: ReturnType<typeof makeConvexTest>) {
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {
      state: "active",
      name: "Ada",
      email: "nicu@samebase.com",
      isApproved: true,
      termsVersion: "2026-08-12",
      termsAcceptedAt: 1,
    });
    const organizationId = await ctx.db.insert("organizations", {
      githubInstallationId: "alchemy-installation",
      githubOwnerId: "alchemy-owner",
      githubOwnerLogin: "samebase",
      githubOwnerLoginNormalized: "samebase",
      githubOwnerType: "organization",
      convexTeam: { teamId: "38516", teamSlug: "nicu" },
      cloudflareAccount: {
        accountId: "cloudflare-account",
        accountName: "Cloudflare account",
      },
    });
    await insertTestOrganizationBillingAccount(ctx.db, organizationId);
    await ctx.db.insert("organizationMemberships", { organizationId, userId, role: "owner" });
    await ctx.db.insert("organizationProviderCredentials", {
      organizationId,
      convex: {
        connectedByUserId: userId,
        auth: { method: "api_key", credential: testCredential("convex-api-key") },
        updatedAt: 2,
      },
    });
    const repositoryId = await ctx.db.insert("repositories", {
      organizationId,
      convexTeamId: "38516",
      cloudflareAccountId: "cloudflare-account",
      deletion: { state: "not_deleting" },
      createdAt: 1,
      state: "not_connected",
    });
    const runId = await ctx.db.insert("workflow_repositoryProvisioning_runs", {
      organizationId,
      userId,
      repositoryId,
      githubRepositoryFullName: "samebase/base-alchemy",
      trigger: "connect_existing_repository",
      state: "succeeded",
      currentStep: "finish",
      createdAt: 10,
      updatedAt: 20,
      completedAt: 20,
    });
    await ctx.db.replace(repositoryId, {
      organizationId,
      convexTeamId: "38516",
      cloudflareAccountId: "cloudflare-account",
      deletion: { state: "not_deleting" },
      createdAt: 1,
      state: "connected",
      githubMode: "connect_existing_repository",
      runId,
      githubRepositoryDatabaseId: "123",
      githubRepositoryName: "base-alchemy",
      visibility: "private",
      defaultBranch: "main",
      connectedAt: 20,
    });

    return { repositoryId, userId };
  });
  await sealTestCredentials(t);

  return {
    ids,
    user: t.withIdentity({
      subject: ids.userId,
      tokenIdentifier: `test:${ids.userId}`,
    }),
  };
}

/**
Answers the Convex Management API and `POST /api/function` of the store. `state:stacks` answers the
names of `stackReplies`, and `state:readStack` answers the reply of the stack. By default the store
holds `samebase/base-alchemy`, the stack of the repository, with `storeReply`, and the stack of
another repository, `samebase/samebase`. GitHub answers `githubReplies`, else 404: by default the
repository has no branch `alchemy-state-store`.
*/
function installAlchemyStateFetchStub(args: {
  requests: RecordedRequest[];
  storeReply: unknown;
  stackReplies?: Record<string, unknown>;
  githubReplies?: Record<string, () => Response>;
  teamProjects: unknown[];
  authorizationReply?: unknown;
  /** The answer of `POST /api/query` for `reader:repository` with the issued token. */
  repositoryReply?: Response;
  /** The answer of the custom domains of `ideal-dolphin-15`, by default none. */
  customDomainsReply?: Response;
}) {
  const stackReplies = args.stackReplies ?? {
    "samebase/base-alchemy": args.storeReply,
    "samebase/samebase": { status: "success", value: { stages: [] } },
  };
  const repositoryReply =
    args.repositoryReply ??
    jsonResponse({ status: "success", value: observedBaseAlchemyRepositoryReply });
  // The live reads of the production deployment `ideal-dolphin-15` of samebase/base-alchemy.
  const liveReplies = new Map([
    // The API's schema requires `tags` since 2026-12-01. The captured reply is older.
    [
      "https://api.convex.dev/v1/projects/3245938",
      () => jsonResponse({ ...observedBaseAlchemyProject, tags: [] }),
    ],
    [
      "https://api.convex.dev/v1/projects/3245938/deployment?defaultProd=true",
      () => jsonResponse(observedBaseAlchemyProductionDeployment),
    ],
    [
      "https://api.convex.dev/v1/deployments/ideal-dolphin-15/custom_domains",
      () => args.customDomainsReply ?? jsonResponse({ domains: [] }),
    ],
    // By default neither repository of these tests has the branch.
    ...["samebase/base-alchemy", "acme/app"].map(
      (repository) =>
        [
          `https://api.github.com/repos/${repository}/git/matching-refs/heads%2Falchemy-state-store?per_page=100`,
          () => Response.json([]),
        ] as const,
    ),
    ...Object.entries(args.githubReplies ?? {}),
  ]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const body: unknown =
        typeof init?.body === "string"
          ? JSON.parse(init.body)
          : input instanceof Request && input.method !== "GET"
            ? await input.json()
            : undefined;
      args.requests.push({
        url,
        authorization: new Headers(init?.headers).get("Authorization"),
        body,
      });

      if (url === "https://api.convex.dev/v1/teams/38516/projects?limit=100") {
        return jsonResponse({ items: args.teamProjects, pagination: { hasMore: false } });
      }
      if (url.endsWith("/projects/3300001/deployment?defaultProd=true")) {
        return jsonResponse({
          class: "s16",
          createTime: 1710000000000,
          deploymentType: "prod",
          deploymentUrl: "https://brave-heron-201.convex.cloud",
          id: 2001,
          isDefault: true,
          kind: "cloud",
          name: "brave-heron-201",
          projectId: 3300001,
          reference: "production",
          region: "aws-us-east-1",
        });
      }
      const liveReply = liveReplies.get(url);
      if (liveReply) {
        return liveReply();
      }
      if (url.endsWith("/create_deploy_key")) {
        return jsonResponse({ deployKey: "prod:brave-heron-201|alchemy-state-secret" });
      }
      if (url.endsWith("/delete_deploy_key")) {
        return new Response(null, { status: 200 });
      }
      // `reader:repository` is the one query of the store.
      if (url === "https://brave-heron-201.convex.cloud/api/query") {
        return repositoryReply;
      }
      // A read of a stack that the store does not list answers nothing, which fails the read.
      if (url === "https://brave-heron-201.convex.cloud/api/function" && isRecord(body)) {
        if (body["path"] === "reader:authorize") {
          return jsonResponse(
            args.authorizationReply ?? { status: "success", value: { token: "reader-token" } },
          );
        }
        const functionArgs = body["args"];
        if (body["path"] === "state:getOutput" && isRecord(functionArgs)) {
          const reply = stackReplies[String(functionArgs["stack"])];
          const stages =
            isRecord(reply) && isRecord(reply["value"]) && Array.isArray(reply["value"]["stages"])
              ? reply["value"]["stages"]
              : [];
          const stage: unknown = stages.find(
            (candidate) => isRecord(candidate) && candidate["name"] === functionArgs["stage"],
          );
          return jsonResponse({
            status: "success",
            value: isRecord(stage) && typeof stage["output"] === "string" ? stage["output"] : null,
          });
        }
        return jsonResponse(
          body["path"] === "state:stacks"
            ? { status: "success", value: Object.keys(stackReplies).sort() }
            : stackReplies[isRecord(functionArgs) ? String(functionArgs["stack"]) : ""],
        );
      }

      throw new Error(`Unexpected Convex request: ${url}`);
    }),
  );
}

function installCloudflareFetchStub(
  cloudflareStoreReplies: Record<string, unknown>,
  urls: Partial<Record<string, () => Response>> = {},
) {
  // Cloudflare answers first: the Convex stub reads each string body as JSON, and the preview
  // upload sends a multipart body.
  const convexFetch = fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    return (
      urls[url]?.() ??
      answerCloudflareRequest(cloudflareStoreReplies, url, init) ??
      (await convexFetch(input, init))
    );
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("repository Alchemy state", () => {
  it("returns only the repository reader token and revokes the server deploy key", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      teamProjects: [storeProject],
    });

    await expect(
      user.action(api.repository.alchemyState.connect, { repositoryId: ids.repositoryId }),
    ).resolves.toEqual({
      store: "live",
      deploymentUrl: "https://brave-heron-201.convex.cloud",
      token: "reader-token",
    });
    expect(
      requests.find((request) => request.url.endsWith("/create_deploy_key"))?.body,
    ).toMatchObject({
      allowedActions: ["deployment:functions:runInternalMutations"],
    });
    expect(
      requests
        .filter((request) => request.url.endsWith("/api/function"))
        .map((request) => request.body),
    ).toEqual([
      {
        path: "reader:authorize",
        args: {
          repository: "samebase/base-alchemy",
          subject: expect.stringContaining(`:${ids.userId}`),
        },
        format: "json",
      },
    ]);
    expect(requests.at(-1)?.url).toContain("/delete_deploy_key");

    await t.run(async (ctx) => {
      const membership = await ctx.db.query("organizationMemberships").first();
      if (!membership) throw new Error("Expected the seeded membership.");
      await ctx.db.delete(membership._id);
    });
    requests.length = 0;
    await expect(
      user.action(api.repository.alchemyState.connect, { repositoryId: ids.repositoryId }),
    ).rejects.toThrow("Repository not found");
    expect(requests).toEqual([]);
  });

  it("fails on a reader authorization error and still revokes the deploy key", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      teamProjects: [storeProject],
      authorizationReply: { status: "error", errorMessage: "Reader authorization failed" },
    });
    await expect(
      user.action(api.repository.alchemyState.connect, { repositoryId: ids.repositoryId }),
    ).rejects.toThrow("Alchemy state is temporarily unavailable.");
    expect(
      requests.some(
        (request) => isRecord(request.body) && request.body["path"] === "state:readStack",
      ),
    ).toBe(false);
    expect(requests.at(-1)?.url).toContain("/delete_deploy_key");
  });

  it("reads the repository once with the issued token for a first paint", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      teamProjects: [storeProject],
    });

    await expect(
      user.action(api.repository.alchemyState.connectWithSnapshot, {
        repositoryId: ids.repositoryId,
      }),
    ).resolves.toEqual({
      store: "live",
      deploymentUrl: "https://brave-heron-201.convex.cloud",
      token: "reader-token",
      snapshot: deployedBaseAlchemy,
    });
    // The deploy key is revoked before the read, which only the reader token makes.
    expect(requests.slice(-2)).toEqual([
      expect.objectContaining({ url: expect.stringContaining("/delete_deploy_key") }),
      {
        url: "https://brave-heron-201.convex.cloud/api/query",
        authorization: "Bearer reader-token",
        body: { path: "reader:repository", args: {}, format: "json" },
      },
    ]);
  });

  it("fails a first read that the store rejects", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    installAlchemyStateFetchStub({
      requests: [],
      storeReply: observedAlchemyStackReply,
      teamProjects: [storeProject],
      // A function error answers with the error envelope and the status that the HTTP client of
      // convex/browser 1.48.0 names `STATUS_CODE_UDF_FAILED`, 560.
      repositoryReply: new Response(
        JSON.stringify({
          status: "error",
          errorMessage: "Alchemy repository read access is required.",
        }),
        { status: 560 },
      ),
    });

    await expect(
      user.action(api.repository.alchemyState.connectWithSnapshot, {
        repositoryId: ids.repositoryId,
      }),
    ).rejects.toThrow("Alchemy state is temporarily unavailable.");
  });

  it("reads nothing for a first paint when the team has no store", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      teamProjects: [appProject],
    });

    await expect(
      user.action(api.repository.alchemyState.connectWithSnapshot, {
        repositoryId: ids.repositoryId,
      }),
    ).resolves.toEqual({ store: "missing" });
    expect(requests.some((request) => request.url.endsWith("/api/query"))).toBe(false);
  });

  it("reads the verified custom domains of a production deployment, oldest first", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    // The recorded reply of clear-butterfly-858 for ideal-dolphin-15, with a domain that Convex has
    // not verified yet.
    const [siteDomain] = observedCustomDomainsReply.domains;
    installAlchemyStateFetchStub({
      requests: [],
      storeReply: withProdStage((stage) => {
        stage.resources[0].value = stage.resources[0].value.replace(
          '"type":"prod"',
          '"type":"prod","rootDir":"."',
        );
      }),
      teamProjects: [storeProject],
      customDomainsReply: jsonResponse({
        domains: [
          ...observedCustomDomainsReply.domains,
          { ...siteDomain, domain: "www.samebase.com", verificationTime: null },
        ].map((domain) => ({ ...domain, deploymentName: "ideal-dolphin-15" })),
      }),
    });

    await expect(
      user.action(api.repository.alchemyState.readDeploymentMetadata, {
        repositoryId: ids.repositoryId,
      }),
    ).resolves.toEqual([
      {
        deploymentName: "ideal-dolphin-15",
        dashboardUrl: "https://dashboard.convex.dev/t/nicu/base-alchemy/ideal-dolphin-15",
        region: "aws-us-east-1",
        customDomains: [
          { domain: "api.samebase.com", requestDestination: "convexSite" },
          { domain: "cloud.samebase.com", requestDestination: "convexCloud" },
          { domain: "samebase.com", requestDestination: "convexSite" },
        ],
      },
    ]);
  });

  it("reads no custom domains when Convex refuses them to the credential", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    installAlchemyStateFetchStub({
      requests: [],
      storeReply: withProdStage((stage) => {
        stage.resources[0].value = stage.resources[0].value.replace(
          '"type":"prod"',
          '"type":"prod","rootDir":"."',
        );
      }),
      teamProjects: [storeProject],
      customDomainsReply: new Response(null, { status: 403 }),
    });

    await expect(
      user.action(api.repository.alchemyState.readDeploymentMetadata, {
        repositoryId: ids.repositoryId,
      }),
    ).resolves.toEqual([
      {
        deploymentName: "ideal-dolphin-15",
        dashboardUrl: "https://dashboard.convex.dev/t/nicu/base-alchemy/ideal-dolphin-15",
        region: "aws-us-east-1",
        customDomains: [],
      },
    ]);
  });
});

/*
State axes of the setup status of a repository_actions repository: the team store missing or found;
the stack that carries the repository's name absent or present; its `prod` stage absent, deployed
for the first time with no output yet, or with an output that holds its run record; the store read
working or failing.
*/
describe("the stack check before a GitHub repository deletion", () => {
  async function requestDeletion(
    stackReplies: Record<string, unknown>,
    teamProjects: unknown[],
    githubReplies: Record<string, () => Response> = {},
  ) {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      stackReplies,
      githubReplies,
      storeReply: observedAlchemyStackReply,
      teamProjects,
    });
    return await user.action(api.repository.actions.deleteRepository, {
      repositoryId: ids.repositoryId,
      removeGithubRepo: true,
    });
  }

  it.each(["samebase/base-alchemy", "samebase/base-alchemy/apps/web"])(
    "refuses while the store holds %s, without reading its run record",
    async (stack) => {
      await expect(requestDeletion({ [stack]: undefined }, [storeProject])).rejects.toMatchObject({
        data: "Destroy your Alchemy stack first.",
      });
    },
  );

  // The seeded repository is connected, not created in Samebase, so a request that passes the check
  // stops at the rule of the deletion plan.
  const passedTheCheck = "Existing repository removal cannot remove the GitHub repository.";

  it("refuses while the store holds a stack of another name whose prod run record names the repository", async () => {
    await expect(
      requestDeletion({ "samebase/old-name": observedAlchemyStackReply }, [storeProject]),
    ).rejects.toMatchObject({ data: "Destroy your Alchemy stack first." });
  });

  it("refuses while a stack of another name holds only a preview stage whose run record names the repository", async () => {
    const previewOnly = withProdStage((stage) => {
      stage.name = "pr-26";
    });
    await expect(
      requestDeletion({ "samebase/old-name": previewOnly }, [storeProject]),
    ).rejects.toMatchObject({ data: "Destroy your Alchemy stack first." });
  });

  it("passes when the store holds only the stack of another repository", async () => {
    await expect(
      requestDeletion({ "samebase/samebase": { status: "success", value: { stages: [] } } }, [
        storeProject,
      ]),
    ).rejects.toThrow(passedTheCheck);
  });

  it("passes when the team has no store", async () => {
    await expect(requestDeletion({}, [appProject])).rejects.toThrow(passedTheCheck);
  });

  const github = "https://api.github.com/repos/samebase/base-alchemy/git";
  /** The recorded branch `alchemy-state-store`, with `tree` as the reply of its tree. */
  const branch = (tree: () => Response) => ({
    [`${github}/matching-refs/heads%2Falchemy-state-store?per_page=100`]: () =>
      Response.json(githubStateRefs),
    [`${github}/trees/${githubStateRefs[0].object.sha}?recursive=1`]: tree,
  });

  // No run record of the recorded branch names samebase/base-alchemy: the stage `ci` has none.
  it("refuses while the branch alchemy-state-store holds a stage file, whatever its run record", async () => {
    await expect(
      requestDeletion(
        {},
        [appProject],
        branch(() => Response.json(githubStateTree)),
      ),
    ).rejects.toMatchObject({ data: "Destroy your Alchemy stack first." });
  });

  it("passes when the branch alchemy-state-store holds only its README.md", async () => {
    const readmeOnly = { ...githubStateTree, tree: githubStateTree.tree.slice(0, 1) };
    await expect(
      requestDeletion(
        {},
        [appProject],
        branch(() => Response.json(readmeOnly)),
      ),
    ).rejects.toThrow(passedTheCheck);
  });

  it("refuses when the branch alchemy-state-store cannot be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(
      requestDeletion(
        {},
        [appProject],
        branch(() => new Response(null, { status: 500 })),
      ),
    ).rejects.toMatchObject({
      data: "Samebase could not read the Alchemy state branch alchemy-state-store of the repository, so it cannot check for a stack. Try again.",
    });
  });

  /**
  Deletes the repository, renamed acme/app, of an organization that also connected the Cloudflare
  account whose Alchemy state store answers `cloudflareStoreReplies`, `urls` replacing the answer to
  whole URLs. `auth` null leaves Cloudflare unconnected. The team has no store.
  */
  async function requestDeletionWithCloudflare(
    cloudflareStoreReplies: Record<string, unknown>,
    urls: Partial<Record<string, () => Response>> = {},
    auth: typeof apiKeyAuth | null = apiKeyAuth,
  ) {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    await t.run(async (ctx) => {
      const repository = await ctx.db.get(ids.repositoryId);
      const credentials = await ctx.db.query("organizationProviderCredentials").first();
      if (repository?.state !== "connected" || !credentials) {
        throw new Error("Expected the seeded repository and credentials.");
      }
      await ctx.db.patch(repository.organizationId, {
        githubOwnerLogin: "acme",
        githubOwnerLoginNormalized: "acme",
        cloudflareAccount: { accountId: cloudflareAccountId, accountName: "Acme" },
      });
      await ctx.db.patch(ids.repositoryId, { githubRepositoryName: "app" });
      if (auth) {
        await ctx.db.patch(credentials._id, {
          cloudflare: { connectedByUserId: ids.userId, auth, updatedAt: 2 },
        });
      }
    });
    await sealTestCredentials(t);
    installAlchemyStateFetchStub({
      requests: [],
      stackReplies: {},
      storeReply: observedAlchemyStackReply,
      teamProjects: [],
    });
    installCloudflareFetchStub(cloudflareStoreReplies, urls);
    return await user.action(api.repository.actions.deleteRepository, {
      repositoryId: ids.repositoryId,
      removeGithubRepo: true,
    });
  }

  it("refuses while the Cloudflare store holds a stage whose run record names the repository", async () => {
    await expect(
      requestDeletionWithCloudflare({
        "/state/stacks": ["web"],
        "/state/stacks/web/stages": ["prod"],
        "/state/stacks/web/stages/prod/output": { "samebase.run": exampleRun },
        "/state/stacks/web/stages/prod/resources": [],
      }),
    ).rejects.toMatchObject({ data: "Destroy your Alchemy stack first." });
  });

  // A first deploy that failed after it created resources wrote no output, so no run record.
  it.each(["acme/app", "acme/app/apps/web"])(
    "refuses while the Cloudflare store holds %s with resources and no output",
    async (stack) => {
      const stages = `/state/stacks/${encodeURIComponent(stack)}/stages`;
      await expect(
        requestDeletionWithCloudflare({
          "/state/stacks": ["acme/application", stack],
          [stages]: ["prod"],
          [`${stages}/prod/output`]: "",
          [`${stages}/prod/resources`]: ["Worker"],
          [`${stages}/prod/resources/Worker`]: { status: "created", fqn: "Worker" },
        }),
      ).rejects.toMatchObject({ data: "Destroy your Alchemy stack first." });
    },
  );

  it.each([
    {
      outcome: "reconnect",
      urls: {
        [`${cloudflareApi}/secrets_store/stores`]: () => new Response(null, { status: 403 }),
      },
      message:
        "An owner must connect Cloudflare again on Providers and allow Secrets Store Read and Edit, so Samebase can check for an Alchemy stack.",
    },
    {
      outcome: "failed",
      urls: {},
      message:
        "Samebase could not read the Alchemy state store in Cloudflare, so it cannot check for a stack. Try again.",
    },
    {
      outcome: "unsupported_version",
      urls: { [`${cloudflareStore}/version`]: () => Response.json({ version: 10 }) },
      message:
        "Samebase could not read the Alchemy state store in Cloudflare, so it cannot check for a stack. Try again.",
    },
  ])("refuses when the Cloudflare read is $outcome", async ({ urls, message }) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // The store answers 500 to every path, so a read that reaches it fails.
    await expect(requestDeletionWithCloudflare({}, urls)).rejects.toMatchObject({ data: message });
  });

  it.each<{
    outcome: string;
    auth: Parameters<typeof requestDeletionWithCloudflare>[2];
    urls: Record<string, () => Response>;
    store: Record<string, unknown>;
  }>([
    {
      outcome: "found without a stack of the repository",
      auth: apiKeyAuth,
      urls: {},
      store: {
        "/state/stacks": ["acme/application"],
        "/state/stacks/acme%2Fapplication/stages": ["prod"],
        "/state/stacks/acme%2Fapplication/stages/prod/output": {
          "samebase.run": { ...exampleRun, repository: "acme/application" },
        },
      },
    },
    {
      outcome: "no_store",
      auth: apiKeyAuth,
      urls: { [`${cloudflareStore}/version`]: () => new Response(null, { status: 404 }) },
      store: {},
    },
    { outcome: "not_connected", auth: null, urls: {}, store: {} },
  ])("passes when the Cloudflare read is $outcome", async ({ auth, urls, store }) => {
    await expect(requestDeletionWithCloudflare(store, urls, auth)).rejects.toThrow(passedTheCheck);
  });

  it("refuses without a Convex connection", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    // The check of the branch `alchemy-state-store` comes first: GitHub answers that there is none.
    installAlchemyStateFetchStub({
      requests: [],
      storeReply: observedAlchemyStackReply,
      teamProjects: [storeProject],
    });
    await t.run(async (ctx) => {
      const credentials = await ctx.db.query("organizationProviderCredentials").first();
      if (credentials) {
        await ctx.db.delete(credentials._id);
      }
    });

    await expect(
      user.action(api.repository.actions.deleteRepository, {
        repositoryId: ids.repositoryId,
        removeGithubRepo: true,
      }),
    ).rejects.toMatchObject({ data: "Connect Convex so Samebase can check for an Alchemy stack." });
  });
});

describe("the setup status of a repository_actions repository", () => {
  /** A first deploy writes its resources before its output, which holds the run record. */
  const firstDeployRunning = {
    status: "success",
    value: { stages: [{ ...prod, output: null }] },
  };

  it.each([
    {
      name: "the team's first run has not created the store",
      store: { storeReply: observedAlchemyStackReply, teamProjects: [appProject] },
    },
    {
      name: "the store holds no stack of the repository",
      store: {
        storeReply: observedAlchemyStackReply,
        stackReplies: { "samebase/samebase": samebaseStackReply },
        teamProjects: [storeProject],
      },
    },
    {
      name: "the first deploy has written no output yet",
      store: {
        storeReply: firstDeployRunning,
        stackReplies: { "samebase/base-alchemy": firstDeployRunning },
        teamProjects: [storeProject],
      },
    },
    {
      name: "only a preview stage has an output",
      store: {
        storeReply: observedAlchemyStackReply,
        stackReplies: {
          "samebase/base-alchemy": withProdStage((stage) => {
            stage.name = "pr-26";
          }),
        },
        teamProjects: [storeProject],
      },
    },
  ])("has no successful deployment when $name", async ({ store }) => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    installAlchemyStateFetchStub({ requests: [], ...store });

    await expect(
      user.action(api.repository.alchemyState.readSetupStatus, { repositoryId: ids.repositoryId }),
    ).resolves.toEqual({ state: "no_successful_deployment" });
  });

  it("is done when the prod output of the repository's stack has its run record", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    installAlchemyStateFetchStub({
      requests: [],
      storeReply: observedAlchemyStackReply,
      teamProjects: [storeProject],
    });

    await expect(
      user.action(api.repository.alchemyState.readSetupStatus, { repositoryId: ids.repositoryId }),
    ).resolves.toEqual({ state: "done" });
  });

  it("gives repository_getStatus the status, and unavailable when the store cannot be read", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("workflow_repositoryProvisioning_plans", {
        provisioning: "repository_actions",
        repositoryId: ids.repositoryId,
        convexConfigPath: "convex.json",
        ciSecrets: { state: "written", writtenAt: 2, credentialRevision: 2 },
        seed: { state: "seeded", seededAt: 2, manifestVersion: "samebase-base-actions-test" },
        createdAt: 1,
        updatedAt: 2,
      });
    });

    installAlchemyStateFetchStub({
      requests: [],
      storeReply: firstDeployRunning,
      teamProjects: [storeProject],
    });
    await expect(
      user.action(api.repository.getStatus, { repositoryId: ids.repositoryId }),
    ).resolves.toMatchObject({
      setupStack: { state: "no_successful_deployment" },
      attention: [
        {
          tool: null,
          problem: expect.stringContaining("https://github.com/samebase/base-alchemy/actions"),
        },
      ],
    });

    installAlchemyStateFetchStub({
      requests: [],
      storeReply: { status: "error" },
      teamProjects: [storeProject],
    });
    await expect(
      user.action(api.repository.getStatus, { repositoryId: ids.repositoryId }),
    ).resolves.toMatchObject({
      stacks: { state: "unreadable" },
      setupStack: { state: "unavailable" },
      attention: [{ tool: null, problem: expect.stringContaining("could not be read") }],
    });
  });

  it("reports the newer Cloudflare deploy after a move leaves the old Convex stage behind", async () => {
    const t = makeConvexTest();
    const { ids } = await seedAlchemyRepository(t);
    await t.run(async (ctx) => {
      const credentials = await ctx.db.query("organizationProviderCredentials").unique();
      if (!credentials) throw new Error("Expected seeded credentials.");
      await ctx.db.patch(credentials.organizationId, {
        cloudflareAccount: { accountId: cloudflareAccountId, accountName: "Acme" },
      });
      await ctx.db.patch(credentials._id, {
        cloudflare: { connectedByUserId: ids.userId, auth: apiKeyAuth, updatedAt: 2 },
      });
    });
    await sealTestCredentials(t);
    const path = "/state/stacks/samebase%2Fbase-alchemy/stages";
    installAlchemyStateFetchStub({
      requests: [],
      storeReply: observedAlchemyStackReply,
      teamProjects: [storeProject],
    });
    installCloudflareFetchStub(
      {
        "/state/stacks": [baseAlchemy.githubRepositoryFullName],
        [path]: ["prod"],
        [path + "/prod/output"]: {
          "samebase.run": { ...exampleRun, repository: baseAlchemy.githubRepositoryFullName },
          privateOutput: "hidden",
        },
        [path + "/prod/resources"]: [],
      },
      { [`${cloudflareStore}/version`]: () => Response.json({ version: 9 }) },
    );
    const tool = await t.action(internal.toolRuntime.runtime.repositoryGetStatusTool, {
      userId: ids.userId,
      grantedScopes: ["access_dashboard"],
      repository: baseAlchemy.githubRepositoryFullName,
    });
    expect(tool).toMatchObject({
      status: "ok",
      structuredContent: {
        stacks: {
          state: "available",
          stacks: [
            {
              name: baseAlchemy.githubRepositoryFullName,
              deployedCommit: exampleRun.headCommit,
              productionUrl: null,
            },
          ],
        },
        attention: [],
      },
    });
    expect(JSON.stringify(tool)).not.toContain("hidden");

    installCloudflareFetchStub(
      {},
      {
        [`${cloudflareApi}/secrets_store/stores`]: () => new Response(null, { status: 403 }),
      },
    );
    await expect(
      t.action(internal.toolRuntime.runtime.repositoryGetStatusTool, {
        userId: ids.userId,
        grantedScopes: ["access_dashboard"],
        repository: baseAlchemy.githubRepositoryFullName,
      }),
    ).resolves.toMatchObject({
      structuredContent: {
        stacks: { state: "available", stacks: [{ name: baseAlchemy.githubRepositoryFullName }] },
        attention: [{ problem: expect.stringContaining("reconnect Cloudflare") }],
      },
    });
  });

  it("reads a GitHub state branch without a Convex or Cloudflare connection", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    await t.run(async (ctx) => {
      const credentials = await ctx.db.query("organizationProviderCredentials").unique();
      if (credentials) await ctx.db.delete(credentials._id);
    });
    const git = "https://api.github.com/repos/samebase/base-alchemy/git";
    const output = { path: "web/prod/__stack_output__.json", type: "blob", sha: "a".repeat(40) };
    installAlchemyStateFetchStub({
      requests: [],
      storeReply: observedAlchemyStackReply,
      teamProjects: [],
      githubReplies: {
        [git + "/matching-refs/heads%2Falchemy-state-store?per_page=100"]: () =>
          Response.json(githubStateRefs),
        [git + "/trees/" + githubStateRefs[0].object.sha + "?recursive=1"]: () =>
          Response.json({ truncated: false, tree: [output] }),
        [git + "/blobs/" + output.sha]: () =>
          new Response(
            JSON.stringify({
              "samebase.run": { ...exampleRun, repository: baseAlchemy.githubRepositoryFullName },
            }),
          ),
      },
    });
    await expect(
      user.action(api.repository.getStatus, { repositoryId: ids.repositoryId }),
    ).resolves.toMatchObject({
      stacks: {
        state: "available",
        stacks: [{ name: "web", deployedCommit: exampleRun.headCommit }],
      },
      attention: [],
    });
  });

  it("gives repository_getStatus the stacks of a repository with no attachment and no plan", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      // The row of a current store, which a store from 0.7.0 writes without `rootDir`.
      storeReply: withProdStage((stage) => {
        for (const resource of stage.resources) {
          resource.value = resource.value.replace('"type":"prod"', '"type":"prod","rootDir":"."');
        }
      }),
      customDomainsReply: jsonResponse(observedCustomDomainsReply),
      teamProjects: [storeProject],
    });

    const status = await user.action(api.repository.getStatus, { repositoryId: ids.repositoryId });

    expect(status).toEqual({
      pullRequests: { state: "unavailable" },
      stacks: {
        state: "available",
        stacks: [
          {
            name: "samebase/base-alchemy",
            productionUrl: "https://samebase.com",
            deployedCommit: "a4d98f2ad150dee07e19fa9c348e70240aca1dac",
            deployedCommitState: "unknown",
            previews: [],
          },
        ],
      },
      setupStack: null,
      attention: [],
    });
    // One key for the read, revoked after it, and none of it reaches the result.
    expect(requests.filter(({ url }) => url.endsWith("/create_deploy_key"))).toHaveLength(1);
    expect(requests.filter(({ url }) => url.endsWith("/delete_deploy_key"))).toHaveLength(1);
    expect(JSON.stringify(status)).not.toContain("alchemy-state-secret");
    expect(JSON.stringify(status)).not.toContain("convex-api-key");

    const tool = await t.action(internal.toolRuntime.runtime.repositoryGetStatusTool, {
      userId: ids.userId,
      grantedScopes: ["access_dashboard"],
      repository: "samebase/base-alchemy",
    });
    expect(tool).toMatchObject({
      status: "ok",
      text: expect.stringContaining("samebase/base-alchemy: 1 stack, pull requests unavailable."),
      structuredContent: {
        stacks: { state: "available", stacks: [{ name: "samebase/base-alchemy" }] },
        attention: [],
      },
    });
    expect(JSON.stringify(tool)).not.toContain("alchemy-state-secret");
  });

  it("revokes the key of a read that fails", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: { status: "error" },
      teamProjects: [storeProject],
    });

    await expect(
      user.action(api.repository.getStatus, { repositoryId: ids.repositoryId }),
    ).resolves.toMatchObject({ stacks: { state: "unreadable" } });

    expect(requests.at(-1)?.url).toContain("/delete_deploy_key");
  });

  it("reports a store that holds no stack apart from one that cannot be read", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    installAlchemyStateFetchStub({
      requests: [],
      storeReply: observedAlchemyStackReply,
      stackReplies: { "samebase/samebase": samebaseStackReply },
      teamProjects: [storeProject],
    });

    await expect(
      t.action(internal.toolRuntime.runtime.repositoryGetStatusTool, {
        userId: ids.userId,
        grantedScopes: ["access_dashboard"],
        repository: "samebase/base-alchemy",
      }),
    ).resolves.toMatchObject({
      status: "ok",
      text: expect.stringContaining("samebase/base-alchemy: 0 stacks, pull requests unavailable."),
    });

    await expect(
      user.action(api.repository.getStatus, { repositoryId: ids.repositoryId }),
    ).resolves.toEqual({
      pullRequests: { state: "unavailable" },
      stacks: { state: "available", stacks: [] },
      setupStack: null,
      attention: [{ tool: null, problem: expect.stringContaining("samebase/base-alchemy") }],
    });
  });

  it("warns about a failed state branch read without hiding Convex deployments", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    installAlchemyStateFetchStub({
      requests: [],
      storeReply: observedAlchemyStackReply,
      teamProjects: [storeProject],
      githubReplies: {
        "https://api.github.com/repos/samebase/base-alchemy/git/matching-refs/heads%2Falchemy-state-store?per_page=100":
          () => new Response(null, { status: 403 }),
      },
    });
    await expect(
      user.action(api.repository.getStatus, { repositoryId: ids.repositoryId }),
    ).resolves.toMatchObject({
      stacks: { state: "available", stacks: [{ name: baseAlchemy.githubRepositoryFullName }] },
      attention: [{ tool: null, problem: expect.stringContaining("GitHub") }],
    });
  });

  it("reports a team without a store", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      teamProjects: [appProject],
    });

    await expect(
      user.action(api.repository.getStatus, { repositoryId: ids.repositoryId }),
    ).resolves.toMatchObject({ stacks: { state: "no_store" } });
    expect(requests.some(({ url }) => url.endsWith("/create_deploy_key"))).toBe(false);
  });

  it("checks the GitHub branch even without a Convex connection", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    await t.run(async (ctx) => {
      for (const credentials of await ctx.db.query("organizationProviderCredentials").collect()) {
        await ctx.db.delete(credentials._id);
      }
    });
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      teamProjects: [storeProject],
    });

    await expect(
      user.action(api.repository.getStatus, { repositoryId: ids.repositoryId }),
    ).resolves.toMatchObject({ stacks: { state: "no_convex_connection" } });
    await expect(
      user.action(api.repository.alchemyState.connect, { repositoryId: ids.repositoryId }),
    ).resolves.toEqual({ store: "no_connection" });
    await expect(
      user.action(api.repository.alchemyState.connectWithSnapshot, {
        repositoryId: ids.repositoryId,
      }),
    ).resolves.toEqual({ store: "no_connection" });
    expect(requests.map(({ url }) => url).sort()).toEqual([
      "https://api.github.com/repos/samebase/base-alchemy",
      "https://api.github.com/repos/samebase/base-alchemy/git/matching-refs/heads%2Falchemy-state-store?per_page=100",
    ]);
  });
});

describe("readOtherNameStacks", () => {
  it("gives the stack under another name whose prod run record has the repository id, and not the stack under the current name", async () => {
    const t = makeConvexTest();
    const { ids, user } = await seedAlchemyRepository(t);
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      stackReplies: {
        "samebase/base-alchemy": observedAlchemyStackReply,
        "samebase/old-name": withProdRun((run) => {
          run["version"] = 2;
          delete run["repository"];
          run["repositoryId"] = "123";
          run["repositoryOwnerId"] = "456";
          run["repositoryName"] = "samebase/old-name";
        }),
      },
      teamProjects: [appProject, storeProject],
    });

    const read = await user.action(api.repository.alchemyState.readOtherNameStacks, {
      repositoryId: ids.repositoryId,
    });

    expect(read.stacks.map((stack) => stack.name)).toEqual(["samebase/old-name"]);
    expect(
      requests.flatMap((request) =>
        isRecord(request.body) && request.body["path"] === "state:readStack"
          ? [request.body["args"]]
          : [],
      ),
    ).toEqual([{ stack: "samebase/old-name" }]);
  });
});

describe("readAlchemyStacks", () => {
  it("reads a stack of another name whose prod run record names the repository, as after a rename", async () => {
    installAlchemyStateFetchStub({
      requests: [],
      storeReply: observedAlchemyStackReply,
      stackReplies: {
        "samebase/old-name": observedAlchemyStackReply,
        "samebase/samebase": { status: "success", value: { stages: [] } },
      },
      teamProjects: [appProject, storeProject],
    });

    const observation = await readAlchemyStacks({ repository: baseAlchemy, target });

    expect(observation).toEqual({
      ...deployedBaseAlchemy,
      stacks: [{ ...deployedBaseAlchemy.stacks[0], name: "samebase/old-name" }],
    });
  });

  it("lists the stacks and reads only the stack of the repository with a revoked inspection key", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_710_000_000_000);
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      teamProjects: [appProject, storeProject],
    });

    const observation = await readAlchemyStacks({ repository: baseAlchemy, target });

    expect(observation).toEqual(deployedBaseAlchemy);

    // The stack of another repository has no prod output, so its stages are read for a run record.
    const storeRequests = requests.filter((request) => request.url.endsWith("/api/function"));
    expect(storeRequests).toEqual([
      {
        url: "https://brave-heron-201.convex.cloud/api/function",
        authorization: "Convex prod:brave-heron-201|alchemy-state-secret",
        body: { path: "state:stacks", args: {}, format: "json" },
      },
      {
        url: "https://brave-heron-201.convex.cloud/api/function",
        authorization: "Convex prod:brave-heron-201|alchemy-state-secret",
        body: {
          path: "state:getOutput",
          args: { stack: "samebase/samebase", stage: "prod" },
          format: "json",
        },
      },
      {
        url: "https://brave-heron-201.convex.cloud/api/function",
        authorization: "Convex prod:brave-heron-201|alchemy-state-secret",
        body: { path: "state:readStack", args: { stack: "samebase/samebase" }, format: "json" },
      },
      {
        url: "https://brave-heron-201.convex.cloud/api/function",
        authorization: "Convex prod:brave-heron-201|alchemy-state-secret",
        body: {
          path: "state:readStack",
          args: { stack: "samebase/base-alchemy" },
          format: "json",
        },
      },
    ]);
    expect(requests.find((request) => request.url.endsWith("/create_deploy_key"))?.body).toEqual({
      allowedActions: ["deployment:functions:runInternalQueries"],
      expiresAt: 1_710_000_000_000 + 31 * 60 * 1000,
      name: "samebase-alchemyState-brave-heron-201-ltk9ukg0",
    });
    expect(requests.find((request) => request.url.endsWith("/delete_deploy_key"))?.body).toEqual({
      id: "samebase-alchemyState-brave-heron-201-ltk9ukg0",
    });
  });

  it("never deletes the key of an OAuth connection, which is the connection itself", async () => {
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      teamProjects: [storeProject],
    });

    await expect(
      readAlchemyStacks({
        repository: baseAlchemy,
        target: { ...target, authMethod: "oauth" },
      }),
    ).resolves.toMatchObject({ store: "found" });

    expect(requests.find(({ url }) => url.endsWith("/create_deploy_key"))?.body).toEqual({
      name: expect.stringMatching(/^samebase-alchemyState-brave-heron-201-/),
    });
    expect(requests.some(({ url }) => url.endsWith("/delete_deploy_key"))).toBe(false);
  });

  it("never deletes the OAuth key of a read that fails", async () => {
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: { status: "error" },
      teamProjects: [storeProject],
    });

    await expect(
      readAlchemyStacks({
        repository: baseAlchemy,
        target: { ...target, authMethod: "oauth" },
      }),
    ).rejects.toThrow();

    expect(requests.some(({ url }) => url.endsWith("/delete_deploy_key"))).toBe(false);
  });

  it("reports a missing store when the team has no samebase project", async () => {
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      teamProjects: [appProject],
    });

    await expect(readAlchemyStacks({ repository: baseAlchemy, target })).resolves.toEqual({
      store: "missing",
    });
    expect(requests.some((request) => request.url.endsWith("/create_deploy_key"))).toBe(false);
  });

  it("reports no stacks when the store does not hold the repository", async () => {
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      stackReplies: { "samebase/samebase": samebaseStackReply },
      teamProjects: [storeProject],
    });

    await expect(readAlchemyStacks({ repository: baseAlchemy, target })).resolves.toEqual({
      store: "found",
      stacks: [],
    });
    expect(
      requests.filter(
        (request) => isRecord(request.body) && request.body["path"] === "state:readStack",
      ),
    ).toEqual([]);
  });

  it("reads the stacks in folders of the repository and keeps the stages that its records name", async () => {
    // Mutations of the captured stack: the same stages in a stack of the folder apps/web, whose
    // `prod` was deployed from that folder, and in a stack whose `prod` names another repository.
    const folderReply = withProdRun((run) => {
      run["stackFile"] = "apps/web/alchemy.run.ts";
    });
    const otherRepositoryReply = withProdRun((run) => {
      run["repository"] = "samebase/other";
    });
    const requests: RecordedRequest[] = [];
    installAlchemyStateFetchStub({
      requests,
      storeReply: observedAlchemyStackReply,
      stackReplies: {
        "samebase/base-alchemy/apps/web": folderReply,
        "samebase/base-alchemy/apps/other": otherRepositoryReply,
        "samebase/base-alchemy-two": withProdRun((run) => {
          run["repository"] = "samebase/base-alchemy-two";
        }),
      },
      teamProjects: [storeProject],
    });

    const observation = await readAlchemyStacks({ repository: baseAlchemy, target });

    // A stage counts only with a run record of the repository, and a stack whose name only starts
    // with the repository name is another repository.
    if (observation.store !== "found") {
      throw new Error("Expected the team store.");
    }
    expect(
      observation.stacks.map((stack) => ({
        name: stack.name,
        stages: stack.stages.map((stage) => stage.name),
      })),
    ).toEqual([{ name: "samebase/base-alchemy/apps/web", stages: ["prod"] }]);
    expect(
      requests.flatMap((request) =>
        isRecord(request.body) && request.body["path"] === "state:readStack"
          ? [request.body["args"]]
          : [],
      ),
    ).toEqual([
      { stack: "samebase/base-alchemy/apps/other" },
      { stack: "samebase/base-alchemy/apps/web" },
    ]);
  });

  it("keeps the key of a secret and never returns its value", async () => {
    // The captured state holds no secret, so this adds the envelope that `encodeState` writes for a
    // `Redacted` attribute and output value.
    installAlchemyStateFetchStub({
      requests: [],
      storeReply: withProdStage((stage) => {
        const deployment: unknown = JSON.parse(stage.resources[0].value);
        const output: unknown = JSON.parse(stage.output);
        if (!isRecord(deployment) || !isRecord(deployment["attr"]) || !isRecord(output)) {
          throw new Error("Expected the captured Deployment attributes and output.");
        }
        deployment["attr"]["deployKey"] = {
          __redacted__: "prod:ideal-dolphin-15|state-secret-value",
        };
        output["deployKey"] = { __redacted__: "prod:ideal-dolphin-15|output-secret-value" };
        stage.resources[0].value = JSON.stringify(deployment);
        stage.output = JSON.stringify(output);
      }),
      teamProjects: [storeProject],
    });

    const observation = await readAlchemyStacks({ repository: baseAlchemy, target });

    expect(JSON.stringify(observation)).not.toContain("secret-value");
    if (observation.store !== "found") {
      throw new Error("Expected the team store.");
    }
    const stage = observation.stacks[0]?.stages.find((candidate) => candidate.name === "prod");
    expect(JSON.parse(stage?.resources[0]?.value ?? "")).toMatchObject({
      attr: { deployKey: { __redacted__: null } },
    });
    expect(stage?.output).toBe(
      '{"url":"https://ideal-dolphin-15.convex.site","deployKey":{"__redacted__":null}}',
    );
  });
});
