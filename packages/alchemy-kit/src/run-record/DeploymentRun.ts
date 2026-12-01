// The deployment run record: what a stage output says about the deploy that wrote it, under the
// top-level key `__deployment_run__`. The underscores keep it apart from an output that a stack
// returns itself. This module imports nothing from Node, so a Worker and a browser read the
// record with it.
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** The key of the record in the stage output document. */
export const DEPLOYMENT_RUN_KEY = "__deployment_run__";

/** The repository that was deployed. */
export interface DeploymentRunRepository {
  /** The host, an open string such as `"github"`. */
  readonly provider: string;
  /** The base URL of the instance, such as `https://github.com`. */
  readonly serverUrl: string;
  /** The opaque id of the repository, which a rename keeps. */
  readonly id?: string;
  /** The opaque id of the owner at deploy time, which tells a later transfer to another owner. */
  readonly ownerId?: string;
  /** The full path at deploy time, such as `acme/web`; it can hold more than one `/`. */
  readonly name: string;
}

/** The pull or merge request whose head was deployed. */
export interface DeploymentRunChange {
  readonly id: string;
  readonly url?: string;
  /** The head commit of the change, which a merge commit deploy differs from. */
  readonly headCommit?: string;
}

/** The CI system that ran the deploy. */
export interface DeploymentRunCi {
  /** An open string such as `"github-actions"`, or `"unknown"` for a system the writer does not recognise. */
  readonly system: string;
  /** The run of the CI system. */
  readonly url?: string;
}

/**
 * Version 1 of the record. A field that is not known is left out, never null. Readers ignore fields
 * they do not know, in the record and in its objects; only a breaking change raises `version`.
 */
export interface DeploymentRun {
  readonly version: 1;
  /** ISO 8601 UTC, when the record was written. */
  readonly recordedAt: string;
  /** Path of the stack file from the repository root, POSIX separators. */
  readonly stackFile?: string;
  readonly repository?: DeploymentRunRepository;
  /** The full hash that was checked out and deployed. */
  readonly commit?: string;
  /** The full git ref: `refs/heads/…`, `refs/tags/…`, or `refs/pull/42/merge`. */
  readonly ref?: string;
  readonly change?: DeploymentRunChange;
  /** The CI system that ran the deploy, or null for a deploy run by hand, such as on a laptop. */
  readonly ci: DeploymentRunCi | null;
}

const DeploymentRunSchema: Schema.Codec<DeploymentRun, unknown> = Schema.Struct({
  version: Schema.Literal(1),
  recordedAt: Schema.String,
  stackFile: Schema.optionalKey(Schema.String),
  repository: Schema.optionalKey(
    Schema.Struct({
      provider: Schema.String,
      serverUrl: Schema.String,
      id: Schema.optionalKey(Schema.String),
      ownerId: Schema.optionalKey(Schema.String),
      name: Schema.String,
    }),
  ),
  commit: Schema.optionalKey(Schema.String),
  ref: Schema.optionalKey(Schema.String),
  change: Schema.optionalKey(
    Schema.Struct({
      id: Schema.String,
      url: Schema.optionalKey(Schema.String),
      headCommit: Schema.optionalKey(Schema.String),
    }),
  ),
  ci: Schema.NullOr(
    Schema.Struct({ system: Schema.String, url: Schema.optionalKey(Schema.String) }),
  ),
});

/** The record under {@link DEPLOYMENT_RUN_KEY}, without the fields it does not know, or undefined. */
export const decodeDeploymentRun = (value: unknown): DeploymentRun | undefined =>
  Option.getOrUndefined(Schema.decodeUnknownOption(DeploymentRunSchema)(value));

const GITHUB_SERVER_URL = "https://github.com";

/** The id of the github.com repository that the record names, or undefined. */
export const gitHubRepositoryIdOf = ({ repository }: DeploymentRun) =>
  repository?.provider === "github" && repository.serverUrl === GITHUB_SERVER_URL
    ? repository.id
    : undefined;

// Records under `samebase.run` from earlier releases of `withRunRecord`: delete once no store holds one.
export const SAMEBASE_RUN_KEY = "samebase.run";

const SamebaseRunFields = {
  stackFile: Schema.String,
  branch: Schema.String,
  pullRequest: Schema.NullOr(Schema.Number),
  headCommit: Schema.String,
  runUrl: Schema.NullOr(Schema.String),
  source: Schema.Literals(["github-actions", "checkout"]),
  recordedAt: Schema.String,
};

const SamebaseRun = Schema.Union([
  Schema.Struct({ version: Schema.Literal(1), repository: Schema.String, ...SamebaseRunFields }),
  Schema.Struct({
    version: Schema.Literal(2),
    repositoryId: Schema.String,
    repositoryOwnerId: Schema.String,
    repositoryName: Schema.String,
    ...SamebaseRunFields,
  }),
]);

/** A `samebase.run` record of version 1 or 2 in the shape of {@link DeploymentRun}, or undefined. */
export const decodeSamebaseRun = (value: unknown): DeploymentRun | undefined => {
  // The writers of these formats wrote exactly these fields, and Samebase read them strictly.
  const decoded = Schema.decodeUnknownOption(SamebaseRun)(value, { onExcessProperty: "error" });
  if (Option.isNone(decoded)) return undefined;
  const old = decoded.value;
  const repository: DeploymentRunRepository =
    old.version === 2
      ? {
          provider: "github",
          serverUrl: GITHUB_SERVER_URL,
          id: old.repositoryId,
          ownerId: old.repositoryOwnerId,
          name: old.repositoryName,
        }
      : { provider: "github", serverUrl: GITHUB_SERVER_URL, name: old.repository };
  return {
    version: 1,
    recordedAt: old.recordedAt,
    stackFile: old.stackFile,
    repository,
    commit: old.headCommit,
    ref: `refs/heads/${old.branch}`,
    ...(old.pullRequest === null
      ? {}
      : {
          change: {
            id: String(old.pullRequest),
            url: `${GITHUB_SERVER_URL}/${repository.name}/pull/${old.pullRequest}`,
            headCommit: old.headCommit,
          },
        }),
    ci:
      old.source === "checkout"
        ? null
        : old.runUrl === null
          ? { system: "github-actions" }
          : { system: "github-actions", url: old.runUrl },
  };
};

/** A plain object that a record can be read from. */
const isObject = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

/**
 * The record of a stage output: under {@link DEPLOYMENT_RUN_KEY}, else an older record under
 * `samebase.run` in the same shape. Undefined for an output without a record that this reads.
 */
export const deploymentRunOf = (output: unknown): DeploymentRun | undefined => {
  if (!isObject(output)) return undefined;
  return (
    decodeDeploymentRun(output[DEPLOYMENT_RUN_KEY]) ?? decodeSamebaseRun(output[SAMEBASE_RUN_KEY])
  );
};

/** The keys of a stage output that hold a record, which are not part of the stack's own output. */
export const RUN_RECORD_KEYS: readonly string[] = [DEPLOYMENT_RUN_KEY, SAMEBASE_RUN_KEY];
