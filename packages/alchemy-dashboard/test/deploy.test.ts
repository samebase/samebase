import * as Cloudflare from "@alchemy.run/cloudflare";
import { Stack, type StackSpec } from "alchemy/Stack";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";
import { allowEmails, dashboardWorker, defaultStateStoreSecretName } from "../src/deploy.ts";

/**
The resources and bindings that `dashboardWorker(options)` registers on an empty stack in memory.
Registering runs no provider, so the collection of Cloudflare providers is empty.
*/
async function registered(options: Parameters<typeof dashboardWorker>[0]) {
  const stack: Omit<StackSpec, "output"> = {
    name: "dashboard",
    stage: "test",
    resources: {},
    bindings: {},
    actions: {},
  };
  await Effect.runPromise(
    dashboardWorker(options).pipe(
      // The Worker resource reads every property as an output, `then` too, so a promise of it
      // would never settle.
      Effect.asVoid,
      Effect.provideService(Stack, stack),
      Effect.provideService(Cloudflare.Providers, {
        kind: "ProviderCollection",
        get: () => undefined,
        providers: {},
      }),
    ),
  );
  return {
    resources: Object.fromEntries(
      Object.entries(stack.resources).map(([fqn, resource]) => {
        const props: unknown = resource.Props;
        return [fqn, { type: resource.Type, props }];
      }),
    ),
    bindings: stack.bindings,
  };
}

describe("defaultStateStoreSecretName", () => {
  it("names the token of the default store and of a named store as Alchemy does", () => {
    expect(defaultStateStoreSecretName("alchemy-state-store")).toBe("AlchemyStateStoreToken");
    expect(defaultStateStoreSecretName("acme-state")).toBe("AlchemyStateStoreToken_acme_state");
    expect(defaultStateStoreSecretName("a.b c_d")).toBe("AlchemyStateStoreToken_a_b_c_d");
  });
});

describe("allowEmails", () => {
  it("is an Access application that lets in only the emails", () => {
    expect(allowEmails([" alice@example.com", "", "bob@example.com "])).toEqual({
      policies: [
        {
          decision: "allow",
          include: [{ email: "alice@example.com" }, { email: "bob@example.com" }],
        },
      ],
    });
  });

  it("throws without an email", () => {
    expect(() => allowEmails([])).toThrow(/at least one email/);
    expect(() => allowEmails(["", "  "])).toThrow(/at least one email/);
  });
});

describe("dashboardWorker", () => {
  it("throws without access, with empty access, with previews disabled, or with no policy, unless public is true", () => {
    // A JavaScript caller, whom the types do not check.
    expect(() => Reflect.apply(dashboardWorker, undefined, [{}])).toThrow(/public: true/);
    expect(() => Reflect.apply(dashboardWorker, undefined, [{ access: {} }])).toThrow(
      /at least one policy/,
    );
    expect(() => dashboardWorker({ access: { policies: [] } })).toThrow(/at least one policy/);
    expect(() =>
      dashboardWorker({ access: { ...allowEmails(["a@example.com"]), previews: false } }),
    ).toThrow(/previews/);
  });

  it("registers the Worker with its store bindings and an Access application", async () => {
    const { resources, bindings } = await registered({ access: allowEmails(["a@example.com"]) });
    const policies = [{ decision: "allow", include: [{ email: "a@example.com" }] }];
    expect(Object.keys(resources).sort()).toEqual(["Dashboard", "Dashboard/Access"]);
    expect(resources["Dashboard"]).toMatchObject({
      type: "Cloudflare.Worker",
      props: { name: "alchemy-dashboard", workersDev: true, access: { policies } },
    });
    expect(resources["Dashboard/Access"]).toMatchObject({
      type: "Cloudflare.Access.Application",
      props: { policies },
    });
    expect(bindings["Dashboard"]).toMatchObject([
      {
        sid: "StateStore",
        data: {
          bindings: [
            { type: "service", name: "STATE_STORE", service: "alchemy-state-store" },
            { type: "secrets_store_secret", name: "STATE_STORE_TOKEN" },
          ],
        },
      },
    ]);
  });

  it("registers a public Worker without Access", async () => {
    const { resources, bindings } = await registered({ public: true, name: "open" });
    expect(Object.keys(resources)).toEqual(["Dashboard"]);
    expect(resources["Dashboard"]?.props).not.toHaveProperty("access");
    expect(resources["Dashboard"]).toMatchObject({ props: { name: "open" } });
    expect(bindings["Dashboard"]).toHaveLength(1);
  });
});
