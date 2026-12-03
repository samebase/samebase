import { Router } from "@effect/ui";
import { HtmlLocator, HtmlPlay, TestMediaQueries } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import { TestClock } from "effect/testing";
import { fleetStage } from "../dev/fixtures.ts";
import {
  memoryUiState,
  mockStateStore,
  openGate,
  serveDashboard,
  storeClient,
} from "../dev/mockStateStore.ts";
import type { AlchemyState, Gate, UiState } from "../src/services.ts";
import { App } from "./App.ts";
import { DashboardRoute, stageRoute } from "./routes.ts";
import { DEFAULT_PANES } from "./settings.ts";

/** The page's HTTP client: the Worker's router, which records each answer in `answers`. */
const routerClient = (
  state: AlchemyState["Service"],
  answers: string[] = [],
  gate?: Gate["Service"],
  uiState?: UiState["Service"],
) =>
  // The browser resolves the client's paths against the page.
  HttpClient.make((request, url) =>
    Effect.promise(async () => {
      const response = await serveDashboard(
        new Request(url, { headers: request.headers }),
        state,
        gate,
        uiState,
      );
      answers.push(`${url.pathname} ${response.status}`);
      return HttpClientResponse.fromWeb(request, response);
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("https://dashboard.example")));

/** The page at the address of `route`, over `client`, with its Router and history. */
const playAt = (
  route: DashboardRoute,
  client: HttpClient.HttpClient,
  openStacks: ReadonlyArray<string> = [],
) => {
  const history = Router.memoryHistory(DashboardRoute.print(route));
  return Effect.gen(function* () {
    // Built in the test's scope: the Router keeps hearing the history until the test ends.
    const context = yield* Layer.build(
      Layer.mergeAll(
        Router.memory({ routes: DashboardRoute, history }),
        Layer.succeed(HttpClient.HttpClient, client),
        KeyValueStore.layerMemory,
        TestMediaQueries.layer,
      ),
    );
    const play = yield* HtmlPlay.make(App, {
      route,
      initialTheme: null,
      initialPanes: DEFAULT_PANES,
      initialStackList: { foldedGroups: [], openStacks },
      initialBoxChanges: {},
      initialPhone: false,
    }).pipe(Effect.provideContext(context));
    return { play, history, router: Context.get(context, Router.Router) };
  });
};

// The whole page on TestHost: its HTTP client is the Worker's router over the mock store, and the
// TestClock owns time.
describe("App as a Play", () => {
  it.effect(
    "opens the stacks of the person's saved stack list, and not the stack of the address",
    () =>
      Effect.gen(function* () {
        const state = storeClient(
          mockStateStore({
            "acme/fleet": { prod: { rows: fleetStage(1) } },
            "acme/web": { prod: { rows: fleetStage(1) }, dev: { rows: fleetStage(1) } },
          }),
        );
        const uiState = memoryUiState();
        yield* uiState.setPersonal("ada", {
          stackList: { foldedGroups: [], openStacks: ["acme/web"] },
        });
        const { play } = yield* playAt(
          stageRoute("acme/fleet", "prod"),
          routerClient(state, [], openGate(undefined, "ada"), uiState),
        );
        yield* play
          .expect(HtmlLocator.role("button", { name: "web" }))
          .toHaveAttribute("aria-expanded", "true");
        yield* play.expect(HtmlLocator.role("link", { name: "dev" })).toExist();
        yield* play
          .expect(HtmlLocator.role("button", { name: "fleet" }))
          .toHaveAttribute("aria-expanded", "false");
      }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect(
    "a followed stage link adds an entry: Back shows the stage before, Forward the next",
    () =>
      Effect.gen(function* () {
        const state = storeClient(
          mockStateStore({
            "acme/web": { prod: { rows: fleetStage(1) }, dev: { rows: fleetStage(1) } },
          }),
        );
        const { play, history, router } = yield* playAt(
          stageRoute("acme/web", "prod"),
          routerClient(state),
          ["acme/web"],
        );
        const shown = (stage: string) =>
          play
            .expect(HtmlLocator.role("link", { name: stage }))
            .toHaveAttribute("aria-current", "page");
        yield* shown("prod");
        // What `BrowserRouter` does with a plain click on the link.
        yield* router.navigate(DashboardRoute.print(stageRoute("acme/web", "dev")));
        yield* TestHost.settle;
        yield* shown("dev");
        assert.deepStrictEqual(history.entries(), ["/stack/acme/web/prod", "/stack/acme/web/dev"]);
        history.go(-1);
        yield* TestHost.settle;
        yield* shown("prod");
        history.go(1);
        yield* TestHost.settle;
        yield* shown("dev");
      }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("a box's details have an address: opening pushes it, and Close goes Back", () =>
    Effect.gen(function* () {
      const state = storeClient(mockStateStore({ "acme/web": { prod: { rows: fleetStage(1) } } }));
      const { play, history } = yield* playAt(stageRoute("acme/web", "prod"), routerClient(state));
      const details = HtmlLocator.role("complementary", { name: "Worker 00 details" });
      const open = () =>
        Effect.andThen(play.click(HtmlLocator.role("button", { name: "Worker 00" })), () =>
          play.expect(details).toExist(),
        );
      const close = () =>
        Effect.andThen(play.click(HtmlLocator.role("button", { name: "Close" })), () =>
          play.expect(details).toBeAbsent(),
        );
      yield* open();
      assert.deepStrictEqual(history.entries(), [
        "/stack/acme/web/prod",
        "/stack/acme/web/prod?box=Worker+00",
      ]);
      yield* close();
      assert.strictEqual(history.index(), 0);
      // Forward opens them again, and Close still goes Back.
      history.go(1);
      yield* TestHost.settle;
      yield* play.expect(details).toExist();
      yield* close();
      assert.strictEqual(history.index(), 0);
      assert.strictEqual(history.entries().length, 2);
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("the first stage picked on a bare address takes its place in history", () =>
    Effect.gen(function* () {
      const state = storeClient(
        mockStateStore({ "acme/fleet": { prod: { rows: fleetStage(1) } } }),
      );
      const { play, history } = yield* playAt(
        DashboardRoute.Dashboard({ params: { "*": "" }, search: {} }),
        routerClient(state),
      );
      yield* play
        .expect(HtmlLocator.role("link", { name: "prod" }))
        .toHaveAttribute("aria-current", "page");
      assert.deepStrictEqual(history.entries(), ["/stack/acme/fleet/prod"]);
    }).pipe(Effect.provide(TestHost.layer())),
  );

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
        const stageReads = () => answers.filter((answer) => answer.startsWith("/api/stage "));
        const { play, history } = yield* playAt(
          stageRoute("acme/fleet", "prod"),
          routerClient(state, answers),
        );
        const live = HtmlLocator.role("button", { name: "Live" });
        /** Moves the clock, then lets the reads that it started answer. */
        const wait = (duration: `${number} seconds`) =>
          Effect.andThen(TestClock.adjust(duration), TestHost.settle);

        // The row in progress turns live on, in the address too.
        yield* play.expect(live).toHaveAttribute("aria-pressed", "true");
        assert.strictEqual(history.entries().at(-1), "/stack/acme/fleet/prod?live=true");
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
        assert.strictEqual(history.entries().at(-1), "/stack/acme/fleet/prod");
        const after = stageReads().length;
        yield* wait("60 seconds");
        assert.strictEqual(stageReads().length, after);
        // Live reads only the stage.
        assert.deepStrictEqual(
          answers.filter((answer) => !answer.startsWith("/api/stage ")).sort(),
          ["/api/health 200", "/api/session 200", "/api/stacks 200", "/api/ui-state 404"],
        );
      }).pipe(Effect.provide(TestHost.layer())),
  );
});
