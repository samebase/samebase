// The dashboard API. A stack name can hold `/`, so stacks and stages are query parameters.
import { assembleStagePayload, rowRecord, stageOutput } from "./sanitize.ts";
import { isDotSegment, StateStoreError, type StateStoreClient } from "./stateStore.ts";

/**
The rows that one request reads. Cloudflare allows a Worker request 32 calls to service bindings,
and a stage request makes at most 3 more: the store's version, its list of rows and its output.
*/
export const MAX_ROWS_PER_REQUEST = 20;

/** A JSON answer that no cache keeps and no browser reads as another type. */
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });

const badRequest = (error: string) => json({ error }, 400);

/** The query parameter `name` as a stack or stage name, or the 400 answer. */
function storeName(url: URL, name: "stack" | "stage") {
  const value = url.searchParams.get(name) || null;
  return value === null
    ? badRequest(`The query parameter ${name} is missing`)
    : isDotSegment(value)
      ? badRequest(`The query parameter ${name} cannot be . or ..`)
      : value;
}

/** The stack and stage of a request, or the 400 answer. */
function stageOf(url: URL) {
  const stack = storeName(url, "stack");
  const stage = storeName(url, "stage");
  return stack instanceof Response ? stack : stage instanceof Response ? stage : { stack, stage };
}

/** A query parameter as a non-negative integer, `fallback` when it is missing, or null. */
function count(url: URL, name: string, fallback?: number) {
  const value = url.searchParams.get(name);
  if (value === null || value === "") {
    return fallback ?? null;
  }
  const number = Number(value);
  return /^\d+$/.test(value) && Number.isSafeInteger(number) ? number : null;
}

/**
The answer to a request for `/api/*`, from the store that `client` reads. A failed store request
answers 502 with its operation and status, and any other failure 500: no answer carries a token,
a store body or an error message from elsewhere.
*/
export async function handleApiRequest(
  request: Request,
  client: StateStoreClient,
): Promise<Response> {
  if (request.method !== "GET") {
    return json({ error: "Method not allowed" }, 405, { allow: "GET" });
  }
  const url = new URL(request.url);
  try {
    switch (url.pathname) {
      case "/api/health": {
        const version = await client.version().catch(() => null);
        return json(
          { ok: version !== null, stateStoreVersion: version },
          version === null ? 503 : 200,
        );
      }
      case "/api/stacks":
        return json({ stacks: await client.stacks() });
      case "/api/stages": {
        const stack = storeName(url, "stack");
        if (stack instanceof Response) {
          return stack;
        }
        return json({ stack, stages: await client.stages(stack) });
      }
      case "/api/stage": {
        const named = stageOf(url);
        if (named instanceof Response) {
          return named;
        }
        const { stack, stage } = named;
        const [fqns, output] = await Promise.all([
          client.resources(stack, stage),
          client.output(stack, stage),
        ]);
        const page = fqns.slice(0, MAX_ROWS_PER_REQUEST);
        const rows = (await client.rows(stack, stage, page)).map(rowRecord);
        const { outputUrls, samebaseMeta } = stageOutput(output);
        const lastFqn = page.at(-1);
        return json(
          fqns.length <= MAX_ROWS_PER_REQUEST || lastFqn === undefined
            ? {
                complete: true,
                ...assembleStagePayload({ stack, stage, rows, outputUrls, samebaseMeta }),
              }
            : {
                complete: false,
                stack,
                stage,
                totalResources: fqns.length,
                nextAfter: lastFqn,
                outputUrls,
                samebaseMeta,
                rows,
              },
        );
      }
      case "/api/stage/rows": {
        const named = stageOf(url);
        if (named instanceof Response) {
          return named;
        }
        const { stack, stage } = named;
        const after = url.searchParams.get("after");
        const limit = count(url, "limit", MAX_ROWS_PER_REQUEST);
        if (after === null || after === "") {
          return badRequest("The query parameter after is missing");
        }
        if (limit === null) {
          return badRequest("The query parameter limit is a non-negative integer");
        }
        const batchLimit = Math.min(Math.max(limit, 1), MAX_ROWS_PER_REQUEST);
        const fqns = await client.resources(stack, stage);
        const remaining = fqns.filter((fqn) => fqn > after);
        const page = remaining.slice(0, batchLimit);
        const rows = (await client.rows(stack, stage, page)).map(rowRecord);
        const lastFqn = page.at(-1);
        return json({
          stack,
          stage,
          after,
          totalResources: fqns.length,
          nextAfter: remaining.length > page.length && lastFqn !== undefined ? lastFqn : null,
          rows,
        });
      }
      default:
        return json({ error: "Not found" }, 404);
    }
  } catch (error) {
    if (error instanceof StateStoreError) {
      console.error(error.message);
      return json(
        {
          error: "The state store request failed",
          operation: error.operation,
          status: error.status,
        },
        502,
      );
    }
    // A fixed text: the name or message of an error, such as one of JSON.parse, can quote what it read.
    console.error("The dashboard API failed with an unexpected error");
    return json({ error: "The dashboard failed" }, 500);
  }
}
