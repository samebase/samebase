import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { fleetStage } from "../dev/fixtures.ts";
import { MOCK_TOKEN, mockStateStore } from "../dev/mockStateStore.ts";
import { handleApiRequest } from "../src/router.ts";
import { assembleStagePayload, rowRecord } from "../src/sanitize.ts";
import { stateStoreClient } from "../src/stateStore.ts";
import { boxResources } from "../ui/layout.ts";
import { getStacks, getStage } from "../ui/api.ts";

/** The browser's `fetch`: each request answers `answer`, from a path such as `/api/stacks`. */
const serve = (answer: (path: string) => Promise<Response>) => {
  const paths: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>(async (input) => {
      const path =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      paths.push(path);
      return answer(path);
    }),
  );
  return paths;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const signal = () => new AbortController().signal;

describe("the UI's API client", () => {
  it("fails with what to do when a 200 answer is a page, such as the Access login", async () => {
    serve(
      async () =>
        new Response("<!doctype html><title>Sign in</title>", {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    );
    await expect(getStacks(signal())).rejects.toThrow(/Cloudflare Access login page/);
  });

  it("fails on JSON that does not parse or that has another shape", async () => {
    const json = (body: string) =>
      new Response(body, { headers: { "content-type": "application/json" } });
    serve(async () => json(`{"stacks": [`));
    await expect(getStacks(signal())).rejects.toThrow(/does not parse/);
    serve(async () => json(JSON.stringify({ complete: true, stack: "a", stage: "b" })));
    await expect(getStage("a", "b", signal())).rejects.toThrow(/another shape/);
    serve(async () => json(JSON.stringify({ stacks: [1] })));
    await expect(getStacks(signal())).rejects.toThrow(/another shape/);
  });

  it("reads a large stage in batches through the router and draws all of it", async () => {
    const store = mockStateStore({ "acme/fleet": { prod: { rows: fleetStage(32) } } });
    const paths = serve(async (path) =>
      handleApiRequest(
        new Request(`https://dashboard.example${path}`),
        stateStoreClient({ fetch: store, token: async () => MOCK_TOKEN }),
      ),
    );
    const payload = await getStage("acme/fleet", "prod", signal());
    expect(paths).toEqual([
      "/api/stage?stack=acme%2Ffleet&stage=prod",
      "/api/stage/rows?stack=acme%2Ffleet&stage=prod&after=Cache+19",
      "/api/stage/rows?stack=acme%2Ffleet&stage=prod&after=Worker+06",
      "/api/stage/rows?stack=acme%2Ffleet&stage=prod&after=Worker+26",
    ]);
    expect(payload.resourceCount).toBe(65);
    expect(payload.diagram.boxes).toHaveLength(65);
    expect(payload.diagram.lines).toHaveLength(64);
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
