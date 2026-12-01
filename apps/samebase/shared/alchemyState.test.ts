import { isRecord } from "@samebase/dependent/main";
import { describe, expect, it } from "vite-plus/test";
import {
  observedAlchemyStackReply,
  observedBaseAlchemyRepositoryReply,
} from "../convex/repository/fixtures/observedAlchemyState";
import {
  observedSamebaseRepositoryReply,
  observedSamebaseStackReply,
} from "../convex/repository/fixtures/observedSamebaseAlchemyState";
import {
  groupResourcesByComponent,
  readDeployedStacks,
  stackCards,
  stageResources,
  type AlchemyRepository,
} from "./alchemyState";
import type { AlchemyStack } from "./alchemyStateModel";

const [, , prod] = observedAlchemyStackReply.value.stages;
const [deploymentRow, projectRow] = prod.resources;

const [, , samebaseProd] = observedSamebaseStackReply.value.stages;
const [, proxyRow, , siteRow] = samebaseProd.resources;

function byName(githubRepositoryFullName: string) {
  return { githubRepositoryDatabaseId: undefined, githubRepositoryFullName };
}

/**
The captured Project row as `fqn`, with `namespace` as alchemy 2.0.0-beta.83 writes it: the last key,
and absent at the stack root. The namespace values have the shape that an in-memory deploy of
`Namespace.push("Mail", ...)` and `Namespace.push("Mail/Shared", Namespace.push("Inbox", ...))`
wrote.
*/
function projectAt(fqn: string, namespace: string | null) {
  const state: unknown = JSON.parse(
    namespace === null
      ? projectRow.value
      : projectRow.value.replace(/}$/, `,"namespace":${namespace}}`),
  );
  return { fqn, state };
}

describe("groupResourcesByComponent", () => {
  it("groups resources by the namespace of their rows, the most specific binding first", () => {
    // The captured prod Deployment row with the rootDir that 0.8.0 writes and two bindings in the
    // shape of https://github.com/samebase/alchemy-convex/blob/v0.10.0/test/Component.test.ts#L73-L77.
    const deployment: unknown = JSON.parse(
      deploymentRow.value
        .replace('"type":"prod"', '"type":"prod","rootDir":"."')
        .replace(
          '"bindings":[]',
          '"bindings":[{"sid":"convex.component:[\\"Mail\\"]","data":{"type":"component","path":"mail","namespace":["Mail"]}},{"sid":"convex.component:[\\"Mail\\",\\"Archive\\"]","data":{"type":"component","path":"archive","namespace":["Mail","Archive"]}}]',
        ),
    );

    const { others, components } = groupResourcesByComponent([
      { fqn: "Deployment", state: deployment },
      projectAt("Mail/Archive/Bucket", '{"Id":"Archive","Parent":{"Id":"Mail"}}'),
      projectAt("Mail/Loose", null),
      projectAt("Mail/Shared/Inbox/Bucket", '{"Id":"Inbox","Parent":{"Id":"Mail/Shared"}}'),
      projectAt("Mail/Worker", '{"Id":"Mail"}'),
    ]);

    expect(others.map(({ fqn }) => fqn)).toEqual([
      "Deployment",
      "Mail/Loose",
      "Mail/Shared/Inbox/Bucket",
    ]);
    expect(
      components.map(({ path, deployment, resources }) => [
        path,
        deployment.fqn,
        resources.map(({ fqn }) => fqn),
      ]),
    ).toEqual([
      ["archive", "Deployment", ["Mail/Archive/Bucket"]],
      ["mail", "Deployment", ["Mail/Worker"]],
    ]);
  });
});

describe("readDeployedStacks", () => {
  /*
  State axes of a stage that the store gives: its output absent, not a JSON object, or an object; the
  run record of an object output absent, invalid, of another repository, or of the repository.
  */
  it("keeps the stages whose output has a run record of the repository, without that record", () => {
    expect(
      readDeployedStacks(
        observedSamebaseRepositoryReply.stacks,
        byName("samebase/samebase"),
        "convex",
      ).map((stack) => ({
        name: stack.name,
        stages: stack.stages.map(({ name, run, output }) => ({
          name,
          headCommit: run.commit,
          output,
        })),
      })),
    ).toEqual([
      {
        name: "samebase/samebase",
        // The deploy of pr-1756 did not complete, so it wrote no output.
        stages: [
          {
            name: "pr-1768",
            headCommit: "429c1218a16d2ee74b9da68d684dc460a0a67ce8",
            output: '{"url":"https://aware-bobcat-542.convex.site"}',
          },
          {
            name: "prod",
            headCommit: "1592243a49970f5c5142009b7ca7b2d71d31f104",
            output: '{"url":"https://clear-butterfly-858.convex.site"}',
          },
        ],
      },
    ]);
  });

  it("leaves out a stack without a stage whose output has a run record of the repository", () => {
    const [stack] = observedBaseAlchemyRepositoryReply.stacks;
    const [pr24, pr25, baseProd] = stack.stages;
    const output: unknown = JSON.parse(baseProd.output);
    if (!isRecord(output) || !isRecord(output["samebase.run"])) {
      throw new Error("Expected the captured run record.");
    }
    const run = output["samebase.run"];
    // pr-24 and pr-25 predate the run record, so the captured `prod` is the one stage of the stack.
    const stacksWithProdOutput = (prodOutput: string | null) => [
      { name: stack.name, stages: [pr24, pr25, { ...baseProd, output: prodOutput }] },
    ];

    expect(
      readDeployedStacks(
        observedBaseAlchemyRepositoryReply.stacks,
        byName("samebase/base-alchemy"),
        "convex",
      ).map((deployed) => deployed.stages.map(({ name }) => name)),
    ).toEqual([["prod"]]);
    expect(
      readDeployedStacks(
        observedBaseAlchemyRepositoryReply.stacks,
        byName("samebase/base-alchemy-two"),
        "convex",
      ),
    ).toEqual([]);
    for (const prodOutput of [
      null,
      JSON.stringify([output]),
      JSON.stringify({ ...output, "samebase.run": undefined }),
      JSON.stringify({ ...output, "samebase.run": { ...run, version: 2 } }),
      JSON.stringify({ ...output, "samebase.run": { ...run, runUrl: undefined } }),
    ]) {
      expect(
        readDeployedStacks(
          stacksWithProdOutput(prodOutput),
          byName("samebase/base-alchemy"),
          "convex",
        ),
      ).toEqual([]);
    }
  });

  it("matches a record by GitHub id, and only a samebase.run version 1 record by name", () => {
    const [stack] = observedBaseAlchemyRepositoryReply.stacks;
    const [, , baseProd] = stack.stages;
    const output: unknown = JSON.parse(baseProd.output);
    if (!isRecord(output) || !isRecord(output["samebase.run"])) {
      throw new Error("Expected the captured run record.");
    }
    const { repository: _, ...run } = output["samebase.run"];
    const version2 = (repositoryId: string, repositoryName: string) => ({
      ...run,
      version: 2,
      repositoryId,
      repositoryOwnerId: "3003",
      repositoryName,
    });
    const current = (repository: Record<string, unknown>) => ({
      version: 1,
      recordedAt: "2026-12-01T10:15:42.120Z",
      stackFile: "alchemy.run.ts",
      repository: { provider: "github", serverUrl: "https://github.com", ...repository },
      ci: null,
    });
    const keptAt = (
      key: string,
      record: Record<string, unknown>,
      repository: Parameters<typeof readDeployedStacks>[1],
    ) =>
      readDeployedStacks(
        [
          {
            name: "octo-org/shop",
            stages: [
              {
                ...baseProd,
                output: JSON.stringify({ ...output, "samebase.run": undefined, [key]: record }),
              },
            ],
          },
        ],
        repository,
        "convex",
      ).length > 0;
    type Repository = Parameters<typeof readDeployedStacks>[1];
    const kept = (record: Record<string, unknown>, repository: Repository) =>
      keptAt("samebase.run", record, repository);
    const keptCurrent = (record: Record<string, unknown>, repository: Repository) =>
      keptAt("__deployment_run__", record, repository);
    const store: AlchemyRepository = {
      githubRepositoryDatabaseId: "1001",
      githubRepositoryFullName: "octo-org/store",
    };

    expect(kept(version2("1001", "octo-org/shop"), store)).toBe(true);
    expect(kept(version2("2002", "octo-org/store"), store)).toBe(false);
    expect(kept(version2("1001", "octo-org/store"), byName("octo-org/store"))).toBe(false);
    expect(kept({ ...run, repository: "octo-org/store" }, store)).toBe(true);
    expect(kept({ ...run, repository: "octo-org/shop" }, store)).toBe(false);
    expect(kept({ ...run, repository: "octo-org/store", repositoryId: "1001" }, store)).toBe(false);

    expect(keptCurrent(current({ id: "1001", name: "octo-org/shop" }), store)).toBe(true);
    expect(keptCurrent(current({ id: "2002", name: "octo-org/store" }), store)).toBe(false);
    expect(
      keptCurrent(current({ id: "1001", name: "octo-org/store" }), byName("octo-org/store")),
    ).toBe(false);
    // A record without ids never matches by name.
    expect(keptCurrent(current({ name: "octo-org/store" }), store)).toBe(false);
    expect(
      keptCurrent(current({ id: "1001", name: "octo-org/store", provider: "gitlab" }), store),
    ).toBe(false);
  });

  it("gives the run in the new shape and the output without either record key", () => {
    const [stack] = observedBaseAlchemyRepositoryReply.stacks;
    const [, , baseProd] = stack.stages;
    const record = {
      version: 1,
      recordedAt: "2026-12-01T10:15:42.120Z",
      stackFile: "alchemy.run.ts",
      repository: {
        provider: "github",
        serverUrl: "https://github.com",
        id: "1001",
        name: "octo-org/store",
      },
      commit: "a4d98f2ad150dee07e19fa9c348e70240aca1dac",
      ref: "refs/heads/main",
      ci: { system: "github-actions", url: "https://github.com/octo-org/store/actions/runs/1" },
    };
    const output = JSON.stringify({
      url: "https://ideal-dolphin-15.convex.site",
      samebase: { run: "the stack's own" },
      __deployment_run__: { ...record, trigger: "push" },
    });

    const stages = readDeployedStacks(
      [{ name: stack.name, stages: [{ ...baseProd, output }] }],
      { githubRepositoryDatabaseId: "1001", githubRepositoryFullName: "octo-org/store" },
      "convex",
    ).flatMap((deployed) => deployed.stages);

    expect(stages.map(({ run }) => run)).toEqual([record]);
    expect(stages.map((deployed) => deployed.output)).toEqual([
      '{"url":"https://ideal-dolphin-15.convex.site","samebase":{"run":"the stack\'s own"}}',
    ]);
  });
});

/** The captured stages of samebase/samebase as Samebase reads them from `reader:repository`. */
function readerStage(name: string) {
  const stage = readDeployedStacks(
    observedSamebaseRepositoryReply.stacks,
    byName("samebase/samebase"),
    "convex",
  )
    .flatMap((stack) => stack.stages)
    .find((candidate) => candidate.name === name);
  if (!stage) {
    throw new Error(`Expected the captured stage ${name}.`);
  }
  return stage;
}

/** A stack `name` whose stage `prod` is the captured one from `stackFile` with `resources`. */
function prodStack(
  name: string,
  stackFile: string,
  resources: readonly { fqn: string; value: string }[],
): AlchemyStack {
  const stage = readerStage("prod");
  return {
    name,
    store: "convex",
    stages: [{ ...stage, run: { ...stage.run, stackFile }, resources: [...resources] }],
  };
}

/** The captured Site row with the `rootDir` that @samebase/alchemy-convex 0.8.0 writes. */
const site = {
  fqn: "Site",
  value: siteRow.value.replace('"type":"prod"', '"type":"prod","rootDir":"."'),
};
/** The captured PosthogProxy row: its zone route gives it no URL. */
const proxy = { fqn: "PosthogProxy", value: proxyRow.value };
/** The captured PosthogProxy row with a workers.dev URL. */
const proxyWithUrl = {
  fqn: "Proxy",
  value: proxyRow.value.replace(
    '"urls":[]',
    '"url":"https://samebase-posthog-proxy.samebase.workers.dev","urls":["https://samebase-posthog-proxy.samebase.workers.dev"]',
  ),
};

type LiveDeployment = Parameters<typeof stackCards>[0]["liveDeployments"][number];

/** The address of the one card of a root stack with `resources`. */
function addressOf(
  liveDeployments: LiveDeployment[],
  resources: readonly { fqn: string; value: string }[],
) {
  return stackCards({
    stage: "prod",
    headCommit: null,
    liveDeployments,
    stacks: [prodStack("samebase/samebase", "alchemy.run.ts", resources)],
  }).map((card) => card.address);
}

/** The live read of clear-butterfly-858 with `customDomains`. */
function liveSite(customDomains: LiveDeployment["customDomains"]): LiveDeployment[] {
  return [
    { deploymentName: "clear-butterfly-858", dashboardUrl: null, region: null, customDomains },
  ];
}

/** The live read gives the recorded reply of `observedConvexCustomDomains.ts` oldest first. */
const siteAndCloudDomains: LiveDeployment["customDomains"] = [
  { domain: "api.samebase.com", requestDestination: "convexSite" },
  { domain: "cloud.samebase.com", requestDestination: "convexCloud" },
  { domain: "samebase.com", requestDestination: "convexSite" },
];

describe("stageResources", () => {
  it("gives a deployment with two rows one entry, the row with its code", () => {
    // The stage of a preview: `Preview` creates the deployment, and `Site` pushes to it.
    const created = { fqn: "Preview", value: site.value.replace('"source":', '"unread":') };

    const { convexDeployments } = stageResources({
      stackFile: "apps/samebase/alchemy.run.ts",
      resources: [created, site],
    });

    expect(convexDeployments.map(({ fqn, codeLocation }) => [fqn, codeLocation])).toEqual([
      ["Site", "apps/samebase/convex"],
    ]);
  });
});

describe("stackCards", () => {
  it("makes one card for each stack with a stage prod, in stack file order", () => {
    const cards = stackCards({
      stage: "prod",
      headCommit: null,
      liveDeployments: [],
      stacks: [
        prodStack("samebase/samebase", "infra/alchemy.run.ts", [site]),
        {
          name: "samebase/samebase/apps/preview",
          store: "convex",
          stages: [readerStage("pr-1768")],
        },
        prodStack(
          "samebase/samebase/apps/sidebars-example",
          "apps/sidebars-example/alchemy.run.ts",
          [proxy],
        ),
      ],
    });

    expect(cards.map(({ stack, stackFile, folder }) => [stack, stackFile, folder])).toEqual([
      [
        "samebase/samebase/apps/sidebars-example",
        "apps/sidebars-example/alchemy.run.ts",
        "apps/sidebars-example",
      ],
      ["samebase/samebase", "infra/alchemy.run.ts", "infra"],
    ]);
  });

  it("names the root folder only when the repository has several stacks", () => {
    const folders = (stacks: Parameters<typeof stackCards>[0]["stacks"]) =>
      stackCards({ stage: "prod", headCommit: null, liveDeployments: [], stacks }).map(
        ({ folder }) => folder,
      );

    // The only stack, at the root: no folder.
    expect(folders([prodStack("samebase/base-alchemy", "alchemy.run.ts", [site])])).toEqual([null]);
    // The only stack, in a folder: the folder says where the app lives.
    expect(
      folders([
        prodStack("samebase/convex-cloudflare-email-inbox", "apps/mail/alchemy.run.ts", [site]),
      ]),
    ).toEqual(["apps/mail"]);
    // Two stacks: the root stack names its folder.
    expect(
      folders([
        prodStack("samebase/samebase", "alchemy.run.ts", [site]),
        prodStack(
          "samebase/samebase/apps/sidebars-example",
          "apps/sidebars-example/alchemy.run.ts",
          [proxy],
        ),
      ]),
    ).toEqual(["/", "apps/sidebars-example"]);
  });

  it("makes the cards of a pull request from the stacks with its stage, at the preview site", () => {
    // The captured `pr-1768` and `prod` stages of samebase/samebase, and a stack with only `prod`.
    const cards = stackCards({
      stage: "pr-1768",
      headCommit: "429c1218a16d2ee74b9da68d684dc460a0a67ce8",
      liveDeployments: [],
      stacks: [
        {
          name: "samebase/samebase",
          store: "convex",
          stages: [readerStage("pr-1768"), readerStage("prod")],
        },
        prodStack(
          "samebase/samebase/apps/sidebars-example",
          "apps/sidebars-example/alchemy.run.ts",
          [proxyWithUrl],
        ),
      ],
    });

    expect(
      cards.map(({ resources, ...card }) => ({
        ...card,
        deployments: resources.convexDeployments.map(({ state }) => state.attr.name),
      })),
    ).toEqual([
      {
        stack: "samebase/samebase",
        store: "convex",
        stackFile: "alchemy.run.ts",
        // The repository has two stacks, so the card names its folder as on the default branch.
        folder: "/",
        // The stage deployed the head of the pull request.
        run: null,
        address: "https://aware-bobcat-542.convex.site",
        addressWorker: null,
        stageRows: expect.any(Array),
        deployments: ["aware-bobcat-542"],
      },
    ]);
  });

  it("shows the run line only when the deployed commit differs from the head above the cards", () => {
    // The captured stage `prod` of samebase/samebase, whose run record names its deploy of 1592243.
    const deployed = "1592243a49970f5c5142009b7ca7b2d71d31f104";
    const runsOf = (headCommit: string | null) =>
      stackCards({
        stage: "prod",
        headCommit,
        liveDeployments: [],
        stacks: [{ name: "samebase/samebase", store: "convex", stages: [readerStage("prod")] }],
      }).map((card) => card.run);

    expect(runsOf(deployed)).toEqual([null]);
    // The commit, the time, and the run all come from the one run record of the deploy.
    expect(runsOf("81145b7d2a32186823452c7515b2d5ba2d79b350")).toEqual([
      {
        deployedHeadCommit: deployed,
        recordedAt: "2026-10-22T08:22:58.152Z",
        runUrl: "https://github.com/samebase/samebase/actions/runs/39746887572/attempts/1",
      },
    ]);
    // The GitHub read has not given the head yet.
    expect(runsOf(null)).toEqual([null]);
  });

  it("serves a stack at the site custom domain of its first Convex deployment, else at its site URL", () => {
    expect(addressOf(liveSite(siteAndCloudDomains), [site, proxyWithUrl])).toEqual([
      "https://samebase.com",
    ]);
    // The site domain with the fewest labels wins over the older api.samebase.com, and the
    // oldest wins a tie.
    expect(
      addressOf(
        liveSite([
          { domain: "samebase.dev", requestDestination: "convexSite" },
          { domain: "samebase.app", requestDestination: "convexSite" },
        ]),
        [site],
      ),
    ).toEqual(["https://samebase.dev"]);
    // A `convexCloud` domain serves the client API, not the site.
    expect(addressOf(liveSite([siteAndCloudDomains[1]]), [site])).toEqual([
      "https://clear-butterfly-858.convex.site",
    ]);
    // Convex refused the custom domains, or the live read failed.
    expect(addressOf(liveSite([]), [site])).toEqual(["https://clear-butterfly-858.convex.site"]);
    expect(addressOf([], [site])).toEqual(["https://clear-butterfly-858.convex.site"]);
    // The first deployment by fqn decides.
    expect(
      addressOf(liveSite(siteAndCloudDomains), [
        { fqn: "Api", value: site.value.replaceAll("clear-butterfly-858", "happy-otter-123") },
        site,
      ]),
    ).toEqual(["https://happy-otter-123.convex.site"]);
  });

  it("names the Worker whose URL is the address, so that its row does not repeat it", () => {
    const addressWorkerOf = (resources: readonly { fqn: string; value: string }[]) =>
      stackCards({
        stage: "prod",
        headCommit: null,
        liveDeployments: [],
        stacks: [prodStack("samebase/samebase", "alchemy.run.ts", resources)],
      }).map((card) => card.addressWorker);

    expect(addressWorkerOf([proxy, proxyWithUrl])).toEqual(["Proxy"]);
    // A site URL or no address comes from no Worker.
    expect(addressWorkerOf([proxyWithUrl, site])).toEqual([null]);
    expect(addressWorkerOf([proxy])).toEqual([null]);
  });

  it("serves a stack without a Convex deployment at its first Worker URL, else at none", () => {
    expect(addressOf([], [proxy, proxyWithUrl])).toEqual([
      "https://samebase-posthog-proxy.samebase.workers.dev",
    ]);
    expect(addressOf([], [proxy])).toEqual([null]);
  });
});
