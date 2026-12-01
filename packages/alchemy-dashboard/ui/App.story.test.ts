import { Component, Router } from "@effect/ui";
import { HtmlCommand } from "@effect/ui/html";
import { Story } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { AppMessage, AppNoDeps, ReloadStage, SavePanes } from "./App.ts";
import { DashboardRoute } from "./routes.ts";
import { DEFAULT_PANES } from "./settings.ts";

const route = (search: { stack?: string; stage?: string }) =>
  DashboardRoute.Dashboard({ params: { "*": "" }, search });

const props = (phone: boolean) => ({
  route: route({}),
  initialTheme: null,
  initialPanes: DEFAULT_PANES,
  initialFoldedGroups: [],
  initialPhone: phone,
});

describe("App", () => {
  it.effect(
    "on a phone: a picked stage goes into the address and shows the diagram, a box its details",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(AppNoDeps, props(true));
        // A page opens on the stage.
        s.expectExact(HtmlCommand.ScrollIntoView)
          .resolve(HtmlCommand.ScrollIntoView, { found: true })
          .loaded("stacks", { stacks: ["acme/fleet"] })
          .send(AppMessage.ResizedLayout({ width: 390 }))
          .send(AppMessage.ScrolledCarousel({ left: 0 }));
        assert.strictEqual(s.model.pane, "left");

        s.send(AppMessage.PickedStackList({ stack: "acme/fleet", stage: "prod" })).expectExact(
          HtmlCommand.ScrollIntoView,
          Router.PatchSearch,
          ReloadStage,
        );
        assert.deepStrictEqual(
          s.pending.map(({ command }) => command.args),
          [
            s.pending[0]?.command.args,
            {
              route: route({}),
              patch: { stack: "acme/fleet", stage: "prod" },
              history: "replace",
              scroll: false,
            },
            { stack: "acme/fleet", stage: "prod" },
          ],
        );
        assert.strictEqual(s.model.pane, "main");
        s.resolve(HtmlCommand.ScrollIntoView, { found: true })
          .resolve(Router.PatchSearch, "navigated")
          .resolve(ReloadStage, Component.noop)
          // The new route comes back from the Router.
          .send(AppMessage.ChangedRoute({ route: route({ stack: "acme/fleet", stage: "prod" }) }))
          .send(AppMessage.RequestedSelectDiagram({ box: "Worker" }))
          .resolve(HtmlCommand.ScrollIntoView, { found: true });
        assert.strictEqual(s.model.pane, "right");
        assert.strictEqual(s.model.selectedBox, "Worker");

        // The list is 320 px wide, so the stage snaps at 320 and the details at 640.
        s.send(AppMessage.ScrolledCarousel({ left: 300 }));
        assert.strictEqual(s.model.pane, "main");
        s.send(AppMessage.ScrolledCarousel({ left: 630 }));
        assert.strictEqual(s.model.pane, "right");

        s.send(AppMessage.RequestedCloseInspector()).resolve(HtmlCommand.ScrollIntoView, {
          found: true,
        });
        assert.strictEqual(s.model.pane, "main");
        assert.strictEqual(s.model.selectedBox, null);
      }),
  );

  it.effect(
    "on a desktop: the list closes and opens, and the side panes resize within bounds",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(AppNoDeps, props(false));
        s.loaded("stacks", { stacks: [] })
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
});
