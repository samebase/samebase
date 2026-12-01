// The stack list on the left, the stage in the middle, and the selected box's details on the right.
// On a desktop the side panes resize by a drag or the arrow keys on a handle, and the list closes and
// opens. On a phone the panes are a horizontal carousel that snaps to each pane.
import { Command, Component, Mount, Router, UiSchema } from "@effect/ui";
import { Html, HtmlCommand, HtmlHead, HtmlSubscription } from "@effect/ui/html";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { DashboardApi } from "./DashboardApi.ts";
import { Diagram } from "./Diagram.ts";
import { Inspector } from "./Inspector.ts";
import {
  clampWidth,
  desktopWidths,
  keyResize,
  Pane,
  paneAt,
  PHONE,
  phoneSideWidth,
  Side,
  sideBounds,
} from "./panes.ts";
import { GetStage, GetStacks } from "./queries.ts";
import { DashboardRoute } from "./routes.ts";
import { Panes, PANES_KEY, Settings, Theme, THEME_KEY } from "./settings.ts";
import { Selection, StackList } from "./StackList.ts";
import { SummaryBar } from "./SummaryBar.ts";

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: DashboardRoute },
  PickedStackList: Selection.fields,
  RequestedCloseStackList: {},
  RequestedSelectDiagram: { box: Schema.NullOr(Schema.String) },
  PickedInspector: { box: Schema.String },
  RequestedCloseInspector: {},
  RequestedRefreshSummaryBar: {},
  RequestedThemeSummaryBar: { dark: Schema.Boolean },
  RequestedStacksSummaryBar: {},
  ChangedViewport: { phone: Schema.Boolean },
  ChangedColorScheme: { dark: Schema.Boolean },
  ScrolledCarousel: { left: Schema.Number },
  ResizedLayout: { width: Schema.Number },
  PressedHandle: { side: Side, x: Schema.Number },
  MovedHandle: { x: Schema.Number },
  ReleasedHandle: {},
  PressedHandleKey: { side: Side, key: Schema.String, shift: Schema.Boolean },
});
type AppMessage = typeof AppMessage.Type;

/** Keeps the theme on this device, as the bare word that index.html's script reads. */
export class SaveTheme extends Command.Service<SaveTheme>()("dashboard/SaveTheme", {
  args: { theme: Theme },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* KeyValueStore.KeyValueStore;
      return ({ theme }) => Effect.ignore(store.set(THEME_KEY, theme));
    }),
  );
}

/** Keeps the desktop panes on this device. Storage can be off: they then last for this page. */
export class SavePanes extends Command.Service<SavePanes>()("dashboard/SavePanes", {
  args: { panes: Panes },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = KeyValueStore.toSchemaStore(yield* KeyValueStore.KeyValueStore, Panes);
      return ({ panes }) => Effect.ignore(store.set(PANES_KEY, panes));
    }),
  );
}

/** Fetches a stage again, on Refresh and each time the stage is picked. */
export class ReloadStage extends Command.Service<ReloadStage>()("dashboard/ReloadStage", {
  args: Selection.fields,
  invalidates: (selection) => [GetStage.entry(selection)],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

/** The width of the layout: the carousel's scroll position tells a pane only with it. */
export const TrackWidth = Mount.makeStream("TrackWidth", {}, (node: HTMLDivElement) =>
  Stream.callback<number>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const observer = new ResizeObserver(() => Queue.offerUnsafe(queue, node.clientWidth));
        observer.observe(node);
        return observer;
      }),
      (observer) => Effect.sync(() => observer.disconnect()),
    ),
  ),
);

const paneRef = Html.ref("Pane", "section");

const AppModel = Schema.Struct({
  route: DashboardRoute,
  selectedBox: Schema.NullOr(Schema.String),
  /** The saved theme; without one, the system's. */
  theme: Schema.NullOr(Theme),
  systemDark: Schema.NullOr(Schema.Boolean),
  panes: Panes,
  phone: Schema.Boolean,
  /** The pane a phone shows. */
  pane: Pane,
  width: Schema.Number,
  resizing: Schema.NullOr(Schema.Struct({ side: Side, x: Schema.Number, width: Schema.Number })),
});
type AppModel = typeof AppModel.Type;

const AppDef = Html.component({
  name: "App",
  props: Schema.Struct({
    route: DashboardRoute,
    ...Settings.fields,
    initialPhone: Schema.Boolean,
  }),
  model: AppModel,
  message: AppMessage,
  queries: {
    stacks: { query: GetStacks, args: () => ({}) },
  },
});

const selectionOf = ({ search }: DashboardRoute): Selection | null =>
  search.stack !== undefined && search.stage !== undefined
    ? { stack: search.stack, stage: search.stage }
    : null;

const darkOf = ({ theme, systemDark }: { theme: Theme | null; systemDark: boolean | null }) =>
  theme === null ? systemDark : theme === "dark";

/** On a phone, scrolls the carousel to `pane` once the render that adds it is committed. */
const showPane = (pane: Pane, behavior: "smooth" | "instant") =>
  HtmlCommand.ScrollIntoView.make({
    ref: paneRef.at(pane),
    options: {
      behavior,
      block: "nearest",
      inline: pane === "left" ? "start" : pane === "main" ? "center" : "end",
    },
  }).pipe(Command.asNoop);

/** On a phone, moves to `pane`. */
const movedTo = (pane: Pane) =>
  AppDef.update(($) =>
    $.model.phone ? $.evolve({ pane }).run(showPane(pane, "smooth")) : $.model,
  );

/** Selecting a box shows its details on a phone; closing them shows the diagram. */
const selectedBox = (box: string | null) =>
  AppDef.update(($) =>
    $.combine(($) => $.evolve({ selectedBox: box }), movedTo(box === null ? "main" : "right")),
  );

/** The desktop list opens or closes, and the panes are saved. */
const leftOpened = (open: boolean) =>
  AppDef.update(($) => {
    const panes = { ...$.model.panes, leftDesktopOpen: open };
    return $.evolve({ panes }).run(SavePanes.make({ panes }));
  });

/** The desktop widths of the side panes, as they show in the layout. */
const shownWidths = (model: AppModel) =>
  desktopWidths({
    left: model.panes.leftDesktopOpen ? model.panes.leftDesktopWidthPx : null,
    right: model.selectedBox === null ? null : model.panes.rightDesktopWidthPx,
    width: model.width,
  });

/** A side pane takes `width`, within its bounds. */
const resized = (side: Side, width: number) =>
  AppDef.update(($) => {
    const shown = shownWidths($.model);
    const value = clampWidth(
      width,
      sideBounds($.model.width, side === "left" ? shown.right : shown.left),
    );
    return $.evolve({
      panes: (panes) =>
        side === "left"
          ? { ...panes, leftDesktopWidthPx: value }
          : { ...panes, rightDesktopWidthPx: value },
    });
  });

const savedPanes = AppDef.update(($) => $.run(SavePanes.make({ panes: $.model.panes })));

const ResizeHandle = AppDef.fragment(
  (h, side: Side, size: number, bounds: { min: number; max: number }, resizing: boolean) =>
    h.div.class("relative z-30 w-0 max-md:hidden").children(
      h.div
        .attrs({
          role: "separator",
          tabindex: "0",
          "aria-orientation": "vertical",
          "aria-label": side === "left" ? "Resize the stack list" : "Resize the details",
          "aria-controls": side === "left" ? "pane-left" : "pane-right",
          "aria-valuemin": String(bounds.min),
          "aria-valuemax": String(bounds.max),
          "aria-valuenow": String(Math.round(size)),
          "data-resizing": resizing ? "" : undefined,
        })
        .class(
          "absolute inset-y-0 left-0 w-4 -translate-x-1/2 cursor-col-resize touch-none focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-ring",
        )
        .on(
          "pointerdown",
          ({ button, x }) => (button === 0 ? AppMessage.PressedHandle({ side, x }) : undefined),
          { capturePointer: true },
        )
        .on("pointermove", ({ x }) => (resizing ? AppMessage.MovedHandle({ x }) : undefined))
        .on("pointerup", () => (resizing ? AppMessage.ReleasedHandle() : undefined))
        .on("pointercancel", () => (resizing ? AppMessage.ReleasedHandle() : undefined))
        .on(
          "keydown",
          ({ key, shift }) =>
            keyResize(side, key, shift) === 0
              ? undefined
              : AppMessage.PressedHandleKey({ side, key, shift }),
          { preventDefault: true },
        ),
    ),
);

export const AppNoDeps = AppDef.make({
  init: ($) => {
    const model = {
      route: $.props.route,
      selectedBox: null,
      theme: $.props.initialTheme,
      systemDark: null,
      panes: $.props.initialPanes,
      phone: $.props.initialPhone,
      pane: "main" as const,
      width: 0,
      resizing: null,
    };
    // A page opens on the stage: a phone would otherwise show the first pane, the list.
    return $.props.initialPhone ? $.set(model).run(showPane("main", "instant")) : model;
  },
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route }),
    // The stage goes into the address and is fetched again; the details close.
    PickedStackList: ($, { stack, stage }) =>
      $.combine(selectedBox(null))
        .run(
          Router.patchSearch(DashboardRoute, $.model.route, { stack, stage }).pipe(Command.asNoop),
        )
        .run(ReloadStage.make({ stack, stage })),
    RequestedCloseStackList: ($) =>
      $.model.phone ? $.combine(movedTo("main")) : $.combine(leftOpened(false)),
    RequestedStacksSummaryBar: ($) =>
      $.model.phone ? $.combine(movedTo("left")) : $.combine(leftOpened(true)),
    RequestedSelectDiagram: ($, { box }) => $.combine(selectedBox(box)),
    PickedInspector: ($, { box }) => $.combine(selectedBox(box)),
    RequestedCloseInspector: ($) => $.combine(selectedBox(null)),
    RequestedRefreshSummaryBar: ($) => {
      const selection = selectionOf($.model.route);
      return selection === null ? $.model : $.run(ReloadStage.make(selection));
    },
    RequestedThemeSummaryBar: ($, { dark }) => {
      const theme = dark ? "dark" : "light";
      return $.evolve({ theme }).run(SaveTheme.make({ theme }));
    },
    ChangedViewport: ($, { phone }) =>
      phone && !$.model.phone
        ? $.evolve({ phone, pane: "main" }).run(showPane("main", "instant"))
        : $.evolve({ phone }),
    ChangedColorScheme: ($, { dark }) => $.evolve({ systemDark: dark }),
    ScrolledCarousel: ($, { left }) => {
      if (!$.model.phone) {
        return $.model;
      }
      const pane = paneAt(left, $.model.width, $.model.selectedBox !== null);
      return pane === $.model.pane ? $.model : $.evolve({ pane });
    },
    ResizedLayout: ($, { width }) => $.evolve({ width }),
    PressedHandle: ($, { side, x }) => {
      const shown = shownWidths($.model);
      return $.evolve({ resizing: { side, x, width: side === "left" ? shown.left : shown.right } });
    },
    MovedHandle: ($, { x }) => {
      const resizing = $.model.resizing;
      if (resizing === null) {
        return $.model;
      }
      const moved = resizing.side === "left" ? x - resizing.x : resizing.x - x;
      return $.combine(resized(resizing.side, resizing.width + moved));
    },
    ReleasedHandle: ($) => $.combine(($) => $.evolve({ resizing: null }), savedPanes),
    PressedHandleKey: ($, { side, key, shift }) => {
      const shown = shownWidths($.model);
      const width = side === "left" ? shown.left : shown.right;
      return $.combine(resized(side, width + keyResize(side, key, shift)), savedPanes);
    },
  },
  subscriptions: ({ model }) => [
    Router.subscription(DashboardRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
    HtmlSubscription.onMediaQuery(PHONE, (phone) => AppMessage.ChangedViewport({ phone })),
    HtmlSubscription.onMediaQuery("(prefers-color-scheme: dark)", (dark) =>
      AppMessage.ChangedColorScheme({ dark }),
    ),
  ],
  // The theme is the class `dark` on the root element. Until the system's scheme is known, the
  // class that index.html's script set before the first paint stays as it is.
  head: ({ model }) => {
    const dark = darkOf(model);
    return dark === null ? [] : [HtmlHead.htmlClass(dark ? "dark" : [])];
  },
  view: (h, model) => {
    const selection = selectionOf(model.route);
    const dark = darkOf(model) === true;
    const shown = shownWidths(model);
    const details = selection !== null && model.selectedBox !== null;
    const stacks = h.queries.stacks;
    const pane = (name: Pane) =>
      h.section.key(name).ref(paneRef.at(name)).attr("id", `pane-${name}`);
    return h.div
      .class(
        "flex h-full min-h-0 flex-1 max-md:snap-x max-md:snap-mandatory max-md:overflow-x-auto max-md:overflow-y-hidden max-md:overscroll-x-contain md:overflow-hidden [scrollbar-width:none]",
        model.resizing !== null && "cursor-col-resize select-none",
      )
      .style({
        "--side-phone": `${phoneSideWidth(model.width)}px`,
        "--left": `${shown.left}px`,
        "--right": `${shown.right}px`,
      })
      .onMount(TrackWidth().pipe(Mount.map((width) => AppMessage.ResizedLayout({ width }))))
      .on("scroll", ({ left }) => AppMessage.ScrolledCarousel({ left }))
      .children(
        pane("left")
          .class(
            "h-full shrink-0 overflow-y-auto max-md:w-(--side-phone) max-md:snap-start max-md:snap-always max-md:border-r md:w-(--left)",
            model.panes.leftDesktopOpen ? "md:border-r" : "md:hidden",
          )
          .children(
            StackList(h, {
              props: {
                selection,
                initialFoldedGroups: h.props.initialFoldedGroups,
                diagramButton: !model.phone || model.pane !== "main",
              },
              onEmit: {
                Picked: ({ stack, stage }) => AppMessage.PickedStackList({ stack, stage }),
                RequestedClose: () => AppMessage.RequestedCloseStackList(),
              },
            }),
          ),
        model.panes.leftDesktopOpen &&
          ResizeHandle(
            h,
            "left",
            shown.left,
            sideBounds(model.width, shown.right),
            model.resizing?.side === "left",
          ),
        pane("main")
          .class(
            "flex h-full min-h-0 min-w-0 shrink-0 flex-col max-md:w-full max-md:snap-center max-md:snap-always md:flex-1",
          )
          .children(
            h.main.class("flex h-full min-h-0 min-w-0 flex-col").children(
              selection === null
                ? h.p
                    .class("p-4 text-sm text-muted-foreground")
                    .children(
                      AsyncResult.isSuccess(stacks) && stacks.value.stacks.length === 0
                        ? "The state store holds no stacks yet."
                        : null,
                    )
                : [
                    SummaryBar(h, {
                      props: {
                        stack: selection.stack,
                        stage: selection.stage,
                        dark,
                        stacksButton: model.phone || !model.panes.leftDesktopOpen,
                      },
                      onEmit: {
                        RequestedRefresh: () => AppMessage.RequestedRefreshSummaryBar(),
                        RequestedTheme: ({ dark }) => AppMessage.RequestedThemeSummaryBar({ dark }),
                        RequestedStacks: () => AppMessage.RequestedStacksSummaryBar(),
                      },
                    }),
                    h.div.class("relative flex min-h-0 flex-1").children(
                      // A new stage is a new diagram: its view and hover start over.
                      Diagram(h, {
                        key: JSON.stringify([selection.stack, selection.stage]),
                        props: { ...selection, selected: model.selectedBox },
                        onEmit: {
                          RequestedSelect: ({ box }) => AppMessage.RequestedSelectDiagram({ box }),
                        },
                      }),
                    ),
                  ],
            ),
          ),
        details &&
          ResizeHandle(
            h,
            "right",
            shown.right,
            sideBounds(model.width, shown.left),
            model.resizing?.side === "right",
          ),
        details &&
          pane("right")
            .class(
              "h-full shrink-0 overflow-y-auto max-md:w-(--side-phone) max-md:snap-end max-md:snap-always max-md:border-l md:w-(--right) md:border-l",
            )
            .children(
              Inspector(h, {
                props: { ...selection, box: model.selectedBox },
                onEmit: {
                  Picked: ({ box }) => AppMessage.PickedInspector({ box }),
                  RequestedClose: () => AppMessage.RequestedCloseInspector(),
                },
              }),
            ),
      );
  },
});

export const App = AppNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetStacks.layer, ReloadStage.layer, SaveTheme.layer, SavePanes.layer).pipe(
      Layer.provide(DashboardApi.layerHttp),
    ),
  ),
);
