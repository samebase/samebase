// A stand-in for the HTTP API of Alchemy's Cloudflare state store Worker (contract version 8), over
// the fixture stacks: the same routes, bearer token, path encoding and empty answers.
import { FIXTURE_STACKS, type FixtureStage } from "./fixtures.ts";

export const MOCK_TOKEN = "mock-state-store-token";

const LEGACY_BOOTSTRAP_STACK = "CloudflareStateStore";

const json = (value: unknown) =>
  new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });

/** An `UndefinedOr` answer of the store: an empty body for a value it does not hold. */
const maybe = (value: unknown) => (value === undefined ? new Response("") : json(value));

/**
The store over `stacks`. A path parameter is decoded once, as the store's router does, and a
resource's fqn once more, as the store's handler does.
*/
export const mockStateStore =
  (stacks: Readonly<Record<string, Readonly<Record<string, FixtureStage>>>> = FIXTURE_STACKS) =>
  async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    if (pathname === "/version") {
      return json({ version: 8 });
    }
    if (request.headers.get("authorization") !== `Bearer ${MOCK_TOKEN}`) {
      return new Response("Unauthorized", { status: 401 });
    }
    const [state, stacksPart, stack, stagesPart, stage, resourcesPart, fqn, ...rest] = pathname
      .split("/")
      .slice(1)
      .map(decodeURIComponent);
    if (state !== "state" || stacksPart !== "stacks" || rest.length > 0) {
      return new Response("Not found", { status: 404 });
    }
    if (stack === undefined) {
      return json(Object.keys(stacks));
    }
    if (stack === LEGACY_BOOTSTRAP_STACK) {
      return new Response("This Cloudflare State Store was deployed by a newer version", {
        status: 409,
      });
    }
    const stages = stacks[stack] ?? {};
    if (stagesPart === "stages" && stage === undefined) {
      return json(Object.keys(stages));
    }
    const found = stage === undefined ? undefined : stages[stage];
    if (resourcesPart === "output" && fqn === undefined) {
      return maybe(found?.output);
    }
    if (resourcesPart === "resources") {
      const rows = found?.rows ?? [];
      return fqn === undefined
        ? json(rows.map((row) => row.fqn))
        : maybe(rows.find((row) => row.fqn === decodeURIComponent(fqn)));
    }
    return new Response("Not found", { status: 404 });
  };
