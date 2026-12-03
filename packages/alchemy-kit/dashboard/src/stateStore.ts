// A client of the HTTP API of Alchemy's Cloudflare state store Worker, which the dashboard reaches
// through a service binding. Its requests go to a placeholder origin: a service binding sends each
// request to the bound Worker whatever its host.
//
// @see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.87/packages/alchemy/src/State/HttpStateApi.ts
// @see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.87/packages/cloudflare/src/StateStore/Api.ts
import * as Effect from "effect/Effect";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";
import type * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { AlchemyState, StateStoreError } from "./services.ts";
import { parseWithoutSecretValues } from "./sanitize.ts";

/** How the client sends a request: `fetch` of the service binding, or a stand-in in tests. */
export type StateStoreFetch = (
  request: HttpClientRequest.HttpClientRequest,
) => Effect.Effect<HttpClientResponse.HttpClientResponse, unknown>;

/** The Worker name of the account's default Alchemy state store. */
export const DEFAULT_STATE_STORE_WORKER = "alchemy-state-store";

/**
The name of the state store's bearer token in the account's Secrets Store: `AlchemyStateStoreToken`
for the default store, with the store's Worker name after it for another store.

@see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.87/packages/cloudflare/src/StateStore/Token.ts
*/
export const stateStoreSecretName = (stateStoreWorker: string) =>
  stateStoreWorker === DEFAULT_STATE_STORE_WORKER
    ? "AlchemyStateStoreToken"
    : `AlchemyStateStoreToken_${stateStoreWorker.replace(/[^A-Za-z0-9_]/g, "_")}`;

/**
The versions of the store's contract that this client reads: the store answers `/version` with one.
Version 9, of Alchemy 2.0.0-beta.88, has the routes of version 8.
*/
const SUPPORTED_VERSIONS: ReadonlySet<number> = new Set([7, 8, 9]);

/**
The stack that older Alchemy versions deployed the store with. A version 8 store refuses every
request for it with 409, so it is no stack of the dashboard.
*/
const LEGACY_BOOTSTRAP_STACK = "CloudflareStateStore";

const ORIGIN = "https://state-store.internal";

const isStringList = Schema.is(Schema.Array(Schema.String));
const isVersion = Schema.is(Schema.Struct({ version: Schema.Number }));

/**
A name that the URL of a request would read as the segment `.` or `..` and remove: the store would
answer for another path.
*/
export const isDotSegment = (name: string) => name === "." || name === "..";

/**
The path of a stage of the store. A stack name can hold `/`, such as `acme/platform/api`: the store
reads each segment as one encoded path parameter. A resource's fqn is encoded twice, because
Alchemy's client encodes it once before its HTTP client encodes the path parameter, and the store
decodes it once more after its router did.
*/
const statePath = (
  operation: string,
  stack: string,
  stage?: string,
  fqn?: string,
): Effect.Effect<string, StateStoreError> =>
  [stack, stage, fqn].some((name) => name !== undefined && isDotSegment(name))
    ? Effect.fail(new StateStoreError({ operation, status: null }))
    : Effect.succeed(
        `/state/stacks/${encodeURIComponent(stack)}${
          stage === undefined
            ? ""
            : `/stages/${encodeURIComponent(stage)}${
                fqn === undefined ? "" : `/resources/${encodeURIComponent(encodeURIComponent(fqn))}`
              }`
        }`,
      );

/**
The `AlchemyState` of one store. `token` gives the store's bearer token, which every `/state`
request sends, also through a service binding; `/version` takes no token. Each value is parsed
without its secret values, and an empty answer is `undefined`.
*/
export function stateStoreClient({
  fetch,
  token,
}: {
  fetch: StateStoreFetch;
  token: Effect.Effect<Redacted.Redacted<string>, unknown>;
}) {
  const failed = (operation: string, status: number | null = null) =>
    new StateStoreError({ operation, status });

  const read = Effect.fn(function* (operation: string, path: string, authorized = true) {
    let request = HttpClientRequest.get(`${ORIGIN}${path}`).pipe(HttpClientRequest.acceptJson);
    if (authorized) {
      const bearer = yield* token.pipe(Effect.mapError(() => failed(operation)));
      request = HttpClientRequest.bearerToken(request, bearer);
    }
    const response = yield* fetch(request).pipe(Effect.mapError(() => failed(operation)));
    // The body of a failed answer is never read: it can hold the store's own error text.
    if (response.status < 200 || response.status > 299) {
      return yield* failed(operation, response.status);
    }
    const text = (yield* response.text.pipe(
      Effect.mapError(() => failed(operation, response.status)),
    )).trim();
    if (text === "") {
      return undefined;
    }
    return yield* Effect.try({
      try: (): unknown => parseWithoutSecretValues(text),
      catch: () => failed(operation),
    });
  });

  const readList = (operation: string, path: string) =>
    read(operation, path).pipe(
      Effect.flatMap((value) =>
        isStringList(value) ? Effect.succeed(value) : Effect.fail(failed(operation)),
      ),
    );

  return AlchemyState.of({
    getVersion: () =>
      read("getVersion", "/version", false).pipe(
        Effect.flatMap((value) =>
          isVersion(value) && SUPPORTED_VERSIONS.has(value.version)
            ? Effect.succeed(value.version)
            : Effect.fail(failed("getVersion")),
        ),
      ),
    listStacks: () =>
      readList("listStacks", "/state/stacks").pipe(
        Effect.map((stacks) => stacks.filter((stack) => stack !== LEGACY_BOOTSTRAP_STACK)),
      ),
    listStages: (stack) =>
      statePath("listStages", stack).pipe(
        Effect.flatMap((path) => readList("listStages", `${path}/stages`)),
      ),
    list: ({ stack, stage }) =>
      statePath("listResources", stack, stage).pipe(
        Effect.flatMap((path) => readList("listResources", `${path}/resources`)),
      ),
    get: ({ stack, stage, fqn }) =>
      statePath("getState", stack, stage, fqn).pipe(
        Effect.flatMap((path) => read("getState", path)),
      ),
    getOutput: ({ stack, stage }) =>
      statePath("getStackOutput", stack, stage).pipe(
        Effect.flatMap((path) => read("getStackOutput", `${path}/output`)),
      ),
  });
}
