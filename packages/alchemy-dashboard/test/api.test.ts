import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { describe, expect, it } from "vite-plus/test";
import { fleetStage } from "../dev/fixtures.ts";
import { mockStateStore, serveDashboard, storeClient } from "../dev/mockStateStore.ts";
import { assembleStagePayload, rowRecord } from "../src/sanitize.ts";
import { DashboardApi } from "../ui/DashboardApi.ts";
import { boxResources } from "../ui/layout.ts";

const ORIGIN = "https://dashboard.example";

/**
Runs `use` with the UI's API client over a `fetch` whose every request answers `answer`, from a path
such as `/api/stacks`. The browser resolves the client's paths against the page; here, `ORIGIN`.
*/
async function withApi<A, E>(
  answer: (path: string) => Promise<Response>,
  use: (api: DashboardApi["Service"]) => Effect.Effect<A, E>,
) {
  const paths: string[] = [];
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const path = `${url.pathname}${url.search}`;
    paths.push(path);
    return answer(path);
  };
  const client = Layer.effect(
    HttpClient.HttpClient,
    Effect.map(HttpClient.HttpClient, HttpClient.mapRequest(HttpClientRequest.prependUrl(ORIGIN))),
  ).pipe(Layer.provide(FetchHttpClient.layer));
  const exit = await Effect.runPromiseExit(
    Effect.gen(function* () {
      return yield* use(yield* DashboardApi);
    }).pipe(
      Effect.provide(DashboardApi.layerHttp.pipe(Layer.provide(client))),
      Effect.provideService(FetchHttpClient.Fetch, fetch),
    ),
  );
  return { exit, paths };
}

const failureOf = async (answer: (path: string) => Promise<Response>) => {
  const { exit } = await withApi(answer, (api) => Effect.flip(api.stacks));
  return exit._tag === "Success" ? exit.value.message : "succeeded";
};

const json = (body: string) =>
  new Response(body, { headers: { "content-type": "application/json" } });

describe("the UI's API client", () => {
  it("fails with what to do when a 200 answer is a page, such as the Access login", async () => {
    const page = new Response("<!doctype html><title>Sign in</title>", {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    expect(await failureOf(async () => page)).toMatch(/Cloudflare Access login page/);
  });

  it("fails on JSON that does not parse or that has another shape", async () => {
    expect(await failureOf(async () => json(`{"stacks": [`))).toMatch(/does not parse/);
    expect(await failureOf(async () => json(JSON.stringify({ stacks: [1] })))).toMatch(
      /another shape/,
    );
  });

  it("says what to do when the store refuses the token", async () => {
    const refused = json(JSON.stringify({ error: "The state store request failed", status: 401 }));
    expect(
      await failureOf(
        async () => new Response(refused.body, { status: 502, headers: refused.headers }),
      ),
    ).toMatch(/refused the dashboard's token \(401\)/);
  });

  it("reads a large stage in batches through the router and draws all of it", async () => {
    const store = mockStateStore({ "acme/fleet": { prod: { rows: fleetStage(32) } } });
    const state = storeClient(store);
    const { exit, paths } = await withApi(
      (path) => serveDashboard(new Request(`${ORIGIN}${path}`), state),
      (api) => api.stage("acme/fleet", "prod"),
    );
    expect(paths).toEqual([
      "/api/stage?stack=acme%2Ffleet&stage=prod",
      "/api/stage/rows?stack=acme%2Ffleet&stage=prod&after=Cache+19",
      "/api/stage/rows?stack=acme%2Ffleet&stage=prod&after=Worker+06",
      "/api/stage/rows?stack=acme%2Ffleet&stage=prod&after=Worker+26",
    ]);
    expect(exit._tag).toBe("Success");
    if (exit._tag === "Success") {
      expect(exit.value.resourceCount).toBe(65);
      expect(exit.value.diagram.boxes).toHaveLength(65);
      expect(exit.value.diagram.lines).toHaveLength(64);
    }
  });
});

describe("boxResources", () => {
  it("lists each resource of the Cloudflare Email box once", () => {
    const email = (fqn: string, resourceType: string) =>
      rowRecord({
        fqn,
        state: { logicalId: fqn, resourceType, status: "created", downstream: [] },
      });
    const payload = assembleStagePayload({
      stack: "mail",
      stage: "prod",
      rows: [
        email("Routing", "Cloudflare.Email.Routing"),
        email("Rule", "Cloudflare.Email.Rule"),
        email("Address", "Cloudflare.Email.Address"),
      ],
      outputUrls: [],
      samebaseMeta: null,
    });
    const [box] = payload.diagram.boxes;
    expect(payload.diagram.boxes).toHaveLength(1);
    expect(box?.name).toBe("Email");
    // The box holds its rows in `rows` and again in `folded`.
    expect(box?.folded).toEqual(box?.rows);
    expect(box && boxResources(payload, box).map((resource) => resource.fqn)).toEqual([
      "Address",
      "Routing",
      "Rule",
    ]);
  });
});
