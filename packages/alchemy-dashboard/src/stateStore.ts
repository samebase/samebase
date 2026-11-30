// A client of the HTTP API of Alchemy's Cloudflare state store Worker, which the dashboard reaches
// through a service binding. Its requests go to a placeholder origin: a service binding sends each
// request to the bound Worker whatever its host.
//
// @see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.87/packages/alchemy/src/State/HttpStateApi.ts
// @see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.87/packages/cloudflare/src/StateStore/Api.ts
import type { StateRow } from "@samebase/alchemy-kit/stack";
import * as Schema from "effect/Schema";
import { parseWithoutSecretValues } from "./sanitize.ts";

/** How the client sends a request: `fetch` of the service binding, or a stand-in in tests. */
export type StateStoreFetch = (request: Request) => Promise<Response>;

/** The versions of the store's contract that this client reads: the store answers `/version` with one. */
const SUPPORTED_VERSIONS: ReadonlySet<number> = new Set([7, 8]);

/**
The stack that older Alchemy versions deployed the store with. A version 8 store refuses every
request for it with 409, so it is no stack of the dashboard.
*/
const LEGACY_BOOTSTRAP_STACK = "CloudflareStateStore";

/** The rows of a stage that the client reads at once. */
const ROW_CONCURRENCY = 8;

const ORIGIN = "https://state-store.internal";

/**
A failed request to the store. The message names the operation and the HTTP status only: never the
token, and never the body, which can hold state.
*/
export class StateStoreError extends Error {
  readonly operation: string;
  /** The HTTP status of the store's answer, or null when there was no usable answer. */
  readonly status: number | null;
  constructor(operation: string, status: number | null) {
    super(
      `The state store request ${operation} failed${status === null ? "" : ` with status ${status}`}`,
    );
    this.name = "StateStoreError";
    this.operation = operation;
    this.status = status;
  }
}

const isStringList = Schema.is(Schema.Array(Schema.String));
const isVersion = Schema.is(Schema.Struct({ version: Schema.Number }));

const compareCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
The path of a stage of the store. A stack name can hold `/`, such as `acme/platform/api`: the store
reads each segment as one encoded path parameter. A resource's fqn is encoded twice, because
Alchemy's client encodes it once before its HTTP client encodes the path parameter, and the store
decodes it once more after its router did.
*/
const statePath = (operation: string, stack: string, stage?: string, fqn?: string) => {
  for (const name of [stack, stage, fqn]) {
    if (name !== undefined && isDotSegment(name)) {
      throw new StateStoreError(operation, null);
    }
  }
  return `/state/stacks/${encodeURIComponent(stack)}${
    stage === undefined
      ? ""
      : `/stages/${encodeURIComponent(stage)}${
          fqn === undefined ? "" : `/resources/${encodeURIComponent(encodeURIComponent(fqn))}`
        }`
  }`;
};

/**
A name that the URL of a request would read as the segment `.` or `..` and remove: the store would
answer for another path.
*/
export const isDotSegment = (name: string) => name === "." || name === "..";

/** `items` through `run`, at most `limit` at a time, in the order of `items`. */
async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  // One iterator for every worker: each takes the next item when it is free.
  const queue = items.entries();
  const worker = async () => {
    for (const [index, item] of queue) {
      results[index] = await run(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
A client of one store. `token` gives the store's bearer token, which every `/state` request sends,
also through a service binding; it is read once for the client. `/version` takes no token.
*/
export function stateStoreClient({
  fetch,
  token,
}: {
  fetch: StateStoreFetch;
  token: () => Promise<string>;
}) {
  let bearer: Promise<string> | undefined;

  const send = async (operation: string, path: string, authorized: boolean) => {
    const headers = new Headers({ accept: "application/json" });
    if (authorized) {
      bearer ??= token();
      headers.set("authorization", `Bearer ${await bearer}`);
    }
    let response: Response;
    try {
      response = await fetch(new Request(`${ORIGIN}${path}`, { headers }));
    } catch {
      throw new StateStoreError(operation, null);
    }
    if (!response.ok) {
      // The body is never read: it can hold the store's own error text.
      await response.body?.cancel();
      throw new StateStoreError(operation, response.status);
    }
    try {
      return (await response.text()).trim();
    } catch {
      throw new StateStoreError(operation, response.status);
    }
  };

  let supported: Promise<number> | undefined;

  /**
  A JSON answer, parsed without its secret values. An empty answer is `undefined`. A `/state`
  request waits for the client's check of the store's version, which runs once.
  */
  const read = async (operation: string, path: string, authorized = true): Promise<unknown> => {
    if (authorized) {
      await client.version();
    }
    const text = await send(operation, path, authorized);
    if (text === "") {
      return undefined;
    }
    try {
      return parseWithoutSecretValues(text);
    } catch {
      throw new StateStoreError(operation, null);
    }
  };

  const readList = async (operation: string, path: string) => {
    const value = await read(operation, path);
    if (!isStringList(value)) {
      throw new StateStoreError(operation, null);
    }
    return [...value].sort((a, b) => a.localeCompare(b));
  };

  const client = {
    /** The store's contract version, read once; a version this client does not read fails. */
    version: () =>
      (supported ??= read("getVersion", "/version", false).then((value) => {
        if (!isVersion(value) || !SUPPORTED_VERSIONS.has(value.version)) {
          throw new StateStoreError("getVersion", null);
        }
        return value.version;
      })),
    stacks: async () =>
      (await readList("listStacks", "/state/stacks")).filter(
        (stack) => stack !== LEGACY_BOOTSTRAP_STACK,
      ),
    stages: async (stack: string) =>
      readList("listStages", `${statePath("listStages", stack)}/stages`),
    /** The fqns of the rows of a stage, in code-unit order for stable cursor pagination. */
    resources: async (stack: string, stage: string) => {
      const value = await read(
        "listResources",
        `${statePath("listResources", stack, stage)}/resources`,
      );
      if (!isStringList(value)) {
        throw new StateStoreError("listResources", null);
      }
      return [...value].sort(compareCodeUnits);
    },
    /** The state of one row, or `undefined` when the store has none. */
    resource: async (stack: string, stage: string, fqn: string) =>
      read("getState", statePath("getState", stack, stage, fqn)),
    /** The stage output, or `undefined` when the stage has none. */
    output: async (stack: string, stage: string) =>
      read("getStackOutput", `${statePath("getStackOutput", stack, stage)}/output`),
    /** The rows of `fqns` that have a state, in the order of `fqns`: one request for each. */
    rows: async (stack: string, stage: string, fqns: readonly string[]): Promise<StateRow[]> => {
      const states = await mapLimited(fqns, ROW_CONCURRENCY, (fqn) =>
        client.resource(stack, stage, fqn),
      );
      return fqns.flatMap((fqn, index) => {
        const state = states[index];
        return state === undefined ? [] : [{ fqn, state }];
      });
    },
  };
  return client;
}

export type StateStoreClient = ReturnType<typeof stateStoreClient>;
