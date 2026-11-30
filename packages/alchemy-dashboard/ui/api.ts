import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import { assembleStagePayload } from "../src/sanitize.ts";
import {
  Session,
  StageAnswer,
  StageRows,
  Stacks,
  Stages,
  type StagePayload,
} from "../src/schema.ts";

/** The text of a failed answer of the dashboard API (src/router.ts). */
function failure(status: number, body: unknown) {
  if (typeof body !== "object" || body === null || !("error" in body)) {
    return `The dashboard API answered ${status}`;
  }
  const upstream = "status" in body && typeof body.status === "number" ? body.status : null;
  if (upstream === 401) {
    return "The state store refused the dashboard's token (401). Check the token secret's name.";
  }
  return `${String(body.error)}${upstream === null ? "" : ` (${upstream})`}`;
}

/** The answer of `path` as `schema` gives it. Any other answer fails with what to do about it. */
async function getJson<S extends Schema.ConstraintDecoder<unknown>>(
  path: string,
  schema: S,
  signal?: AbortSignal,
): Promise<S["Type"]> {
  const response = await fetch(path, {
    headers: { accept: "application/json" },
    signal: signal ?? null,
  });
  const type = response.headers.get("content-type") ?? "";
  const body: unknown = type.startsWith("application/json")
    ? await response.json().catch(() => undefined)
    : undefined;
  if (!response.ok) {
    throw new Error(failure(response.status, body));
  }
  if (body === undefined) {
    // Cloudflare Access answers with its login page when the session has ended.
    throw new Error(
      type.startsWith("application/json")
        ? "The dashboard API answered with JSON that does not parse. Reload the page."
        : "The dashboard API answered with a page instead of JSON, such as the Cloudflare Access login page. Reload the page to sign in again.",
    );
  }
  const decoded = Schema.decodeUnknownExit(schema)(body);
  if (Exit.isFailure(decoded)) {
    throw new Error(
      "The dashboard API answered with JSON of another shape. Reload the page, and deploy the dashboard again if it stays.",
    );
  }
  return decoded.value;
}

/** `path` with `params`, on the page's own origin. */
const query = (path: string, params: Record<string, string>) => {
  const url = new URL(path, "https://dashboard.invalid");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return `${url.pathname}${url.search}`;
};

export const getSession = (signal: AbortSignal) => getJson("/api/session", Session, signal);

export const getStacks = (signal: AbortSignal) => getJson("/api/stacks", Stacks, signal);

export const getStages = (stack: string) => getJson(query("/api/stages", { stack }), Stages);

/** A whole stage: one request for a small stage, else one more for each batch of its rows. */
export async function getStage(
  stack: string,
  stage: string,
  signal: AbortSignal,
): Promise<StagePayload> {
  const first = await getJson(query("/api/stage", { stack, stage }), StageAnswer, signal);
  if (first.complete) {
    return first;
  }
  const byFqn = new Map(first.rows.map((row) => [row.fqn, row] as const));
  for (let after: string | null = first.nextAfter; after !== null;) {
    // The type stops the loop's narrowing of `after` from reading this assignment's own type.
    const batch: typeof StageRows.Type = await getJson(
      query("/api/stage/rows", { stack, stage, after }),
      StageRows,
      signal,
    );
    for (const row of batch.rows) {
      byFqn.set(row.fqn, row);
    }
    after = batch.nextAfter;
  }
  return assembleStagePayload({
    stack,
    stage,
    rows: [...byFqn.values()],
    outputUrls: first.outputUrls,
    samebaseMeta: first.samebaseMeta,
  });
}
