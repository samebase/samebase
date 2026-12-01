// The writer of the deployment run record (see DeploymentRun.ts). Alchemy state holds no time,
// author, commit, branch, or run (measured in the Samebase research of 2026-10-21), so the layer
// `withRunRecord` adds the record to each stage output under `__deployment_run__`. The record
// depends on no store: it comes from the GitHub Actions variables, else from git in the checkout
// that runs the stack and the GitHub API. It holds no secret, and the layer goes over any state
// layer. A value that the run cannot find is left out, and the record is still written. See
// https://github.com/samebase/samebase/blob/main/packages/alchemy-convex/docs/design/convex-state.md.
import { execFile } from "node:child_process";
import { readFile, realpath } from "node:fs/promises";
import { relative, sep } from "node:path";
import { promisify } from "node:util";
import { State, StateStoreError, type StateService } from "alchemy/State";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { encodePath } from "../github-state/git.ts";
import {
  DEPLOYMENT_RUN_KEY,
  deploymentRunOf,
  gitHubRepositoryIdOf,
  type DeploymentRun,
  type DeploymentRunCi,
  type DeploymentRunRepository,
} from "./DeploymentRun.ts";

/** The name of the stack file. Alchemy resolves `--config` against the working directory and does not expose it to a state layer, so the record assumes the default name. */
export const STACK_FILE_NAME = "alchemy.run.ts";

/** Where the run happens: the working directory of the stack and the process environment. */
export interface RunEnvironment {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

/** The part of the GitHub Actions event payload that the record reads. A push event has no `pull_request`. */
const EventPayload = Schema.Struct({
  pull_request: Schema.optionalKey(
    Schema.Struct({ number: Schema.Number, head: Schema.Struct({ sha: Schema.String }) }),
  ),
});

/** `owner/name` of an https, ssh, or scp-like git URL of github.com. */
const REMOTE_URL =
  /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([^/]+)\/([^/]+?)(?:\.git)?\/?$/;

const GITHUB_SERVER_URL = "https://github.com";
const GITHUB_API = "https://api.github.com";

const PositiveInt = Schema.Int.check(Schema.isGreaterThan(0));

/** The part of `GET /repos/{owner}/{repo}` that the record reads. */
const ApiRepository = Schema.Struct({
  id: PositiveInt,
  owner: Schema.Struct({ id: PositiveInt }),
  full_name: Schema.String,
});

const execFileAsync = promisify(execFile);

const now = Clock.currentTimeMillis.pipe(Effect.map((millis) => new Date(millis).toISOString()));

/** What the record of a run leaves out, each with why, for the one warning of the run. */
type Gaps = string[];

/** Notes that `what` is not known because of `why`, and gives undefined for it. */
const gap = (gaps: Gaps, what: string, why: string) => {
  gaps.push(`${what} (${why})`);
  return undefined;
};

/** The value of `effect`, or undefined with a gap when it fails. */
const orGap = <A>(gaps: Gaps, what: string, effect: Effect.Effect<A, string>) =>
  effect.pipe(Effect.catch((why) => Effect.sync(() => gap(gaps, what, why))));

const git = (cwd: string, args: readonly string[]) =>
  Effect.tryPromise({
    try: async () =>
      (await execFileAsync("git", ["-C", cwd, ...args], { encoding: "utf8" })).stdout.trim(),
    catch: (error) =>
      `git ${args.join(" ")} failed in ${cwd}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
  });

/** The stack file from the repository root: the working directory below the git top level, plus {@link STACK_FILE_NAME}. */
const stackFileOf = (cwd: string) =>
  Effect.gen(function* () {
    const top = yield* git(cwd, ["rev-parse", "--show-toplevel"]);
    // git prints the real path, and the working directory can hold a symlink, such as macOS /tmp.
    const [realTop, realCwd] = yield* Effect.tryPromise({
      try: () => Promise.all([realpath(top), realpath(cwd)]),
      catch: () => `${cwd} is gone`,
    });
    const directory = relative(realTop, realCwd)
      .split(sep)
      .filter((part) => part !== "");
    return [...directory, STACK_FILE_NAME].join("/");
  });

const variable = (env: RunEnvironment["env"], name: string) => {
  const value = env[name];
  return value === undefined || value === "" ? undefined : value;
};

const idVariable = (gaps: Gaps, env: RunEnvironment["env"], name: string, what: string) => {
  const value = variable(env, name);
  if (value === undefined) return gap(gaps, what, `${name} is not set`);
  return /^\d+$/.test(value) ? value : gap(gaps, what, `${name} is not digits: ${value}`);
};

const ciOf = (gaps: Gaps, env: RunEnvironment["env"]): DeploymentRunCi | null => {
  if (env["GITHUB_ACTIONS"] === "true") {
    const server = variable(env, "GITHUB_SERVER_URL");
    const repository = variable(env, "GITHUB_REPOSITORY");
    const runId = variable(env, "GITHUB_RUN_ID");
    const attempt = variable(env, "GITHUB_RUN_ATTEMPT");
    if (
      server === undefined ||
      repository === undefined ||
      runId === undefined ||
      attempt === undefined
    ) {
      const names = [
        "GITHUB_SERVER_URL",
        "GITHUB_REPOSITORY",
        "GITHUB_RUN_ID",
        "GITHUB_RUN_ATTEMPT",
      ];
      const unset = names.filter((name) => variable(env, name) === undefined);
      gap(gaps, "the CI run URL", `${unset.join(", ")} not set`);
      return { system: "github-actions" };
    }
    return {
      system: "github-actions",
      url: `${server}/${repository}/actions/runs/${runId}/attempts/${attempt}`,
    };
  }
  const ci = env["CI"];
  return ci === undefined || ["", "false", "0"].includes(ci) ? null : { system: "unknown" };
};

const readPayload = (path: string) =>
  Effect.tryPromise({
    try: () => readFile(path, "utf8"),
    catch: () => `GITHUB_EVENT_PATH ${path} cannot be read`,
  }).pipe(
    Effect.flatMap((text) =>
      Schema.decodeUnknownEffect(Schema.fromJsonString(EventPayload))(text).pipe(
        Effect.mapError(() => `GITHUB_EVENT_PATH ${path} is not an event payload`),
      ),
    ),
  );

const repositoryOfActions = (
  gaps: Gaps,
  env: RunEnvironment["env"],
): DeploymentRunRepository | undefined => {
  const serverUrl = variable(env, "GITHUB_SERVER_URL");
  const name = variable(env, "GITHUB_REPOSITORY");
  if (serverUrl === undefined || name === undefined) {
    return gap(gaps, "the repository", "GITHUB_SERVER_URL or GITHUB_REPOSITORY is not set");
  }
  const id = idVariable(gaps, env, "GITHUB_REPOSITORY_ID", "the repository id");
  const ownerId = idVariable(gaps, env, "GITHUB_REPOSITORY_OWNER_ID", "the owner id");
  return {
    provider: "github",
    serverUrl,
    ...(id === undefined ? {} : { id }),
    ...(ownerId === undefined ? {} : { ownerId }),
    name,
  };
};

const fromGitHubActions = (where: RunEnvironment, gaps: Gaps) =>
  Effect.gen(function* () {
    const { cwd, env } = where;
    const stackFile = yield* orGap(gaps, "the stack file", stackFileOf(cwd));
    const repository = repositoryOfActions(gaps, env);
    const sha = variable(env, "GITHUB_SHA");
    const commit = yield* git(cwd, ["rev-parse", "HEAD"]).pipe(
      Effect.catch((why) =>
        Effect.sync(() => sha ?? gap(gaps, "the commit", `${why}, and GITHUB_SHA is not set`)),
      ),
    );
    const headRef = variable(env, "GITHUB_HEAD_REF");
    const ref =
      headRef === undefined
        ? (variable(env, "GITHUB_REF") ?? gap(gaps, "the ref", "GITHUB_REF is not set"))
        : `refs/heads/${headRef}`;
    const eventPath = variable(env, "GITHUB_EVENT_PATH");
    const payload =
      eventPath === undefined
        ? undefined
        : yield* orGap(gaps, "the pull request and its head commit", readPayload(eventPath));
    const pullRequest = payload?.pull_request;
    const mergeRef = /^refs\/pull\/(\d+)\/merge$/.exec(env["GITHUB_REF"] ?? "");
    const number = pullRequest?.number ?? mergeRef?.[1];
    const record: DeploymentRun = {
      version: 1,
      recordedAt: yield* now,
      ...(stackFile === undefined ? {} : { stackFile }),
      ...(repository === undefined ? {} : { repository }),
      ...(commit === undefined ? {} : { commit }),
      ...(ref === undefined ? {} : { ref }),
      ...(number === undefined
        ? {}
        : {
            change: {
              id: String(number),
              ...(repository === undefined
                ? {}
                : { url: `${repository.serverUrl}/${repository.name}/pull/${number}` }),
              ...(pullRequest === undefined ? {} : { headCommit: pullRequest.head.sha }),
            },
          }),
      ci: ciOf(gaps, env),
    };
    return record;
  });

/** GITHUB_TOKEN, else GH_TOKEN, else the token of the GitHub CLI login, else none. */
const tokenOf = (env: RunEnvironment["env"]) => {
  const fromEnv = env["GITHUB_TOKEN"] || env["GH_TOKEN"];
  return fromEnv
    ? Effect.succeed(fromEnv)
    : Effect.promise(async () => {
        try {
          const { stdout } = await execFileAsync(
            "gh",
            ["auth", "token", "--hostname", "github.com"],
            { encoding: "utf8", timeout: 5000 },
          );
          return stdout.trim() || undefined;
        } catch {
          return undefined;
        }
      });
};

/** The repository of `owner/name` from the GitHub API, which follows a rename to the current name. */
const lookUpRepository = (env: RunEnvironment["env"], fullName: string) =>
  Effect.gen(function* () {
    const token = yield* tokenOf(env);
    const path = `/repos/${encodePath(fullName)}`;
    const failure = (what: string) => `GitHub GET ${path} ${what}`;
    const response = yield* Effect.tryPromise({
      try: () =>
        fetch(`${GITHUB_API}${path}`, {
          headers: {
            accept: "application/vnd.github+json",
            "x-github-api-version": "2022-11-28",
            "user-agent": "samebase-alchemy-kit",
            ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
          },
          signal: AbortSignal.timeout(10_000),
        }),
      catch: (error) =>
        failure(`failed: ${error instanceof Error ? error.message : String(error)}`),
    });
    if (!response.ok) {
      const hint = [401, 403, 404].includes(response.status)
        ? "; set GITHUB_TOKEN or run `gh auth login` for a private repository"
        : "";
      return yield* Effect.fail(failure(`answered ${response.status}${hint}`));
    }
    const body = yield* Effect.tryPromise({
      try: (): Promise<unknown> => response.json(),
      catch: () => failure(`answered ${response.status} with no JSON`),
    });
    return yield* Schema.decodeUnknownEffect(ApiRepository)(body).pipe(
      Effect.mapError(() => failure("gave no repository id, owner id, and full name")),
    );
  });

const repositoryOfCheckout = (where: RunEnvironment, gaps: Gaps) =>
  Effect.gen(function* () {
    const origin = yield* orGap(
      gaps,
      "the repository",
      git(where.cwd, ["remote", "get-url", "origin"]),
    );
    if (origin === undefined) return undefined;
    const match = REMOTE_URL.exec(origin);
    // The URL itself is not logged: it can hold a token.
    if (match === null)
      return gap(gaps, "the repository", "the origin remote is not on github.com");
    const remoteName = `${match[1]}/${match[2]}`;
    const found = yield* orGap(gaps, "the repository ids", lookUpRepository(where.env, remoteName));
    const repository: DeploymentRunRepository =
      found === undefined
        ? { provider: "github", serverUrl: GITHUB_SERVER_URL, name: remoteName }
        : {
            provider: "github",
            serverUrl: GITHUB_SERVER_URL,
            id: String(found.id),
            ownerId: String(found.owner.id),
            name: found.full_name,
          };
    return repository;
  });

const fromCheckout = (where: RunEnvironment, gaps: Gaps) =>
  Effect.gen(function* () {
    const { cwd } = where;
    const stackFile = yield* orGap(gaps, "the stack file", stackFileOf(cwd));
    const repository = yield* repositoryOfCheckout(where, gaps);
    const commit = yield* orGap(gaps, "the commit", git(cwd, ["rev-parse", "HEAD"]));
    // symbolic-ref fails on a detached HEAD, which has no ref; outside git the commit says why.
    const ref = yield* orGap(
      gaps,
      "the ref",
      git(cwd, ["symbolic-ref", "-q", "HEAD"]).pipe(
        Effect.mapError((why) => (commit === undefined ? why : "HEAD is detached")),
      ),
    );
    const record: DeploymentRun = {
      version: 1,
      recordedAt: yield* now,
      ...(stackFile === undefined ? {} : { stackFile }),
      ...(repository === undefined ? {} : { repository }),
      ...(commit === undefined ? {} : { commit }),
      ...(ref === undefined ? {} : { ref }),
      ci: ciOf(gaps, where.env),
    };
    return record;
  });

/**
 * The record of this run: from the GitHub Actions variables and the event payload when
 * GITHUB_ACTIONS is `true`, else from git in `cwd` and, for a github.com `origin` remote, from the
 * GitHub API. A value that cannot be found is left out, and one warning names each such value and
 * why; nothing is guessed. With nothing found the record still holds `recordedAt` and `ci`.
 */
export const runRecord = (where: RunEnvironment): Effect.Effect<DeploymentRun> =>
  Effect.gen(function* () {
    const gaps: Gaps = [];
    const record =
      where.env["GITHUB_ACTIONS"] === "true"
        ? yield* fromGitHubActions(where, gaps)
        : yield* fromCheckout(where, gaps);
    if (gaps.length > 0) {
      yield* Effect.logWarning(
        `The run record of the stage outputs leaves out what this run cannot find: ${gaps.join("; ")}.`,
      );
    }
    return record;
  });

/** A plain object, which a spread keeps whole. A Date, a Duration, or a Redacted value is an object too, and a spread loses it. */
// eslint-disable-next-line samebase/no-hand-written-type-predicate -- This published package depends on no app package; the body checks the prototype.
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

/**
 * The output document of a stage: the stack's output plus the record under
 * {@link DEPLOYMENT_RUN_KEY}, or undefined for an output with no place for the
 * key: a string, an array, null, or an object that is not plain, such as a
 * Date. A value that the stack itself put under the key stays.
 */
export const outputWithRunRecord = (output: unknown, record: DeploymentRun): object | undefined =>
  isPlainObject(output)
    ? DEPLOYMENT_RUN_KEY in output
      ? output
      : { ...output, [DEPLOYMENT_RUN_KEY]: record }
    : undefined;

/**
 * The stack that this run must keep using, such as after a rename of its repository: another stack
 * than `stack` whose `prod` output has a record of the same github.com repository id and
 * `stackFile` as `run`. Undefined when there is none, and when `run` has no github.com repository
 * id or no stack file.
 */
export const renamedStack = (
  stack: string,
  run: DeploymentRun,
  others: ReadonlyArray<{ readonly stack: string; readonly prodOutput: unknown }>,
) => {
  const repositoryId = gitHubRepositoryIdOf(run);
  if (repositoryId === undefined || run.stackFile === undefined) return undefined;
  for (const other of others) {
    const record = deploymentRunOf(other.prodOutput);
    if (record === undefined) continue;
    if (
      other.stack !== stack &&
      gitHubRepositoryIdOf(record) === repositoryId &&
      record.stackFile === run.stackFile
    ) {
      return other.stack;
    }
  }
  return undefined;
};

/**
 * The state of `inner`, with the record of this run in each stage output that it writes, under
 * {@link DEPLOYMENT_RUN_KEY}: `state: withRunRecord(Convex.state())`, or the same over another state
 * layer, such as the Cloudflare state store of Alchemy. Every other call goes to `inner` as it is.
 *
 * The record is derived once, when the first output write or the first check of a new stack needs
 * it, and `recordedAt` is the time of the output write. Every output is written with a record: a
 * checkout that gives only part of it, such as a tarball without git, a checkout without a
 * github.com `origin`, a detached HEAD, or a failed GitHub API request, leaves the rest out, and the
 * log says what and why. The engine writes the output only after a full successful apply, so the
 * record names the last full successful deploy of the stage.
 *
 * A run whose record has a github.com repository id and a stack file stops at the first `list` of a
 * new stack when {@link renamedStack} finds another stack of the same repository and stack file.
 * The stop needs a store whose `listStacks` and `listStages` give full stack names and only real
 * stages, as the Convex store does; over another store it can miss the other stack, and the run
 * goes on.
 */
export const withRunRecord = <E, R>(inner: Layer.Layer<State, E, R>): Layer.Layer<State, E, R> =>
  Layer.effect(
    State,
    Effect.gen(function* () {
      const open = yield* State;
      return yield* Effect.cached(
        Effect.gen(function* () {
          const service = yield* open;
          const run = yield* Effect.cached(
            runRecord({ cwd: process.cwd(), env: { ...process.env } }),
          );
          const documentOf = (request: { stack: string; stage: string; value: unknown }) =>
            Effect.gen(function* () {
              const record = yield* run;
              const document = outputWithRunRecord(request.value, {
                ...record,
                recordedAt: yield* now,
              });
              if (document !== undefined) return document;
              yield* Effect.logWarning(
                `The output of ${request.stack}/${request.stage} is not a plain object, so it carries no run record.`,
              );
              return request.value;
            });
          const renameCheck = (stack: string) =>
            Effect.gen(function* () {
              if ((yield* service.listStages(stack)).length > 0) return;
              const current = yield* run;
              const { stackFile } = current;
              if (gitHubRepositoryIdOf(current) === undefined || stackFile === undefined) return;
              // `sort` of the fresh filtered array, not `toSorted`: stack files type-check this
              // source with the ES2022 lib.
              const stacks = (yield* service.listStacks())
                .filter((other) => other !== stack)
                .sort();
              const others = yield* Effect.forEach(
                stacks,
                (other) =>
                  service.getOutput({ stack: other, stage: "prod" }).pipe(
                    // An output that cannot be read, such as one sealed with another key, is no record.
                    Effect.catch(() => Effect.succeed(undefined)),
                    Effect.map((prodOutput) => ({ stack: other, prodOutput })),
                  ),
                { concurrency: 8 },
              );
              const found = renamedStack(stack, current, others);
              if (found === undefined) return;
              return yield* Effect.fail(
                new StateStoreError({
                  message: `The stack of this repository for ${stackFile} is "${found}". This run would start a new stack "${stack}": write "${found}" as the stack name in ${stackFile}.`,
                }),
              );
            });
          const verdicts = new Map<string, Effect.Effect<void, StateStoreError>>();
          // One synchronous step, so parallel lists of a stack share one check.
          const verdictOf = (stack: string, empty: boolean) => {
            const known = verdicts.get(stack);
            if (known !== undefined) return known;
            const verdict = empty ? Effect.runSync(Effect.cached(renameCheck(stack))) : Effect.void;
            verdicts.set(stack, verdict);
            return verdict;
          };
          const wrapped: StateService = {
            ...service,
            // Plan, deploy and destroy list the stack they work on before any provider call; a stack read through a reference uses get and getOutput.
            list: (request) =>
              service
                .list(request)
                .pipe(Effect.tap((fqns) => verdictOf(request.stack, fqns.length === 0))),
            setOutput: (request) =>
              documentOf(request).pipe(
                Effect.flatMap((value) =>
                  service.setOutput({ stack: request.stack, stage: request.stage, value }),
                ),
              ),
          };
          return wrapped;
        }),
      );
    }),
  ).pipe(Layer.provide(inner));
