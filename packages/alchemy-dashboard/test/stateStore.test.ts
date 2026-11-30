import { describe, expect, it } from "vite-plus/test";
import { MOCK_TOKEN, mockStateStore } from "../dev/mockStateStore.ts";
import { StateStoreError, stateStoreClient, type StateStoreFetch } from "../src/stateStore.ts";

/** `answer` behind a store of version 8, as each `/state` request first checks it. */
const versioned =
  (answer: StateStoreFetch): StateStoreFetch =>
  async (request) =>
    new URL(request.url).pathname === "/version" ? Response.json({ version: 8 }) : answer(request);

/** A client whose requests `answer` serves, and the requests it sent. */
function recording(answer: StateStoreFetch = mockStateStore()) {
  const requests: Request[] = [];
  const client = stateStoreClient({
    fetch: async (request) => {
      requests.push(request);
      return answer(request);
    },
    token: async () => MOCK_TOKEN,
  });
  return { client, requests, paths: () => requests.map((r) => new URL(r.url).pathname) };
}

const allRows = async (client: ReturnType<typeof stateStoreClient>, stack: string, stage: string) =>
  client.rows(stack, stage, await client.resources(stack, stage));

describe("stateStoreClient", () => {
  it("encodes the stack and stage once, and the fqn twice", async () => {
    const { client, paths } = recording(
      versioned(async (request) =>
        request.url.endsWith("/stages") ? Response.json([]) : new Response(""),
      ),
    );
    await client.resource("acme/platform/api", "pr/1", "Jobs/Queue 50%");
    await client.output("acme/platform/api", "pr/1");
    await client.stages("acme/platform/api");
    expect(paths()).toEqual([
      "/version",
      "/state/stacks/acme%2Fplatform%2Fapi/stages/pr%2F1/resources/Jobs%252FQueue%252050%2525",
      "/state/stacks/acme%2Fplatform%2Fapi/stages/pr%2F1/output",
      "/state/stacks/acme%2Fplatform%2Fapi/stages",
    ]);
  });

  it("refuses a stack, stage or fqn of . or .., which the URL would remove", async () => {
    const { client, requests } = recording();
    for (const name of [".", ".."]) {
      await expect(client.stages(name)).rejects.toBeInstanceOf(StateStoreError);
      await expect(client.resources("acme/web", name)).rejects.toBeInstanceOf(StateStoreError);
      await expect(client.resource("acme/web", "prod", name)).rejects.toBeInstanceOf(
        StateStoreError,
      );
    }
    expect(requests).toEqual([]);
  });

  it("reads a row with / and % in its fqn from the store", async () => {
    const { client } = recording();
    const state = await client.resource("acme/platform/api", "prod", "Jobs/Queue 50%");
    expect(state).toMatchObject({
      logicalId: "Queue 50%",
      resourceType: "Cloudflare.Queues.Queue",
    });
  });

  it("reads an empty answer as undefined", async () => {
    const { client } = recording(versioned(async () => new Response("  \n")));
    expect(await client.resource("a", "b", "c")).toBeUndefined();
    expect(await client.output("a", "b")).toBeUndefined();
  });

  it("leaves out the old bootstrap stack, which a version 8 store refuses", async () => {
    const { client } = recording();
    const stacks = await client.stacks();
    expect(stacks).not.toContain("CloudflareStateStore");
    expect(stacks).toContain("acme/platform/api");
  });

  it("checks the version once, without the token, and sends the token on every /state request", async () => {
    const { client, requests, paths } = recording();
    await client.stacks();
    await allRows(client, "acme/platform/api", "prod");
    expect(await client.version()).toBe(8);
    const [version, ...state] = requests;
    expect(paths().filter((path) => path === "/version")).toHaveLength(1);
    expect(version?.headers.get("authorization")).toBeNull();
    expect(state.length).toBeGreaterThan(2);
    for (const request of state) {
      expect(new URL(request.url).pathname).toMatch(/^\/state\//);
      expect(request.headers.get("authorization")).toBe(`Bearer ${MOCK_TOKEN}`);
    }
  });

  it("reads the token once for the client", async () => {
    let reads = 0;
    const client = stateStoreClient({
      fetch: mockStateStore(),
      token: async () => {
        reads++;
        return MOCK_TOKEN;
      },
    });
    await allRows(client, "acme/platform/api", "prod");
    expect(reads).toBe(1);
  });

  it("accepts store versions 7 and 8 only, and reads no state from another one", async () => {
    const store = (value: number) => {
      const { client, paths } = recording(async (request) =>
        new URL(request.url).pathname === "/version"
          ? Response.json({ version: value })
          : mockStateStore()(request),
      );
      return { client, paths };
    };
    expect(await store(7).client.version()).toBe(7);
    const newer = store(9);
    await expect(newer.client.version()).rejects.toBeInstanceOf(StateStoreError);
    await expect(newer.client.stacks()).rejects.toMatchObject({ operation: "getVersion" });
    await expect(newer.client.resource("acme/web", "prod", "Site")).rejects.toMatchObject({
      operation: "getVersion",
    });
    expect(newer.paths()).toEqual(["/version"]);
  });

  it("reads at most 8 rows at once, in the order of the fqns", async () => {
    const fqns = Array.from({ length: 30 }, (_, index) => `Row${String(index).padStart(2, "0")}`);
    let inFlight = 0;
    let most = 0;
    const client = stateStoreClient({
      token: async () => MOCK_TOKEN,
      fetch: versioned(async (request) => {
        const path = new URL(request.url).pathname;
        if (path.endsWith("/resources")) {
          return Response.json([...fqns].reverse());
        }
        inFlight++;
        most = Math.max(most, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 2));
        inFlight--;
        const fqn = decodeURIComponent(decodeURIComponent(path.split("/").at(-1) ?? ""));
        return Response.json({ logicalId: fqn });
      }),
    });
    const rows = await allRows(client, "s", "prod");
    expect(most).toBe(8);
    expect(rows.map((row) => row.fqn)).toEqual(fqns);
  });

  it("fails with the operation and status only", async () => {
    const body = `token ${MOCK_TOKEN} and state {"text":"secret"}`;
    const { client } = recording(versioned(async () => new Response(body, { status: 500 })));
    const error = await client.stacks().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StateStoreError);
    expect(error).toMatchObject({ operation: "listStacks", status: 500 });
    expect(String(error)).not.toContain(MOCK_TOKEN);
    expect(String(error)).not.toContain("secret");
  });

  it("fails without status when the store cannot be reached or answers no JSON", async () => {
    const down = stateStoreClient({
      fetch: async () => {
        throw new TypeError(`fetch failed for ${MOCK_TOKEN}`);
      },
      token: async () => MOCK_TOKEN,
    });
    await expect(down.stacks()).rejects.toMatchObject({ status: null });
    const { client } = recording(versioned(async () => new Response(`{"text":"secret`)));
    const error = await client.resource("a", "b", "c").catch((caught: unknown) => caught);
    expect(error).toMatchObject({ operation: "getState", status: null });
    expect(String(error)).not.toContain("secret");
  });
});
