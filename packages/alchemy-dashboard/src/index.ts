// The dashboard as an Effect that an app's own Worker completes with two layers: an `AlchemyState`
// that reads the stacks, and a `Gate` that says who may read them. `./cloudflare` has both for
// Cloudflare: `CloudflareStateStore`, and `AccessGate` or `PublicGate`.
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Option from "effect/Option";
import { apiResponse, json } from "./router.ts";
import { AlchemyState, Gate } from "./services.ts";

export { AlchemyState, Gate, StateStoreError } from "./services.ts";

/**
The dashboard's Worker: `{ fetch }` for `/api/*`, which Cloudflare runs before the static assets of
`dashboardWorkerProps`. It answers 403 to a request that the gate refuses, before it reads any state.
*/
export const alchemyDashboard = () =>
  Effect.gen(function* () {
    const state = yield* AlchemyState;
    const gate = yield* Gate;
    return {
      fetch: Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const url = Option.getOrUndefined(HttpServerRequest.toURL(request));
        if (url === undefined || !url.pathname.startsWith("/api/")) {
          return HttpServerResponse.text("Not found", { status: 404 });
        }
        const allowed = yield* gate
          .allows(request)
          .pipe(Effect.catchCause(() => Effect.succeed(false)));
        if (!allowed) {
          return json({ error: "Forbidden" }, 403);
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
