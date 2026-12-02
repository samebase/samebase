// The dashboard as an Effect that an app's own Worker completes with two layers: an `AlchemyState`
// that reads the stacks, and a `Gate` that says who may read them. A third, `UiState`, is optional:
// it keeps the UI state on the server. `./cloudflare` has all three for Cloudflare:
// `CloudflareStateStore`, `AccessGate` or `PublicGate`, and `DurableObjectUiState`.
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Option from "effect/Option";
import { apiResponse, json } from "./router.ts";
import { AlchemyState, Gate, UiState } from "./services.ts";
import { uiStateResponse } from "./uiStateRoutes.ts";

export {
  AlchemyState,
  type Caller,
  Gate,
  StateStoreError,
  UiState,
  UiStateError,
} from "./services.ts";

/**
The dashboard's Worker: `{ fetch }` for `/api/*`, which Cloudflare runs before the static assets of
`dashboardWorkerProps`. It answers 403 to a request that the gate refuses, before it reads any state.
*/
export const alchemyDashboard = () =>
  Effect.gen(function* () {
    const state = yield* AlchemyState;
    const gate = yield* Gate;
    const uiState = Option.getOrUndefined(yield* Effect.serviceOption(UiState));
    return {
      fetch: Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const url = Option.getOrUndefined(HttpServerRequest.toURL(request));
        if (url === undefined || !url.pathname.startsWith("/api/")) {
          return HttpServerResponse.text("Not found", { status: 404 });
        }
        const caller = yield* gate
          .admits(request)
          .pipe(Effect.catchCause(() => Effect.succeed(undefined)));
        if (caller === undefined) {
          return json({ error: "Forbidden" }, 403);
        }
        if (url.pathname === "/api/ui-state" || url.pathname.startsWith("/api/ui-state/")) {
          return yield* uiStateResponse(request, url, uiState, caller.person);
        }
        return yield* apiResponse(
          url,
          request.method,
          state,
          gate.signOut ?? null,
          request.headers["if-none-match"],
        );
      }),
    };
  });
