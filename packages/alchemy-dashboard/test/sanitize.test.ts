import { describe, expect, it } from "vite-plus/test";
import { FIXTURE_SECRETS, FIXTURE_STACKS, type FixtureStage } from "../dev/fixtures.ts";
import { MOCK_TOKEN, mockStateStore } from "../dev/mockStateStore.ts";
import { handleApiRequest } from "../src/router.ts";
import { parseWithoutSecretValues, safeUrl } from "../src/sanitize.ts";
import { StageAnswer, type StagePayload } from "../src/schema.ts";
import { stateStoreClient } from "../src/stateStore.ts";
import * as Schema from "effect/Schema";

const decodeStage = Schema.decodeUnknownSync(StageAnswer);

/** The text of `GET /api/stage` over `stacks`, as the browser receives it. */
async function stageText(
  stack: string,
  stage: string,
  stacks: Readonly<Record<string, Readonly<Record<string, FixtureStage>>>> = FIXTURE_STACKS,
) {
  const response = await handleApiRequest(
    new Request(
      `https://dashboard.example/api/stage?stack=${encodeURIComponent(stack)}&stage=${encodeURIComponent(stage)}`,
    ),
    stateStoreClient({ fetch: mockStateStore(stacks), token: async () => MOCK_TOKEN }),
  );
  expect(response.status).toBe(200);
  return response.text();
}

/** The payload of a stage that fits in one request. */
async function payloadOf(stack: string, stage: string): Promise<StagePayload> {
  const answer = decodeStage(JSON.parse(await stageText(stack, stage)));
  if (!answer.complete) {
    throw new Error(`${stack} ${stage} needs more than one request`);
  }
  return answer;
}

describe("parseWithoutSecretValues", () => {
  it("replaces each marked secret value, also nested ones", () => {
    expect(
      parseWithoutSecretValues(
        JSON.stringify({
          a: { __redacted__: "one" },
          b: [{ "@alchemy/Secret": { inner: "two" } }],
          c: { d: { __redacted__: { __redacted__: "three" } } },
          plain: "kept",
        }),
      ),
    ).toEqual({ a: "__redacted__", b: ["__redacted__"], c: { d: "__redacted__" }, plain: "kept" });
  });
});

describe("safeUrl", () => {
  it("keeps an http or https URL without a query, fragment or credentials", () => {
    expect(safeUrl("https://api.acme.dev")).toBe("https://api.acme.dev");
    expect(safeUrl("https://api.acme.dev/v1/")).toBe("https://api.acme.dev/v1/");
    for (const value of [
      "https://hooks.acme.dev/in?token=abc",
      "https://app.example.com/a?token=secret",
      "https://app.example.com/a#token=secret",
      "https://app.example.com/a?",
      "https://app.example.com/a#",
      "https://user:pass@acme.dev/",
      "https://user@acme.dev/",
      "javascript:alert(1)",
      "ftp://acme.dev/file",
      "not a url",
      42,
      null,
    ]) {
      expect(safeUrl(value)).toBeNull();
    }
  });
});

describe("GET /api/stage", () => {
  it("holds no secret value, token, attr, props or raw output", async () => {
    for (const [stack, stage] of [
      ["acme/platform/api", "prod"],
      ["acme/platform/api", "pr-12"],
      ["acme/web", "prod"],
      ["acme/fleet", "prod"],
    ] as const) {
      const text = await stageText(stack, stage);
      for (const secret of [...FIXTURE_SECRETS, MOCK_TOKEN, "__redacted__", "@alchemy/Secret"]) {
        expect(text).not.toContain(secret);
      }
      expect(text).not.toMatch(/"(attr|props|output|env|text|bindings":\[\{"sid)"/);
    }
  });

  it("gives only the origins of output URLs: no key, path, query or fragment", async () => {
    const output = {
      slackWebhookSecret: "https://hooks.slack.com/services/T00/B00/SECRET_PATH_TOKEN",
      nested: {
        list: ["https://app.example.com/a?token=secret", "https://app.example.com/a#token=secret"],
      },
      site: "https://app.example.com/dashboard/",
      again: "https://app.example.com",
    };
    const stacks = { web: { prod: { rows: [], output } } };
    const text = await stageText("web", "prod", stacks);
    for (const leak of [
      "SECRET_PATH_TOKEN",
      "/services/",
      "slackWebhookSecret",
      "token=secret",
      "/dashboard",
      "nested",
    ]) {
      expect(text).not.toContain(leak);
    }
    expect(decodeStage(JSON.parse(text))).toMatchObject({
      complete: true,
      outputUrls: ["https://app.example.com", "https://hooks.slack.com"],
    });
  });

  it("leaves out an output of only query and fragment URLs", async () => {
    const output = {
      a: "https://app.example.com/a?token=secret",
      b: "https://app.example.com/a#token=secret",
    };
    const text = await stageText("web", "prod", { web: { prod: { rows: [], output } } });
    expect(text).not.toContain("secret");
    expect(decodeStage(JSON.parse(text))).toMatchObject({ outputUrls: [] });
  });

  it("gives the diagram's boxes and lines by id", async () => {
    const payload = await payloadOf("acme/platform/api", "prod");
    expect(payload.resourceCount).toBe(7);
    expect(payload.diagram.boxes.map((box) => box.id).sort()).toEqual([
      "Api",
      "Cache",
      "Db",
      "Jobs/Queue 50%",
      "Jobs/Worker",
      "Uploads",
    ]);
    const api = payload.diagram.boxes.find((box) => box.id === "Api");
    expect(api?.link).toBe("https://api.acme.dev");
    expect(api?.bindings.find((binding) => binding.name === "UPLOADS")?.box).toBe("Uploads");
    // Value bindings, such as the plain text API_KEY, are no bindings of the box.
    expect(api?.bindings.map((binding) => binding.name)).not.toContain("API_KEY");
    expect(payload.diagram.lines).toContainEqual({
      a: "Api",
      b: "Jobs/Worker",
      from: null,
      labels: ["shared secret"],
    });
  });

  it("summarizes each row from its allowlisted fields", async () => {
    const payload = await payloadOf("acme/platform/api", "pr-12");
    const queue = payload.resources.find((resource) => resource.fqn === "Jobs/Queue 50%");
    expect(queue).toMatchObject({
      logicalId: "Queue 50%",
      type: "Cloudflare.Queues.Queue",
      namespace: ["Jobs"],
      downstream: ["Api", "Jobs/Worker"],
      box: "Jobs/Queue 50%",
      names: { queueName: "acme-jobs-pr-12" },
    });
    const worker = payload.resources.find((resource) => resource.fqn === "Jobs/Worker");
    expect(worker).toMatchObject({ status: "updating", upstream: ["Jobs/Queue 50%", "Session"] });
    expect(worker?.facts).toContainEqual({ label: "Schedule", value: "Every 15 minutes" });
  });

  it("gives the output origins and the validated run record", async () => {
    const payload = await payloadOf("acme/platform/api", "prod");
    // The webhook URL of the output has a query, so it is left out.
    expect(payload.outputUrls).toEqual(["https://api.acme.dev"]);
    expect(payload.samebaseMeta).toEqual({
      repository: "acme/platform",
      stackFile: "services/api/alchemy.run.ts",
      branch: "main",
      pullRequest: null,
      headCommit: "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c",
      runUrl: "https://github.com/acme/platform/actions/runs/123/attempts/1",
      recordedAt: "2026-11-20T10:00:00.000Z",
      source: "github-actions",
    });
    expect((await payloadOf("tools/nightly", "dev")).samebaseMeta).toBeNull();
  });
});
