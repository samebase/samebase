// Stacks in the shape of Alchemy beta.87 Cloudflare state, for the local dev server and the tests.
// Each row holds secrets the way real state does, so both run them through the real sanitizer.

/** Every secret value in the fixtures. No API answer may hold one. */
export const FIXTURE_SECRETS = [
  "sk_live_fixture_stripe_key",
  "random-fixture-shared-secret",
  "fixture-plain-text-api-key",
  "fixture-alchemy-secret-marker",
  "fixture-output-session-secret",
  "fixture-query-token",
] as const;

const [stripeKey, sharedSecret, plainKey, markedSecret, outputSecret, queryToken] = FIXTURE_SECRETS;

const ACCOUNT = "0123456789abcdef0123456789abcdef";

/** `{ "Id": id, "Parent": ... }` from the stack root down, as Alchemy writes a namespace. */
const namespace = (ids: readonly string[]): unknown =>
  ids.reduce<unknown>(
    (parent, id) => (parent === undefined ? { Id: id } : { Id: id, Parent: parent }),
    undefined,
  );

type Row = {
  fqn: string;
  logicalId: string;
  resourceType: string;
  status?: string;
  namespace?: readonly string[];
  downstream?: readonly string[];
  bindings?: readonly Record<string, unknown>[];
  props?: Record<string, unknown>;
  attr?: Record<string, unknown>;
};

const row = ({ fqn, status = "created", namespace: ids = [], downstream = [], ...rest }: Row) => ({
  ...rest,
  fqn,
  instanceId: `instance-${fqn.replace(/[^A-Za-z0-9]/g, "-").toLowerCase()}`,
  status,
  providerVersion: 1,
  namespace: namespace(ids),
  downstream,
  bindings: rest.bindings === undefined ? [] : [{ sid: "env", data: { bindings: rest.bindings } }],
});

const worker = (name: string, extra: Record<string, unknown> = {}) => ({
  workerName: name,
  workerId: `id-${name}`,
  accountId: ACCOUNT,
  url: `https://${name}.acme.workers.dev`,
  urls: [`https://${name}.acme.workers.dev`],
  routes: [],
  crons: [],
  ...extra,
});

const apiStage = (stage: string) => {
  const name = `acme-api-${stage}`;
  return [
    row({
      fqn: "Api",
      logicalId: "Api",
      resourceType: "Cloudflare.Worker",
      props: {
        name,
        compatibility: { date: "2026-10-28" },
        env: { STRIPE_KEY: { __redacted__: stripeKey }, API_KEY: plainKey },
      },
      attr: worker(name, {
        url: stage === "prod" ? "https://api.acme.dev" : `https://${name}.acme.workers.dev`,
        urls: [
          ...(stage === "prod" ? ["https://api.acme.dev"] : []),
          `https://${name}.acme.workers.dev`,
        ],
        routes: [{ pattern: "acme.dev/api/*", url: "https://acme.dev" }],
      }),
      bindings: [
        { type: "r2_bucket", name: "UPLOADS", bucketName: `acme-uploads-${stage}` },
        { type: "d1", name: "DB", databaseId: `db-${stage}` },
        { type: "kv_namespace", name: "CACHE", namespaceId: `kv-${stage}` },
        { type: "durable_object_namespace", name: "ROOMS", className: "Room", scriptName: name },
        { type: "queue", name: "JOBS", queueName: `acme-jobs-${stage}` },
        { type: "secret_text", name: "STRIPE_KEY", text: { __redacted__: stripeKey } },
        { type: "plain_text", name: "API_KEY", text: plainKey },
        { type: "secrets_store_secret", name: "SIGNING", secretName: "SigningKey", storeId: "st" },
      ],
    }),
    row({
      fqn: "Uploads",
      logicalId: "Uploads",
      resourceType: "Cloudflare.R2.Bucket",
      downstream: ["Api"],
      attr: {
        bucketName: `acme-uploads-${stage}`,
        accountId: ACCOUNT,
        jurisdiction: "default",
        location: "weur",
        storageClass: "Standard",
      },
    }),
    row({
      fqn: "Db",
      logicalId: "Db",
      resourceType: "Cloudflare.D1Database",
      downstream: ["Api"],
      props: { primaryLocationHint: "enam" },
      attr: { databaseId: `db-${stage}`, databaseName: `acme-${stage}`, accountId: ACCOUNT },
    }),
    row({
      fqn: "Cache",
      logicalId: "Cache",
      resourceType: "Cloudflare.KV.Namespace",
      downstream: ["Api"],
      attr: { namespaceId: `kv-${stage}`, title: `acme-cache-${stage}` },
    }),
    row({
      fqn: "Session",
      logicalId: "Session",
      resourceType: "Alchemy.Random",
      downstream: ["Api", "Jobs/Worker"],
      attr: { text: { __redacted__: sharedSecret } },
    }),
    row({
      fqn: "Jobs/Queue 50%",
      logicalId: "Queue 50%",
      resourceType: "Cloudflare.Queues.Queue",
      namespace: ["Jobs"],
      downstream: ["Api", "Jobs/Worker"],
      attr: { queueName: `acme-jobs-${stage}`, queueId: `q-${stage}` },
    }),
    row({
      fqn: "Jobs/Worker",
      logicalId: "Worker",
      resourceType: "Cloudflare.Worker",
      namespace: ["Jobs"],
      status: stage === "prod" ? "created" : "updating",
      props: { compatibility: { date: "2026-10-28" } },
      attr: worker(`acme-jobs-${stage}`, {
        crons: ["*/15 * * * *"],
        secret: { "@alchemy/Secret": markedSecret },
      }),
      bindings: [{ type: "queue", name: "JOBS", queueName: `acme-jobs-${stage}` }],
    }),
  ];
};

/** A record under `samebase.run`, the format of earlier releases. */
const samebaseRun = (stackFile: string, branch: string) => ({
  version: 2,
  source: "github-actions",
  repositoryId: "100200300",
  repositoryOwnerId: "400500",
  repositoryName: "acme/platform",
  stackFile,
  branch,
  pullRequest: null,
  headCommit: "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c",
  runUrl: "https://github.com/acme/platform/actions/runs/123/attempts/1",
  recordedAt: "2026-11-20T10:00:00.000Z",
});

/** A record under `__deployment_run__` of a deploy of pull request 12. */
const deploymentRun = (stackFile: string) => ({
  version: 1,
  recordedAt: "2026-11-21T09:30:00.000Z",
  stackFile,
  repository: {
    provider: "github",
    serverUrl: "https://github.com",
    id: "100200300",
    ownerId: "400500",
    name: "acme/platform",
  },
  commit: "8af3c5b7932c528939cbc7aa0597b1fc36c8dc83",
  ref: "refs/heads/feature/upload",
  change: {
    id: "12",
    url: "https://github.com/acme/platform/pull/12",
    headCommit: "8af3c5b7932c528939cbc7aa0597b1fc36c8dc83",
  },
  ci: {
    system: "github-actions",
    url: "https://github.com/acme/platform/actions/runs/124/attempts/1",
  },
});

/**
A stage of `1 + 2 * workers` rows, more than one request of the dashboard reads: a D1 database,
and Workers that each bind it and a KV namespace of their own.
*/
export const fleetStage = (workers: number) => {
  const ids = Array.from({ length: workers }, (_, index) => String(index).padStart(2, "0"));
  return [
    row({
      fqn: "Db",
      logicalId: "Db",
      resourceType: "Cloudflare.D1Database",
      downstream: ids.map((id) => `Worker ${id}`),
      attr: { databaseId: "db-fleet", databaseName: "fleet", accountId: ACCOUNT },
    }),
    ...ids.flatMap((id) => [
      row({
        fqn: `Worker ${id}`,
        logicalId: `Worker ${id}`,
        resourceType: "Cloudflare.Worker",
        attr: worker(`fleet-${id}`),
        bindings: [
          { type: "d1", name: "DB", databaseId: "db-fleet" },
          { type: "kv_namespace", name: "CACHE", namespaceId: `kv-${id}` },
        ],
      }),
      row({
        fqn: `Cache ${id}`,
        logicalId: `Cache ${id}`,
        resourceType: "Cloudflare.KV.Namespace",
        downstream: [`Worker ${id}`],
        attr: { namespaceId: `kv-${id}`, title: `fleet-cache-${id}` },
      }),
    ]),
  ];
};

export type FixtureStage = { rows: readonly { fqn: string }[]; output?: unknown };

/** A row of the replayed deploy: written at `from`, gone at `until`, and `busy` in between. */
type ReplayStep = {
  from: number;
  until?: number;
  busy?: readonly [start: number, end: number, status: string];
  done?: string;
  row: Omit<Row, "status">;
};

/** Seconds: a deploy takes about 20 of them, then the stage rests. */
const REPLAY_CYCLE = 30;

const REPLAY: readonly ReplayStep[] = [
  {
    from: 0,
    row: {
      fqn: "Cache",
      logicalId: "Cache",
      resourceType: "Cloudflare.KV.Namespace",
      attr: { namespaceId: "kv-replay", title: "replay-cache" },
    },
  },
  {
    from: 0,
    busy: [2, 6, "updating"],
    done: "updated",
    row: {
      fqn: "Db",
      logicalId: "Db",
      resourceType: "Cloudflare.D1Database",
      attr: { databaseId: "db-replay", databaseName: "replay", accountId: ACCOUNT },
    },
  },
  {
    from: 0,
    until: 12,
    busy: [9, 12, "deleting"],
    row: {
      fqn: "Legacy",
      logicalId: "Legacy",
      resourceType: "Cloudflare.Worker",
      attr: worker("replay-legacy"),
    },
  },
  {
    from: 1,
    busy: [1, 4, "creating"],
    row: {
      fqn: "Uploads",
      logicalId: "Uploads",
      resourceType: "Cloudflare.R2.Bucket",
      attr: { bucketName: "replay-uploads", accountId: ACCOUNT, jurisdiction: "default" },
    },
  },
  {
    from: 3,
    busy: [3, 7, "creating"],
    row: {
      fqn: "Jobs",
      logicalId: "Jobs",
      resourceType: "Cloudflare.Queues.Queue",
      attr: { queueName: "replay-jobs", queueId: "q-replay" },
    },
  },
  {
    from: 5,
    busy: [5, 20, "creating"],
    row: {
      fqn: "Api",
      logicalId: "Api",
      resourceType: "Cloudflare.Worker",
      attr: worker("replay-api"),
      bindings: [
        { type: "d1", name: "DB", databaseId: "db-replay" },
        { type: "kv_namespace", name: "CACHE", namespaceId: "kv-replay" },
        { type: "r2_bucket", name: "UPLOADS", bucketName: "replay-uploads" },
        { type: "queue", name: "JOBS", queueName: "replay-jobs" },
      ],
    },
  },
];

/**
A stage whose rows replay a deploy in a loop, by the clock: rows are written, move through the
statuses that Alchemy writes while it works, and one is deleted. For the live view of `vp dev`.
*/
export const replayStage = (): FixtureStage => ({
  get rows() {
    const second = (Date.now() / 1000) % REPLAY_CYCLE;
    return REPLAY.filter(({ from, until }) => second >= from && second < (until ?? Infinity)).map(
      ({ busy, done = "created", row: fields }) =>
        row({
          ...fields,
          status: busy && second >= busy[0] && second < busy[1] ? busy[2] : done,
        }),
    );
  },
});

/** The stacks of the mock store, by stack, then stage. `CloudflareStateStore` is the old bootstrap stack. */
export const FIXTURE_STACKS: Readonly<Record<string, Readonly<Record<string, FixtureStage>>>> = {
  "acme/platform/api": {
    prod: {
      rows: apiStage("prod"),
      output: {
        url: "https://api.acme.dev",
        session: { __redacted__: outputSecret },
        webhook: `https://hooks.acme.dev/in?token=${queryToken}`,
        "samebase.run": samebaseRun("services/api/alchemy.run.ts", "main"),
      },
    },
    "pr-12": {
      rows: apiStage("pr-12"),
      output: {
        url: "https://acme-api-pr-12.acme.workers.dev",
        __deployment_run__: deploymentRun("services/api/alchemy.run.ts"),
      },
    },
  },
  "acme/web": {
    prod: {
      rows: [
        row({
          fqn: "Site",
          logicalId: "Site",
          resourceType: "Cloudflare.Worker",
          attr: worker("acme-web", {
            url: "https://acme.dev",
            urls: ["https://acme.dev", "https://acme-web.acme.workers.dev"],
          }),
          bindings: [
            { type: "assets", name: "ASSETS" },
            { type: "service", name: "API", service: "acme-api-prod" },
          ],
        }),
      ],
      output: { url: "https://acme.dev" },
    },
  },
  "acme/fleet": {
    prod: { rows: fleetStage(32), output: { url: "https://fleet-00.acme.workers.dev" } },
  },
  "tools/nightly": {
    dev: {
      rows: [
        row({
          fqn: "Nightly",
          logicalId: "Nightly",
          resourceType: "Cloudflare.Worker",
          attr: worker("acme-nightly", { crons: ["0 3 * * *"], url: undefined, urls: [] }),
        }),
      ],
    },
  },
  empty: { dev: { rows: [] } },
  CloudflareStateStore: { default: { rows: [] } },
};
