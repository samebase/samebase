// The run record from recorded environments: a pull_request event, a push, and a checkout made
// with the real git.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Logger from "effect/Logger";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import { inMemoryState, State, StateStoreError } from "alchemy/State";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEPLOYMENT_RUN_KEY,
  SAMEBASE_RUN_KEY,
  type DeploymentRun,
} from "../../src/run-record/DeploymentRun.ts";
import {
  outputWithRunRecord,
  renamedStack,
  runRecord,
  withRunRecord,
} from "../../src/run-record/RunRecord.ts";

const PULL_REQUEST_EVENT = fileURLToPath(
  new URL("./fixtures/pull_request_event.json", import.meta.url),
);
/** The head of pull request 19 in the recorded payload. */
const HEAD_SHA = "8af3c5b7932c528939cbc7aa0597b1fc36c8dc83";
const MERGE_SHA = "0f3d5e5a9c1b2d4e6f7a8b9c0d1e2f3a4b5c6d7e";
const RECORDED_AT = "2026-10-21T10:00:00.000Z";

let dir = "";
/** A checkout with one commit and an origin remote, in its real path. */
let checkout = "";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: "pipe" }).trim();

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "alchemy-kit-run-record-")));
  checkout = join(dir, "checkout");
  mkdirSync(join(checkout, "apps", "site"), { recursive: true });
  git(checkout, "init", "--quiet", "--initial-branch=main");
  git(checkout, "config", "user.email", "test@example.com");
  git(checkout, "config", "user.name", "Test");
  git(checkout, "config", "commit.gpgsign", "false");
  writeFileSync(join(checkout, "apps", "site", "alchemy.run.ts"), "export default 1;\n");
  git(checkout, "add", ".");
  git(checkout, "commit", "--quiet", "--message", "stack");
  git(checkout, "remote", "add", "origin", "git@github.com:octo-org/shop.git");
  stubGitHub(200, { id: 4242, owner: { id: 9100 }, full_name: "octo-org/store" });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

/** The GitHub API answers every request with `status` and `body`. GitHub redirects a renamed repository, so the name in the body can differ. */
const stubGitHub = (status: number, body: unknown) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

/** A checkout with a token, so the GitHub CLI is not asked for one. */
const laptop = { GITHUB_TOKEN: "test-token" };

const actions = {
  GITHUB_ACTIONS: "true",
  GITHUB_REPOSITORY: "samebase/tmp-run-record",
  GITHUB_REPOSITORY_ID: "700100200",
  GITHUB_REPOSITORY_OWNER_ID: "9100200",
  GITHUB_SHA: MERGE_SHA,
  GITHUB_SERVER_URL: "https://github.com",
  GITHUB_RUN_ID: "12345678901",
  GITHUB_RUN_ATTEMPT: "2",
};

/** The record at {@link RECORDED_AT} of the test clock, and the warnings of its derivation. */
const recordOf = async (cwd: string, env: Record<string, string | undefined>) => {
  const warnings: string[] = [];
  const logger = Logger.make(({ logLevel, message }) => {
    if (logLevel === "Warn") warnings.push(String(message));
  });
  const record = await Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse(RECORDED_AT));
    return yield* runRecord({ cwd, env });
  }).pipe(
    Effect.provide(TestClock.layer()),
    Effect.provide(Logger.layer([logger])),
    Effect.runPromise,
  );
  return { record, warnings };
};

const headOf = (cwd: string) => git(cwd, "rev-parse", "HEAD");

describe("runRecord on GitHub Actions", () => {
  it("records a pull_request event from the variables, the event payload, and git", async () => {
    const { record, warnings } = await recordOf(join(checkout, "apps", "site"), {
      ...actions,
      GITHUB_REF: "refs/pull/19/merge",
      GITHUB_HEAD_REF: "team-token",
      GITHUB_EVENT_PATH: PULL_REQUEST_EVENT,
    });
    expect(record).toEqual({
      version: 1,
      recordedAt: RECORDED_AT,
      stackFile: "apps/site/alchemy.run.ts",
      repository: {
        provider: "github",
        serverUrl: "https://github.com",
        id: "700100200",
        ownerId: "9100200",
        name: "samebase/tmp-run-record",
      },
      commit: headOf(checkout),
      ref: "refs/heads/team-token",
      change: {
        id: "19",
        url: "https://github.com/samebase/tmp-run-record/pull/19",
        headCommit: HEAD_SHA,
      },
      ci: {
        system: "github-actions",
        url: "https://github.com/samebase/tmp-run-record/actions/runs/12345678901/attempts/2",
      },
    } satisfies DeploymentRun);
    expect(warnings).toEqual([]);
  });

  it("records a push: the pushed ref and no change", async () => {
    const payload = join(dir, "push.json");
    writeFileSync(payload, JSON.stringify({ ref: "refs/heads/main", after: MERGE_SHA }));
    const { record } = await recordOf(checkout, {
      ...actions,
      GITHUB_REF: "refs/heads/main",
      GITHUB_HEAD_REF: "",
      GITHUB_EVENT_PATH: payload,
    });
    expect(record).toMatchObject({ stackFile: "alchemy.run.ts", ref: "refs/heads/main" });
    expect(record).not.toHaveProperty("change");
  });

  it("takes the pull request from GITHUB_REF without a payload, and the commit from GITHUB_SHA without git", async () => {
    const { record } = await recordOf(dir, {
      ...actions,
      GITHUB_REF: "refs/pull/7/merge",
      GITHUB_HEAD_REF: "feature",
    });
    expect(record).toMatchObject({
      commit: MERGE_SHA,
      ref: "refs/heads/feature",
      change: { id: "7", url: "https://github.com/samebase/tmp-run-record/pull/7" },
    });
    expect(record.change).not.toHaveProperty("headCommit");
    expect(record).not.toHaveProperty("stackFile");
  });

  it("records a GitHub Enterprise server with its own URLs", async () => {
    const { record } = await recordOf(checkout, {
      ...actions,
      GITHUB_SERVER_URL: "https://ghe.example.com",
      GITHUB_REF: "refs/pull/19/merge",
      GITHUB_HEAD_REF: "team-token",
      GITHUB_EVENT_PATH: PULL_REQUEST_EVENT,
    });
    expect(record).toMatchObject({
      repository: { serverUrl: "https://ghe.example.com", id: "700100200" },
      change: { url: "https://ghe.example.com/samebase/tmp-run-record/pull/19" },
      ci: {
        url: "https://ghe.example.com/samebase/tmp-run-record/actions/runs/12345678901/attempts/2",
      },
    });
  });

  it("leaves out what is missing, writes the rest, and warns once with why", async () => {
    const { GITHUB_REPOSITORY_ID: _unset, GITHUB_RUN_ID: _noRun, ...rest } = actions;
    const { record, warnings } = await recordOf(checkout, {
      ...rest,
      GITHUB_REPOSITORY_OWNER_ID: "octo-org",
      GITHUB_REF: "refs/heads/main",
      GITHUB_EVENT_PATH: join(dir, "absent"),
    });
    expect(record).toMatchObject({
      repository: { provider: "github", name: "samebase/tmp-run-record" },
      ref: "refs/heads/main",
      ci: { system: "github-actions" },
    });
    expect(record.repository).not.toHaveProperty("id");
    expect(record.repository).not.toHaveProperty("ownerId");
    expect(record.ci).not.toHaveProperty("url");
    expect(warnings).toHaveLength(1);
    for (const why of [
      "GITHUB_REPOSITORY_ID is not set",
      "GITHUB_REPOSITORY_OWNER_ID is not digits",
      "cannot be read",
      "GITHUB_RUN_ID not set",
    ]) {
      expect(warnings[0]).toContain(why);
    }
  });
});

describe("runRecord outside GitHub Actions", () => {
  it("records a checkout from git and the current name and ids from the GitHub API", async () => {
    const fetch = stubGitHub(200, { id: 4242, owner: { id: 9100 }, full_name: "octo-org/store" });
    const { record, warnings } = await recordOf(join(checkout, "apps", "site"), laptop);
    expect(fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/octo-org/shop",
      expect.objectContaining({
        headers: expect.objectContaining({ authorization: "Bearer test-token" }),
      }),
    );
    expect(record).toEqual({
      version: 1,
      recordedAt: RECORDED_AT,
      stackFile: "apps/site/alchemy.run.ts",
      repository: {
        provider: "github",
        serverUrl: "https://github.com",
        id: "4242",
        ownerId: "9100",
        name: "octo-org/store",
      },
      commit: headOf(checkout),
      ref: "refs/heads/main",
      ci: null,
    } satisfies DeploymentRun);
    expect(warnings).toEqual([]);
  });

  it("reads the https, ssh, and scp forms of a github.com origin URL", async () => {
    const fetch = stubGitHub(200, { id: 4242, owner: { id: 9100 }, full_name: "octo-org/shop" });
    for (const url of [
      "https://github.com/octo-org/shop.git",
      "https://github.com/octo-org/shop",
      "ssh://git@github.com/octo-org/shop.git",
      "git@github.com:octo-org/shop.git",
    ]) {
      git(checkout, "remote", "set-url", "origin", url);
      await recordOf(checkout, laptop);
      expect(fetch).toHaveBeenLastCalledWith(
        "https://api.github.com/repos/octo-org/shop",
        expect.anything(),
      );
    }
  });

  it("takes the name from the remote without ids when the GitHub API does not answer, and keeps the token out of the log", async () => {
    stubGitHub(404, { message: "Not Found" });
    const { record, warnings } = await recordOf(checkout, laptop);
    expect(record.repository).toEqual({
      provider: "github",
      serverUrl: "https://github.com",
      name: "octo-org/shop",
    });
    expect(record).toMatchObject({ commit: headOf(checkout), ref: "refs/heads/main" });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("GitHub GET /repos/octo-org/shop answered 404");
    expect(warnings[0]).toContain("gh auth login");
    expect(warnings[0]).not.toContain("test-token");
  });

  it("has no ref on a detached HEAD", async () => {
    git(checkout, "checkout", "--quiet", "--detach");
    const { record, warnings } = await recordOf(checkout, laptop);
    expect(record).toMatchObject({ commit: headOf(checkout), repository: { id: "4242" } });
    expect(record).not.toHaveProperty("ref");
    expect(warnings[0]).toContain("the ref (HEAD is detached)");
  });

  it("has no repository for a remote off github.com, or none, and asks no API", async () => {
    const fetch = stubGitHub(500, {});
    git(
      checkout,
      "remote",
      "set-url",
      "origin",
      "https://user:secret@gitlab.com/octo-org/shop.git",
    );
    const other = await recordOf(checkout, laptop);
    expect(other.record).toMatchObject({ commit: headOf(checkout), ref: "refs/heads/main" });
    expect(other.record).not.toHaveProperty("repository");
    expect(other.warnings[0]).not.toContain("secret");
    git(checkout, "remote", "remove", "origin");
    expect((await recordOf(checkout, laptop)).record).not.toHaveProperty("repository");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("records an unknown CI from CI, and still writes a record outside git", async () => {
    const unknown = { system: "unknown" };
    const cases: ReadonlyArray<{ CI: string; ci: DeploymentRun["ci"] }> = [
      { CI: "true", ci: unknown },
      { CI: "1", ci: unknown },
      { CI: "false", ci: null },
      { CI: "0", ci: null },
      { CI: "", ci: null },
    ];
    for (const { CI, ci } of cases) {
      expect((await recordOf(checkout, { ...laptop, CI })).record.ci).toEqual(ci);
    }
    const { record, warnings } = await recordOf(dir, { CI: "true" });
    expect(record).toEqual({ version: 1, recordedAt: RECORDED_AT, ci: { system: "unknown" } });
    expect(warnings).toHaveLength(1);
  });
});

describe("outputWithRunRecord", () => {
  const record: DeploymentRun = { version: 1, recordedAt: RECORDED_AT, commit: HEAD_SHA, ci: null };

  it("adds the record to an object output and keeps the stack's own keys", () => {
    expect(outputWithRunRecord({ url: "https://app.convex.site" }, record)).toEqual({
      url: "https://app.convex.site",
      [DEPLOYMENT_RUN_KEY]: record,
    });
  });

  it("keeps a value that the stack put under the key", () => {
    const own = { url: "u", [DEPLOYMENT_RUN_KEY]: { mine: true } };
    expect(outputWithRunRecord(own, record)).toBe(own);
  });

  it("has no document for an output that is not a plain object", () => {
    expect(outputWithRunRecord("https://app.convex.site", record)).toBeUndefined();
    expect(outputWithRunRecord(["a"], record)).toBeUndefined();
    expect(outputWithRunRecord(null, record)).toBeUndefined();
    // A spread would keep only the enumerable own keys of these.
    expect(outputWithRunRecord(new Date(0), record)).toBeUndefined();
    expect(outputWithRunRecord(Redacted.make("secret"), record)).toBeUndefined();
    expect(outputWithRunRecord(Object.create(null), record)).toEqual({
      [DEPLOYMENT_RUN_KEY]: record,
    });
  });
});

describe("renamedStack", () => {
  const github = { provider: "github", serverUrl: "https://github.com", name: "octo-org/shop" };
  const run: DeploymentRun = {
    version: 1,
    recordedAt: RECORDED_AT,
    stackFile: "alchemy.run.ts",
    repository: { ...github, name: "octo-org/store", id: "4242" },
    ci: null,
  };

  it("names the other stack only for a record of the same repository id and stack file", () => {
    const old = {
      branch: "main",
      pullRequest: null,
      headCommit: HEAD_SHA,
      runUrl: null,
      source: "checkout",
      recordedAt: RECORDED_AT,
    };
    const v2 = { ...old, version: 2, repositoryOwnerId: "9100", repositoryName: "octo-org/shop" };
    const fresh = { version: 1, recordedAt: RECORDED_AT, ci: null };
    const records = {
      "old, same id": { [SAMEBASE_RUN_KEY]: { ...v2, repositoryId: "4242" } },
      "old, another id": { [SAMEBASE_RUN_KEY]: { ...v2, repositoryId: "5151" } },
      "old version 1": { [SAMEBASE_RUN_KEY]: { ...old, version: 1, repository: "octo-org/shop" } },
      "same id": { [DEPLOYMENT_RUN_KEY]: { ...fresh, repository: { ...github, id: "4242" } } },
      "same id on another server": {
        [DEPLOYMENT_RUN_KEY]: {
          ...fresh,
          repository: { ...github, serverUrl: "https://ghe.example.com", id: "4242" },
        },
      },
      "no id": { [DEPLOYMENT_RUN_KEY]: { ...fresh, repository: github } },
      "no record": {},
    };
    const blocking = [];
    for (const [kind, keyed] of Object.entries(records)) {
      for (const stackFile of ["alchemy.run.ts", "apps/site/alchemy.run.ts"]) {
        const prodOutput = Object.fromEntries(
          Object.entries(keyed).map(([key, record]) => [key, { ...record, stackFile }]),
        );
        const found = renamedStack("octo-org/store", run, [
          { stack: "octo-org/shop", prodOutput: { url: "u", ...prodOutput } },
        ]);
        if (found !== undefined) blocking.push({ kind, stackFile, found });
      }
    }
    expect(blocking).toEqual([
      { kind: "old, same id", stackFile: "alchemy.run.ts", found: "octo-org/shop" },
      { kind: "same id", stackFile: "alchemy.run.ts", found: "octo-org/shop" },
    ]);
  });

  it("names none for a run without a github.com repository id or a stack file", () => {
    const others = [
      {
        stack: "octo-org/shop",
        prodOutput: {
          [DEPLOYMENT_RUN_KEY]: {
            version: 1,
            recordedAt: RECORDED_AT,
            stackFile: "alchemy.run.ts",
            repository: { ...github, id: "4242" },
            ci: null,
          },
        },
      },
    ];
    expect(renamedStack("octo-org/store", run, others)).toBe("octo-org/shop");
    const { stackFile: _unset, ...noStackFile } = run;
    for (const partial of [
      { ...run, repository: github },
      { ...run, repository: { ...github, serverUrl: "https://ghe.example.com", id: "4242" } },
      noStackFile,
    ]) {
      expect(renamedStack("octo-org/store", partial, others)).toBeUndefined();
    }
  });
});

describe("withRunRecord", () => {
  /**
   * The state of `withRunRecord` over an in-memory state with `stacks` and `outputs`, first used in
   * `cwd` with `env`, by default by hand outside CI.
   */
  const open = async (
    cwd: string,
    env: Record<string, string> = {},
    stacks: Parameters<typeof inMemoryState>[0] = {},
    outputs: Parameters<typeof inMemoryState>[1] = {},
  ) => {
    // CI sets these.
    vi.stubEnv("GITHUB_ACTIONS", "");
    vi.stubEnv("CI", "");
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const before = process.cwd();
    process.chdir(cwd);
    try {
      return await Effect.gen(function* () {
        return yield* yield* State;
      }).pipe(Effect.provide(withRunRecord(inMemoryState(stacks, outputs))), Effect.runPromise);
    } finally {
      process.chdir(before);
      vi.unstubAllEnvs();
    }
  };
  const stage = { stack: "samebase/tmp-run-record/apps/site", stage: "main" };
  const isoTime = expect.stringMatching(/^2\d{3}-\d\d-\d\dT.*Z$/);

  it("adds the record of the run to each output, and passes every other call to the state", async () => {
    const fetch = stubGitHub(200, { id: 4242, owner: { id: 9100 }, full_name: "octo-org/store" });
    const state = await open(join(checkout, "apps", "site"), laptop);
    expect(state.id).toBe("inmemory");
    // The GitHub API is asked once, at the first output write.
    expect(fetch).not.toHaveBeenCalled();
    const stored = await Effect.runPromise(state.setOutput({ ...stage, value: { url: "u" } }));
    expect(stored).toEqual({
      url: "u",
      [DEPLOYMENT_RUN_KEY]: {
        version: 1,
        recordedAt: isoTime,
        stackFile: "apps/site/alchemy.run.ts",
        repository: {
          provider: "github",
          serverUrl: "https://github.com",
          id: "4242",
          ownerId: "9100",
          name: "octo-org/store",
        },
        commit: headOf(checkout),
        ref: "refs/heads/main",
        ci: null,
      },
    });
    expect(await Effect.runPromise(state.getOutput(stage))).toEqual(stored);
    // An output with no place for the key is stored as it is.
    expect(await Effect.runPromise(state.setOutput({ ...stage, value: "u" }))).toBe("u");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("writes a record with only the time when the run finds nothing else", async () => {
    const state = await open(dir);
    expect(await Effect.runPromise(state.setOutput({ ...stage, value: { url: "u" } }))).toEqual({
      url: "u",
      [DEPLOYMENT_RUN_KEY]: { version: 1, recordedAt: isoTime, ci: null },
    });
  });

  describe("after a rename of the repository", () => {
    const renamedRun = {
      ...actions,
      GITHUB_REPOSITORY: "octo-org/store",
      GITHUB_REPOSITORY_ID: "4242",
      GITHUB_REF: "refs/heads/main",
      GITHUB_HEAD_REF: "",
      GITHUB_EVENT_PATH: "",
    };
    const oldProd = () => ({
      "octo-org/shop": {
        prod: {
          url: "u",
          [DEPLOYMENT_RUN_KEY]: {
            version: 1,
            recordedAt: RECORDED_AT,
            stackFile: "apps/site/alchemy.run.ts",
            repository: {
              provider: "github",
              serverUrl: "https://github.com",
              id: "4242",
              name: "octo-org/shop",
            },
            ci: null,
          },
        },
      },
    });

    it("stops the first deploy of a stack under the new name", async () => {
      const state = await open(
        join(checkout, "apps", "site"),
        renamedRun,
        { "octo-org/shop": { prod: {} } },
        oldProd(),
      );
      const exit = await Effect.runPromiseExit(
        state.list({ stack: "octo-org/store", stage: "prod" }),
      );
      expect(exit).toEqual(
        Exit.fail(
          new StateStoreError({
            message:
              'The stack of this repository for apps/site/alchemy.run.ts is "octo-org/shop". This run would start a new stack "octo-org/store": write "octo-org/shop" as the stack name in apps/site/alchemy.run.ts.',
          }),
        ),
      );
    });

    it("passes a stack that has a stage, and a run without a repository id", async () => {
      const withStage = await open(
        join(checkout, "apps", "site"),
        renamedRun,
        { "octo-org/shop": { prod: {} }, "octo-org/store": { prod: {} } },
        oldProd(),
      );
      expect(
        await Effect.runPromise(withStage.list({ stack: "octo-org/store", stage: "pr-1" })),
      ).toEqual([]);
      const { GITHUB_REPOSITORY_ID: _unset, ...withoutId } = renamedRun;
      const noId = await open(
        join(checkout, "apps", "site"),
        withoutId,
        { "octo-org/shop": { prod: {} } },
        oldProd(),
      );
      expect(
        await Effect.runPromise(noId.list({ stack: "octo-org/store", stage: "prod" })),
      ).toEqual([]);
    });
  });
});
