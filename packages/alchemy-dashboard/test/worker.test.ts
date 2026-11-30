import { fileURLToPath } from "node:url";
import { build } from "vite";
import { describe, expect, it } from "vite-plus/test";
import { MOCK_TOKEN, mockStateStore } from "../dev/mockStateStore.ts";
import worker from "../src/worker.ts";

const request = (path: string) => new Request(`https://dashboard.example${path}`);

describe("the Worker module", () => {
  it("serves the API through its service and Secrets Store bindings", async () => {
    const env = {
      STATE_STORE: { fetch: mockStateStore() },
      STATE_STORE_TOKEN: { get: async () => MOCK_TOKEN },
    };
    const response = await worker.fetch(request("/api/stacks"), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ stacks: expect.arrayContaining(["acme/web"]) });
  });

  it("answers 405 for another method before it reads a binding, and 500 without one", async () => {
    const head = await worker.fetch(
      new Request(`https://dashboard.example/api/stacks`, { method: "HEAD" }),
      {},
    );
    expect(head.status).toBe(405);
    expect(head.headers.get("allow")).toBe("GET");
    expect(head.headers.get("cache-control")).toBe("no-store");
    for (const env of [{}, { STATE_STORE: { fetch: mockStateStore() } }]) {
      const missing = await worker.fetch(request("/api/stacks"), env);
      expect(missing.status).toBe(500);
      expect(missing.headers.get("cache-control")).toBe("no-store");
      expect(missing.headers.get("x-content-type-options")).toBe("nosniff");
    }
    const noToken = await worker.fetch(request("/api/stacks"), {
      STATE_STORE: { fetch: mockStateStore() },
    });
    expect(await noToken.json()).toEqual({ error: "The Worker has no STATE_STORE_TOKEN binding" });
    expect((await worker.fetch(request("/"), {})).status).toBe(404);
  });

  it("bundles without a Node module", async () => {
    // Alchemy bundles src/worker.ts with every dependency for workerd. An SSR build keeps each
    // Node built-in as an import, so a `node:` import of any module it reaches shows here.
    const output = await build({
      configFile: false,
      logLevel: "silent",
      build: {
        ssr: fileURLToPath(new URL("../src/worker.ts", import.meta.url)),
        write: false,
        minify: false,
      },
      ssr: { noExternal: true, target: "webworker" },
    });
    const chunks = (Array.isArray(output) ? output : [output]).flatMap((result) =>
      "output" in result ? result.output : [],
    );
    const code = chunks.map((chunk) => ("code" in chunk ? chunk.code : "")).join("\n");
    expect(code.length).toBeGreaterThan(1000);
    expect(code).not.toMatch(
      /\b(from|import|require)\s*\(?\s*["'](node:|(fs|path|url|os|crypto|util|stream|child_process)["'/])/,
    );
  });
});
