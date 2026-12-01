import { describe, expect, it } from "vitest";
import { deploymentRunOf } from "../../src/run-record/DeploymentRun.ts";

const COMMIT = "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c";
const RUN_URL = "https://github.com/acme/web/actions/runs/19876543210/attempts/1";

const v2 = {
  version: 2,
  repositoryId: "1021726325",
  repositoryOwnerId: "285392744",
  repositoryName: "acme/web",
  stackFile: "apps/web/alchemy.run.ts",
  branch: "feature/upload",
  pullRequest: 42,
  headCommit: COMMIT,
  runUrl: RUN_URL,
  source: "github-actions",
  recordedAt: "2026-12-01T10:15:42.120Z",
};

const fresh = {
  version: 1,
  recordedAt: "2026-12-01T10:15:42.120Z",
  stackFile: "apps/web/alchemy.run.ts",
  repository: {
    provider: "github",
    serverUrl: "https://github.com",
    id: "1021726325",
    ownerId: "285392744",
    name: "acme/web",
  },
  commit: COMMIT,
  ref: "refs/heads/feature/upload",
  change: { id: "42", url: "https://github.com/acme/web/pull/42", headCommit: COMMIT },
  ci: { system: "github-actions", url: RUN_URL },
};

describe("deploymentRunOf", () => {
  it("reads a record under __deployment_run__ and drops the fields it does not know", () => {
    const output = {
      url: "https://pr-42.example.com",
      __deployment_run__: {
        ...fresh,
        trigger: "push",
        repository: { ...fresh.repository, visibility: "private" },
        ci: { ...fresh.ci, attempt: 1 },
      },
    };
    expect(deploymentRunOf(output)).toEqual(fresh);
  });

  it("reads a record of a deploy run by hand, with only the required fields", () => {
    const record = { version: 1, recordedAt: fresh.recordedAt, ci: null };
    expect(deploymentRunOf({ __deployment_run__: record })).toEqual(record);
  });

  it("reads no record of another version or without ci", () => {
    expect(deploymentRunOf({ __deployment_run__: { ...fresh, version: 2 } })).toBeUndefined();
    const { ci: _, ...withoutCi } = fresh;
    expect(deploymentRunOf({ __deployment_run__: withoutCi })).toBeUndefined();
  });

  it("converts samebase.run version 2", () => {
    expect(deploymentRunOf({ "samebase.run": v2 })).toEqual(fresh);
  });

  it("converts samebase.run version 1, which has no repository ids", () => {
    const { repositoryId: _, repositoryOwnerId: __, repositoryName, ...rest } = v2;
    const v1 = { ...rest, version: 1, repository: repositoryName };
    expect(deploymentRunOf({ "samebase.run": v1 })).toEqual({
      ...fresh,
      repository: { provider: "github", serverUrl: "https://github.com", name: "acme/web" },
    });
  });

  it("converts a push from a checkout: no change and no CI", () => {
    const checkout = { ...v2, branch: "main", pullRequest: null, runUrl: null, source: "checkout" };
    const { change: _, ...withoutChange } = fresh;
    expect(deploymentRunOf({ "samebase.run": checkout })).toEqual({
      ...withoutChange,
      ref: "refs/heads/main",
      ci: null,
    });
  });

  it("gives a GitHub Actions run without a run URL no ci url", () => {
    expect(deploymentRunOf({ "samebase.run": { ...v2, runUrl: null } })?.ci).toEqual({
      system: "github-actions",
    });
  });

  it("prefers __deployment_run__ to samebase.run", () => {
    const record = { version: 1, recordedAt: "2026-12-02T00:00:00.000Z", ci: null };
    expect(deploymentRunOf({ "samebase.run": v2, __deployment_run__: record })).toEqual(record);
  });
});
