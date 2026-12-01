// The dashboard API of src/router.ts, read over HTTP with the Schemas of src/schema.ts.
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import { assembleStagePayload } from "../src/sanitize.ts";
import {
  Session,
  StageAnswer,
  StageRows,
  Stacks,
  Stages,
  type StagePayload,
} from "../src/schema.ts";

/** A failed answer of the dashboard API, with what to do about it. */
export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", {
  message: Schema.String,
}) {}

const ErrorBody = Schema.Struct({ error: Schema.String, status: Schema.optional(Schema.Number) });
const readErrorBody = Schema.decodeUnknownOption(ErrorBody);

/** The text of a failed answer: the router's `error`, and the store's status when it gave one. */
function failure(status: number, body: Option.Option<unknown>) {
  const error = Option.flatMap(body, readErrorBody);
  if (Option.isNone(error)) {
    return `The dashboard API answered ${status}`;
  }
  const upstream = error.value.status;
  if (upstream === 401) {
    return "The state store refused the dashboard's token (401). Check the token secret's name.";
  }
  return `${error.value.error}${upstream === undefined ? "" : ` (${upstream})`}`;
}

/** The answer of `path` as `schema` gives it. Any other answer fails with what to do about it. */
const getJson = <S extends Schema.ConstraintDecoder<unknown>>(
  client: HttpClient.HttpClient,
  path: string,
  schema: S,
  urlParams: Record<string, string> = {},
) =>
  Effect.gen(function* () {
    const response = yield* client.get(path, {
      urlParams,
      headers: { accept: "application/json" },
    });
    const json = (response.headers["content-type"] ?? "").startsWith("application/json");
    const body = json ? yield* Effect.option(response.json) : Option.none();
    if (response.status < 200 || response.status >= 300) {
      return yield* new ApiError({ message: failure(response.status, body) });
    }
    if (Option.isNone(body)) {
      // Cloudflare Access answers with its login page when the session has ended.
      return yield* new ApiError({
        message: json
          ? "The dashboard API answered with JSON that does not parse. Reload the page."
          : "The dashboard API answered with a page instead of JSON, such as the Cloudflare Access login page. Reload the page to sign in again.",
      });
    }
    return yield* Schema.decodeUnknownEffect(schema)(body.value).pipe(
      Effect.mapError(
        () =>
          new ApiError({
            message:
              "The dashboard API answered with JSON of another shape. Reload the page, and deploy the dashboard again if it stays.",
          }),
      ),
    );
  }).pipe(
    Effect.catchTag(["HttpClientError"], (error) =>
      Effect.fail(new ApiError({ message: error.message })),
    ),
  );

export class DashboardApi extends Context.Service<
  DashboardApi,
  {
    readonly session: Effect.Effect<typeof Session.Type, ApiError>;
    readonly stacks: Effect.Effect<typeof Stacks.Type, ApiError>;
    readonly stages: (stack: string) => Effect.Effect<typeof Stages.Type, ApiError>;
    /** A whole stage: one request for a small stage, else one more for each batch of its rows. */
    readonly stage: (stack: string, stage: string) => Effect.Effect<StagePayload, ApiError>;
  }
>()("alchemy-dashboard/DashboardApi") {
  static readonly layerHttp = Layer.effect(
    DashboardApi,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return DashboardApi.of({
        session: getJson(client, "/api/session", Session),
        stacks: getJson(client, "/api/stacks", Stacks),
        stages: (stack) => getJson(client, "/api/stages", Stages, { stack }),
        stage: (stack, stage) =>
          Effect.gen(function* () {
            const first = yield* getJson(client, "/api/stage", StageAnswer, { stack, stage });
            if (first.complete) {
              return first;
            }
            const byFqn = new Map(first.rows.map((row) => [row.fqn, row] as const));
            for (let after: string | null = first.nextAfter; after !== null;) {
              // The type stops the loop's narrowing of `after` from reading this assignment's own type.
              const batch: typeof StageRows.Type = yield* getJson(
                client,
                "/api/stage/rows",
                StageRows,
                { stack, stage, after },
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
          }),
      });
    }),
  );
}
