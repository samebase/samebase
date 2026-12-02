import { Router } from "@effect/ui";
import { HtmlLocator, HtmlPlay, TestMediaQueries } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import { TestClock } from "effect/testing";
import { fleetStage } from "../dev/fixtures.ts";
import { mockStateStore, serveDashboard, storeClient } from "../dev/mockStateStore.ts";
import { App } from "./App.ts";
import { DashboardRoute } from "./routes.ts";
import { DEFAULT_PANES } from "./settings.ts";

// The whole page on TestHost: its HTTP client is the Worker's router over the mock store, and the
// TestClock owns time.
describe("App as a Play", () => {
  it.effect(
    "live: reads with 304s, shows a change, reads nothing while hidden, and turns off after 3 quiet minutes",
    () =>
      Effect.gen(function* () {
        let rows = fleetStage(2).map((row) =>
          row.fqn === "Worker 01" ? { ...row, status: "creating" } : row,
        );
        const state = storeClient(
          mockStateStore({
            "acme/fleet": {
              prod: {
                get rows() {
                  return rows;
                },
              },
            },
          }),
        );
        const answers: string[] = [];
        // The browser resolves the client's paths against the page.
        const client = HttpClient.make((request, url) =>
          Effect.promise(async () => {
            const response = await serveDashboard(
              new Request(url, { headers: request.headers }),
              state,
            );
            answers.push(`${url.pathname} ${response.status}`);
            return HttpClientResponse.fromWeb(request, response);
          }),
        ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("https://dashboard.example")));
        const history = Router.memoryHistory("/?stack=acme%2Ffleet&stage=prod");
        const stageReads = () => answers.filter((answer) => answer.startsWith("/api/stage "));

        const play = yield* HtmlPlay.make(App, {
          route: DashboardRoute.Dashboard({
            params: { "*": "" },
            search: { stack: "acme/fleet", stage: "prod" },
          }),
          initialTheme: null,
          initialPanes: DEFAULT_PANES,
          initialFoldedGroups: [],
          initialBoxChanges: {},
          initialPhone: false,
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              Router.memory({ routes: DashboardRoute, history }),
              Layer.succeed(HttpClient.HttpClient, client),
              KeyValueStore.layerMemory,
              TestMediaQueries.layer,
            ),
          ),
        );
        const live = HtmlLocator.role("button", { name: "Live" });
        /** Moves the clock, then lets the reads that it started answer. */
        const wait = (duration: `${number} seconds`) =>
          Effect.andThen(TestClock.adjust(duration), TestHost.settle);

        // The row in progress turns live on, in the address too.
        yield* play.expect(live).toHaveAttribute("aria-pressed", "true");
        assert.strictEqual(history.entries().at(-1), "/?stack=acme%2Ffleet&stage=prod&live=true");
        assert.deepStrictEqual(stageReads(), ["/api/stage 200"]);

        // Each read 2 s after the last answer; an unchanged stage answers 304.
        yield* wait("1 seconds");
        assert.strictEqual(stageReads().length, 1);
        yield* wait("1 seconds");
        yield* wait("2 seconds");
        assert.deepStrictEqual(stageReads(), [
          "/api/stage 200",
          "/api/stage 304",
          "/api/stage 304",
        ]);
        yield* play.expect(Locator.text("creating")).toExist();

        rows = fleetStage(2);
        yield* wait("2 seconds");
        yield* play.expect(Locator.text("creating")).toBeAbsent();
        assert.strictEqual(stageReads().at(-1), "/api/stage 200");

        // A hidden page reads nothing.
        const before = stageReads().length;
        yield* TestHost.setVisible(false).pipe(Effect.andThen(TestHost.settle));
        yield* wait("60 seconds");
        assert.strictEqual(stageReads().length, before);
        yield* TestHost.setVisible(true).pipe(Effect.andThen(TestHost.settle));
        yield* wait("2 seconds");
        assert.deepStrictEqual(stageReads().slice(before), ["/api/stage 304"]);

        // 3 minutes after the page came back with no change, live turns off and reads stop.
        yield* wait("176 seconds");
        yield* play.expect(live).toHaveAttribute("aria-pressed", "true");
        yield* wait("2 seconds");
        yield* play.expect(live).toHaveAttribute("aria-pressed", "false");
        assert.strictEqual(history.entries().at(-1), "/?stack=acme%2Ffleet&stage=prod");
        const after = stageReads().length;
        yield* wait("60 seconds");
        assert.strictEqual(stageReads().length, after);
        // Live reads only the stage.
        assert.deepStrictEqual(
          answers.filter((answer) => !answer.startsWith("/api/stage ")).sort(),
          ["/api/session 200", "/api/stacks 200", "/api/stages 200", "/api/ui-state 404"],
        );
      }).pipe(Effect.provide(TestHost.layer())),
  );
});
