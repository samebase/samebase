import { Component, Router } from "@effect/ui";
import { HtmlCommand } from "@effect/ui/html";
import { Story } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { fleetStage } from "../dev/fixtures.ts";
import { assembleStagePayload, parseWithoutSecretValues, rowRecord } from "../src/sanitize.ts";
import {
  AppMessage,
  AppNoDeps,
  CheckStage,
  LoadUiState,
  PutBoxChanges,
  PutStackList,
  ReloadStage,
  SaveBoxChanges,
  SaveStackList,
  SavePanes,
} from "./App.ts";
import { DashboardRoute } from "./routes.ts";
import { DEFAULT_PANES } from "./settings.ts";

const route = (search: { stack?: string; stage?: string; live?: true }) =>
  DashboardRoute.Dashboard({ params: { "*": "" }, search });

const stageOf = (rows: ReadonlyArray<{ fqn: string }>) =>
  assembleStagePayload({
    stack: "acme/fleet",
    stage: "prod",
    rows: rows.map((row) =>
      rowRecord({ fqn: row.fqn, state: parseWithoutSecretValues(JSON.stringify(row)) }),
    ),
    outputUrls: [],
    run: null,
  });

const fleet = { stack: "acme/fleet", stage: "prod" } as const;
const settled = stageOf(fleetStage(2));
const creating = stageOf(
  fleetStage(2).map((row) => (row.fqn === "Worker 01" ? { ...row, status: "creating" } : row)),
);

const props = (phone: boolean) => ({
  route: route({}),
  initialTheme: null,
  initialPanes: DEFAULT_PANES,
  initialStackList: { foldedGroups: [], openStacks: [] },
  initialBoxChanges: {},
  initialPhone: phone,
});

describe("App", () => {
  it.effect(
    "on a phone: a picked stage goes into the address and shows the diagram, a box its details",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(AppNoDeps, props(true));
        // A page opens on the stage.
        s.resolve(LoadUiState, AppMessage.FailedLoadUiState())
          .expectExact(HtmlCommand.ScrollIntoView)
          .resolve(HtmlCommand.ScrollIntoView, { found: true })
          .loaded("stacks", { stacks: ["acme/fleet"] })
          .send(AppMessage.ResizedLayout({ width: 390 }))
          .send(AppMessage.ScrolledCarousel({ left: 0 }))
          .resolve(SavePanes, Component.noop);
        assert.strictEqual(s.model.panes.mobilePane, "left");

        s.send(AppMessage.PickedStackList({ stack: "acme/fleet", stage: "prod" })).expectExact(
          SavePanes,
          HtmlCommand.ScrollIntoView,
          Router.PatchSearch,
          ReloadStage,
        );
        assert.deepStrictEqual(
          s.pending.map(({ command }) => command.args),
          [
            { panes: { ...DEFAULT_PANES, mobilePane: "main" } },
            s.pending[1]?.command.args,
            {
              route: route({}),
              patch: { stack: "acme/fleet", stage: "prod", live: undefined },
              history: "replace",
              scroll: false,
            },
            fleet,
          ],
        );
        s.resolve(SavePanes, Component.noop)
          .resolve(HtmlCommand.ScrollIntoView, { found: true })
          .resolve(Router.PatchSearch, "navigated")
          .resolve(ReloadStage, Component.noop)
          // The new route comes back from the Router.
          .send(AppMessage.ChangedRoute({ route: route(fleet) }))
          .loaded("stage", settled)
          .send(AppMessage.RequestedSelectDiagram({ box: "Worker 00" }))
          .resolve(SavePanes, Component.noop)
          .resolve(HtmlCommand.ScrollIntoView, { found: true });
        assert.strictEqual(s.model.panes.mobilePane, "right");
        assert.strictEqual(s.model.selectedBox, "Worker 00");

        // The list is 320 px wide, so the stage snaps at 320 and the details at 640.
        s.send(AppMessage.ScrolledCarousel({ left: 300 })).resolve(SavePanes, Component.noop);
        assert.strictEqual(s.model.panes.mobilePane, "main");
        s.send(AppMessage.ScrolledCarousel({ left: 630 })).resolve(SavePanes, Component.noop);
        assert.strictEqual(s.model.panes.mobilePane, "right");

        s.send(AppMessage.RequestedCloseInspector())
          .resolve(SavePanes, Component.noop)
          .resolve(HtmlCommand.ScrollIntoView, { found: true });
        assert.strictEqual(s.model.panes.mobilePane, "main");
        assert.strictEqual(s.model.selectedBox, null);
      }),
  );

  it.effect(
    "on a phone: opens on the saved list, and a scroll before the width is known saves nothing",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(AppNoDeps, {
          ...props(true),
          initialPanes: { ...DEFAULT_PANES, mobilePane: "left" },
        });
        s.resolve(LoadUiState, AppMessage.FailedLoadUiState()).expectExact(
          HtmlCommand.ScrollIntoView,
        );
        assert.deepInclude(s.pending[0]?.command.args, {
          options: { behavior: "instant", block: "nearest", inline: "start" },
        });
        s.resolve(HtmlCommand.ScrollIntoView, { found: true })
          .loaded("stacks", { stacks: [] })
          .send(AppMessage.ScrolledCarousel({ left: 320 }))
          .expectNone();
        assert.strictEqual(s.model.panes.mobilePane, "left");
      }),
  );

  it.effect(
    "on a desktop: the list closes and opens, and the side panes resize within bounds",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(AppNoDeps, props(false));
        s.resolve(LoadUiState, AppMessage.FailedLoadUiState())
          .loaded("stacks", { stacks: [] })
          .send(AppMessage.ResizedLayout({ width: 1280 }))
          .send(AppMessage.RequestedCloseStackList())
          .resolve(SavePanes, Component.noop);
        assert.isFalse(s.model.panes.leftDesktopOpen);
        s.send(AppMessage.RequestedStacksSummaryBar()).resolve(SavePanes, Component.noop);
        assert.isTrue(s.model.panes.leftDesktopOpen);

        // A drag goes no further than the stage's minimum of 160 px, or the list's own minimum.
        s.send(AppMessage.PressedHandle({ side: "left", x: 288 })).send(
          AppMessage.MovedHandle({ x: 2000 }),
        );
        assert.strictEqual(s.model.panes.leftDesktopWidthPx, 1280 - 160);
        s.send(AppMessage.MovedHandle({ x: 0 }));
        assert.strictEqual(s.model.panes.leftDesktopWidthPx, 160);
        s.send(AppMessage.ReleasedHandle()).expectExact(SavePanes);
        assert.deepStrictEqual(s.pending[0]?.command.args, {
          panes: { ...DEFAULT_PANES, leftDesktopWidthPx: 160 },
        });
        s.resolve(SavePanes, Component.noop)
          .send(AppMessage.PressedHandleKey({ side: "left", key: "ArrowRight", shift: true }))
          .resolve(SavePanes, Component.noop);
        assert.strictEqual(s.model.panes.leftDesktopWidthPx, 160 + 96);
      }),
  );

  it.effect("the server's UI state replaces this device's, and each change goes to both", () =>
    Effect.gen(function* () {
      const local = { dx: 1, dy: 1, width: null, height: null };
      const shared = { dx: 40, dy: 0, width: 300, height: null };
      const saved = { foldedGroups: ["acme"], openStacks: ["acme/web"] };
      const s = yield* Story.make(AppNoDeps, {
        ...props(false),
        initialStackList: { foldedGroups: ["tools"], openStacks: [] },
        initialBoxChanges: { "acme/web": { "Worker 00": local } },
      });
      // The stack that opens by default is kept on this device only, and the answer replaces it.
      s.loaded("stacks", { stacks: [] })
        .keepPending(LoadUiState)
        .send(AppMessage.RevealedStackList({ stack: "acme/fleet" }))
        .expectExact(LoadUiState, SaveStackList)
        .resolve(SaveStackList, Component.noop)
        .resolve(
          LoadUiState,
          AppMessage.SucceededLoadUiState({
            state: {
              boxes: { "acme/fleet": { "Worker 00": shared } },
              stackList: saved,
              personal: true,
            },
          }),
        )
        .expectExact(SaveBoxChanges, SaveStackList);
      assert.deepStrictEqual(
        s.pending.map(({ command }) => command.args),
        [{ changes: { "acme/fleet": { "Worker 00": shared } } }, { state: saved }],
      );
      assert.deepStrictEqual(s.model.boxChanges, { "acme/fleet": { "Worker 00": shared } });
      assert.deepStrictEqual(s.model.stackList, saved);
      s.resolve(SaveBoxChanges, Component.noop).resolve(SaveStackList, Component.noop);

      // Reset layout removes the stack's entry here and on the server.
      s.send(AppMessage.ChangedBoxesDiagram({ stack: "acme/fleet", changes: {} })).expectExact(
        SaveBoxChanges,
        PutBoxChanges,
      );
      assert.deepStrictEqual(
        s.pending.map(({ command }) => command.args),
        [{ changes: {} }, { stack: "acme/fleet", changes: {} }],
      );
      s.resolve(SaveBoxChanges, Component.noop)
        .resolve(PutBoxChanges, Component.noop)
        .send(AppMessage.RequestedStateStackList({ state: { foldedGroups: [], openStacks: [] } }))
        .expectExact(SaveStackList, PutStackList)
        .resolve(SaveStackList, Component.noop)
        .resolve(PutStackList, Component.noop);
      assert.deepStrictEqual(s.model.stackList, { foldedGroups: [], openStacks: [] });
    }),
  );

  it.effect("a box change made before the server answers is kept and sent after it", () =>
    Effect.gen(function* () {
      const mine = { dx: 8, dy: 0, width: null, height: null };
      const theirs = { dx: 40, dy: 0, width: 300, height: null };
      const s = yield* Story.make(AppNoDeps, props(false));
      s.loaded("stacks", { stacks: [] })
        .keepPending(LoadUiState)
        .send(
          AppMessage.ChangedBoxesDiagram({ stack: "acme/fleet", changes: { "Worker 00": mine } }),
        )
        .resolve(SaveBoxChanges, Component.noop)
        .resolve(
          LoadUiState,
          AppMessage.SucceededLoadUiState({
            state: {
              boxes: { "acme/fleet": { "Worker 00": theirs }, "acme/web": { "Worker 00": theirs } },
              stackList: null,
              personal: true,
            },
          }),
        )
        .expectExact(SaveBoxChanges, PutBoxChanges);
      const boxes = { "acme/web": { "Worker 00": theirs }, "acme/fleet": { "Worker 00": mine } };
      assert.deepStrictEqual(
        s.pending.map(({ command }) => command.args),
        [{ changes: boxes }, { stack: "acme/fleet", changes: { "Worker 00": mine } }],
      );
      assert.deepStrictEqual(s.model.boxChanges, boxes);
      s.resolve(SaveBoxChanges, Component.noop).resolve(PutBoxChanges, Component.noop);
    }),
  );

  /** The args of the Command that writes `live` into the address of `from`. */
  const liveSearch = (from: DashboardRoute, live: true | undefined) => ({
    route: from,
    patch: { live },
    history: "replace",
    scroll: false,
  });

  /** The Subscriptions of the live view: the next read and the end of the quiet time. */
  const liveKeys = (s: { subscriptions: ReadonlyArray<string> }) =>
    s.subscriptions.filter((key) => key.startsWith("live"));

  it.effect(
    "live: a row in progress turns it on in the address, and each read waits for the last answer",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(AppNoDeps, { ...props(false), route: route(fleet) });
        s.resolve(LoadUiState, AppMessage.FailedLoadUiState())
          .loaded("stacks", { stacks: ["acme/fleet"] })
          .loaded("stage", creating)
          .expectExact(Router.PatchSearch);
        assert.deepStrictEqual(s.pending[0]?.command.args, liveSearch(route(fleet), true));
        s.resolve(Router.PatchSearch, "navigated").send(
          AppMessage.ChangedRoute({ route: route({ ...fleet, live: true }) }),
        );
        assert.deepStrictEqual(liveKeys(s), ["live:2000", "liveQuiet:0"]);

        // One read at a time: the next waits for this one's answer.
        s.subscription("live:2000", AppMessage.TickedLive()).expectExact(CheckStage);
        assert.deepStrictEqual(s.pending[0]?.command.args, fleet);
        assert.deepStrictEqual(liveKeys(s), ["liveQuiet:0"]);
        // An unchanged answer keeps the quiet time; a changed one starts it again.
        s.resolve(CheckStage, AppMessage.SucceededCheckStage({ stage: creating, changed: false }));
        assert.deepStrictEqual(liveKeys(s), ["live:2000", "liveQuiet:0"]);
        s.subscription("live:2000", AppMessage.TickedLive()).resolve(
          CheckStage,
          AppMessage.SucceededCheckStage({ stage: settled, changed: true }),
        );
        assert.deepStrictEqual(liveKeys(s), ["live:2000", "liveQuiet:1"]);

        // A hidden page reads nothing, and its quiet time stops.
        s.subscription(
          "@effect/ui/html/visibility",
          AppMessage.ChangedVisibility({ visible: false }),
        );
        assert.deepStrictEqual(liveKeys(s), []);
        s.subscription(
          "@effect/ui/html/visibility",
          AppMessage.ChangedVisibility({ visible: true }),
        );

        // A failed read keeps live on and waits longer, up to 30 s; an answer ends the wait.
        for (const wait of [2000, 4000, 8000, 16000, 30000]) {
          s.subscription(`live:${wait}`, AppMessage.TickedLive()).resolve(
            CheckStage,
            AppMessage.FailedCheckStage({ stage: settled }),
          );
        }
        assert.deepStrictEqual(liveKeys(s), ["live:30000", "liveQuiet:1"]);
        s.subscription("live:30000", AppMessage.TickedLive()).resolve(
          CheckStage,
          AppMessage.SucceededCheckStage({ stage: settled, changed: false }),
        );
        assert.deepStrictEqual(liveKeys(s), ["live:2000", "liveQuiet:1"]);

        // 3 minutes without a change turn live off, though the row is still in progress.
        s.subscription("liveQuiet:1", AppMessage.TimedOutLive()).expectExact(Router.PatchSearch);
        assert.deepStrictEqual(
          s.pending[0]?.command.args,
          liveSearch(route({ ...fleet, live: true }), undefined),
        );
        s.resolve(Router.PatchSearch, "navigated").send(
          AppMessage.ChangedRoute({ route: route(fleet) }),
        );
        assert.deepStrictEqual(liveKeys(s), []);
      }),
  );

  it.effect(
    "live: the button turns it on and off, and the details of a box that goes away close",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(AppNoDeps, { ...props(false), route: route(fleet) });
        s.resolve(LoadUiState, AppMessage.FailedLoadUiState())
          .loaded("stacks", { stacks: ["acme/fleet"] })
          .loaded("stage", settled);
        assert.deepStrictEqual(liveKeys(s), []);
        s.send(AppMessage.RequestedLiveSummaryBar({ live: true })).expectExact(Router.PatchSearch);
        assert.deepStrictEqual(s.pending[0]?.command.args, liveSearch(route(fleet), true));
        s.resolve(Router.PatchSearch, "navigated")
          .send(AppMessage.ChangedRoute({ route: route({ ...fleet, live: true }) }))
          .send(AppMessage.RequestedSelectDiagram({ box: "Worker 01" }))
          .subscription("live:2000", AppMessage.TickedLive())
          .resolve(
            CheckStage,
            AppMessage.SucceededCheckStage({ stage: stageOf(fleetStage(1)), changed: true }),
          )
          // The runtime writes the answer into the query.
          .loaded("stage", stageOf(fleetStage(1)));
        assert.strictEqual(s.model.selectedBox, null);

        s.send(AppMessage.RequestedLiveSummaryBar({ live: false })).expectExact(Router.PatchSearch);
        assert.deepStrictEqual(
          s.pending[0]?.command.args,
          liveSearch(route({ ...fleet, live: true }), undefined),
        );
        s.resolve(Router.PatchSearch, "navigated");
      }),
  );
});
