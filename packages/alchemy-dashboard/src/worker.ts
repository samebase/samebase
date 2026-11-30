// The dashboard Worker's module, which Alchemy bundles as an ordinary Worker: src/deploy.ts declares
// the Worker and its bindings, and this module only serves. It imports no Node module, and no
// Alchemy code, so nothing of the deploy runs in workerd. Cloudflare serves the UI from the static
// assets and runs this module first for `/api/*`.
import { STATE_STORE_BINDING, STATE_STORE_TOKEN_BINDING } from "./bindings.ts";
import { handleApiRequest, json } from "./router.ts";
import { stateStoreClient, type StateStoreFetch } from "./stateStore.ts";

type Env = Readonly<Record<string, unknown>>;

/**
`method` of a binding as a function called on the binding. On workerd a binding can be a JS RPC
stub, whose every property is a remote method, so `method.call(binding)` would ask for a method
`call`. `Reflect.apply` calls the method itself.
*/
const callOn = (binding: object, method: unknown) =>
  typeof method === "function"
    ? async (...args: unknown[]): Promise<unknown> => Reflect.apply(method, binding, args)
    : null;

/** The `fetch` of the service binding to the store, or null when the Worker has none. */
function storeFetch(env: Env): StateStoreFetch | null {
  const binding = env[STATE_STORE_BINDING];
  const fetch =
    typeof binding === "object" && binding !== null && "fetch" in binding
      ? callOn(binding, binding.fetch)
      : null;
  return fetch === null
    ? null
    : async (request) => {
        const response = await fetch(request);
        if (!(response instanceof Response)) {
          throw new TypeError(`${STATE_STORE_BINDING} gave no Response`);
        }
        return response;
      };
}

/** The store's bearer token from its Secrets Store binding, or a plain string in local runs. */
async function storeToken(env: Env) {
  const binding = env[STATE_STORE_TOKEN_BINDING];
  const get =
    typeof binding === "object" && binding !== null && "get" in binding
      ? callOn(binding, binding.get)
      : null;
  const secret = typeof binding === "string" ? binding : await get?.();
  if (typeof secret !== "string" || secret === "") {
    throw new TypeError(`${STATE_STORE_TOKEN_BINDING} holds no token`);
  }
  return secret;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!new URL(request.url).pathname.startsWith("/api/")) {
      return new Response("Not found", { status: 404 });
    }
    if (request.method !== "GET") {
      return json({ error: "Method not allowed" }, 405, { allow: "GET" });
    }
    const fetch = storeFetch(env);
    if (fetch === null) {
      return json({ error: `The Worker has no ${STATE_STORE_BINDING} binding` }, 500);
    }
    if (env[STATE_STORE_TOKEN_BINDING] === undefined) {
      return json({ error: `The Worker has no ${STATE_STORE_TOKEN_BINDING} binding` }, 500);
    }
    return handleApiRequest(request, stateStoreClient({ fetch, token: () => storeToken(env) }));
  },
};
