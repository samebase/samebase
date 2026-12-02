// The routes of the UI state that the app's `UiState` keeps: `GET /api/ui-state`, and the writes
// `PUT /api/ui-state/boxes?stack=<stack>` and `PUT /api/ui-state/folded-groups`.
import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Schema from "effect/Schema";
import { badRequest, json, storeName } from "./router.ts";
import type { UiState } from "./services.ts";
import { FoldedGroups, StackBoxChanges } from "./uiStateSchema.ts";

/** The largest body of a write: enough for the box changes of a stack of a few thousand boxes. */
const MAX_BODY = ByteSize.kibibytes(256);

const methodNotAllowed = (allow: string) => json({ error: "Method not allowed" }, 405, { allow });

/**
The answer that refuses a write, or undefined. A write is a `PUT` of JSON from the dashboard's own
page: the browser sends the Access cookie with a request from another site too, but sends a `PUT`
or a JSON body there only after a preflight, which the Worker never allows, and it names that site
in `Origin`.
*/
function refusedWrite(request: HttpServerRequest.HttpServerRequest, url: URL) {
  if (request.method !== "PUT") {
    return methodNotAllowed("PUT");
  }
  const type = (request.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") {
    return json({ error: "The body must be application/json" }, 415);
  }
  // A Worker's request has its whole URL; a path resolves against the `Host` of `url`.
  const own = new URL(request.originalUrl, url).origin;
  const origin = request.headers["origin"];
  return origin === undefined || origin === own ? undefined : json({ error: "Forbidden" }, 403);
}

/** The JSON body of a write as `schema` decodes it, or the 400 or 413 answer. */
const readBody = <S extends Schema.ConstraintDecoder<unknown>>(
  request: HttpServerRequest.HttpServerRequest,
  schema: S,
) =>
  request.text.pipe(
    Effect.provideService(HttpIncomingMessage.MaxBodySize, MAX_BODY),
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(schema))),
    Effect.catchTag("HttpServerError", (error) =>
      Effect.succeed(
        error.reason._tag === "RequestParseError" && error.reason.reason === "BodyTooLarge"
          ? json({ error: "The body is larger than 256 KiB" }, 413)
          : badRequest("The body cannot be read"),
      ),
    ),
    Effect.catchTag("SchemaError", () =>
      Effect.succeed(badRequest("The body is not JSON of the expected shape")),
    ),
  );

const noContent = () =>
  HttpServerResponse.empty({ status: 204, headers: { "cache-control": "no-store" } });

/**
The answer to a request under `/api/ui-state` from `uiState`, the app's layer, or 404 when the app
gave none. `person` is the one that the gate named. A failure answers with a fixed text.
*/
export const uiStateResponse = (
  request: HttpServerRequest.HttpServerRequest,
  url: URL,
  uiState: UiState["Service"] | undefined,
  person: string | null,
) =>
  Effect.gen(function* () {
    if (uiState === undefined) {
      return json({ error: "Not found" }, 404);
    }
    switch (url.pathname) {
      case "/api/ui-state": {
        if (request.method !== "GET") {
          return methodNotAllowed("GET");
        }
        const { boxes, foldedGroups } = yield* uiState.read(person);
        return json({ boxes, foldedGroups, personal: person !== null });
      }
      case "/api/ui-state/boxes": {
        const refused = refusedWrite(request, url);
        if (refused !== undefined) {
          return refused;
        }
        const stack = storeName(url, "stack");
        if (typeof stack !== "string") {
          return stack;
        }
        const changes = yield* readBody(request, StackBoxChanges);
        if (HttpServerResponse.isHttpServerResponse(changes)) {
          return changes;
        }
        yield* uiState.setBoxes(stack, changes);
        return noContent();
      }
      case "/api/ui-state/folded-groups": {
        const refused = refusedWrite(request, url);
        if (refused !== undefined) {
          return refused;
        }
        if (person === null) {
          return json({ error: "The gate names no person to keep folded groups for" }, 409);
        }
        const groups = yield* readBody(request, FoldedGroups);
        if (HttpServerResponse.isHttpServerResponse(groups)) {
          return groups;
        }
        yield* uiState.setFoldedGroups(person, groups);
        return noContent();
      }
      default:
        return json({ error: "Not found" }, 404);
    }
  }).pipe(
    Effect.catchTag("UiStateError", () =>
      Effect.sync(() => {
        console.error("The UI state request failed");
        return json({ error: "The UI state request failed" }, 502);
      }),
    ),
    Effect.catchCause(() =>
      Effect.sync(() => {
        console.error("The dashboard API failed with an unexpected error");
        return json({ error: "The dashboard failed" }, 500);
      }),
    ),
  );
