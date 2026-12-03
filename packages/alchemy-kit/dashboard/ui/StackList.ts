// The stacks of the store as a tree of groups by the parts of their names (see stackGroups.ts),
// filtered by name, each with its stages under it when it is open. The folded groups and the open
// stacks are the parent's state, which a click asks to change.
import { Component, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  ChevronDown,
  ChevronRight,
  GitPullRequest,
  Layers,
  PanelLeftClose,
  Rocket,
  Search,
} from "lucide";
import { DashboardApi } from "./DashboardApi.ts";
import { Icon } from "./Icon.ts";
import { GetHealth, GetStacks, GetStages } from "./queries.ts";
import { DashboardRoute, stageRoute } from "./routes.ts";
import { StackListState } from "../src/uiStateSchema.ts";
import { type StackNode, stackTree } from "./stackGroups.ts";
import { failureText } from "./failureText.ts";

export const Selection = Schema.Struct({ stack: Schema.String, stage: Schema.String });
export type Selection = typeof Selection.Type;

export const StackListMessage = UiSchema.TaggedEnum({
  UpdatedFilter: { value: Schema.String },
  ClickedGroup: { group: Schema.String },
  ClickedStack: { stack: Schema.String },
  ClickedStage: {},
  ClickedDiagram: {},
  LoadedStacks: { stacks: Schema.Array(Schema.String) },
  LoadedStages: { stack: Schema.String, stages: Schema.Array(Schema.String) },
});

export const StackListEvents = UiSchema.TaggedEnum({
  /** The first stage of the stack opened on start, which takes the place of the bare address. */
  Picked: Selection.fields,
  RequestedClose: {},
  /** The person folded a group or opened a stack: the whole next state. */
  RequestedState: { state: StackListState },
  /** The stack opened on start when the address names none of the store: a default, not an edit. */
  Revealed: { stack: Schema.String },
});

const toggle = (list: ReadonlyArray<string>, item: string) =>
  list.includes(item) ? list.filter((other) => other !== item) : [...list, item];

const StackListDef = Html.component({
  name: "StackList",
  props: Schema.Struct({
    selection: Schema.NullOr(Selection),
    state: StackListState,
    /** On a phone, the way from the stack list back to the diagram. */
    diagramButton: Schema.Boolean,
  }),
  model: Schema.Struct({
    filter: Schema.String,
    /** The stack opened on start whose first stage is picked when its stages arrive. */
    opening: Schema.NullOr(Schema.String),
    started: Schema.Boolean,
  }),
  message: StackListMessage,
  events: StackListEvents,
  // After a reload of an entry, the start runs again as on any load.
  restore: false,
  queries: {
    health: { query: GetHealth, args: () => ({}) },
    stacks: {
      query: GetStacks,
      args: () => ({}),
      onChange: (result) =>
        AsyncResult.isSuccess(result)
          ? StackListMessage.LoadedStacks({ stacks: result.value.stacks })
          : undefined,
    },
    stages: {
      queryMany: GetStages,
      // Only the open stacks that the store has: a saved name can be of a stack that is gone. And
      // the stack opened on start, which the server's state can close before its stages arrive.
      args: ({ model, props, queries }) => {
        const known = AsyncResult.isSuccess(queries.stacks) ? queries.stacks.value.stacks : [];
        const open = props.state.openStacks.filter((stack) => known.includes(stack));
        const wanted =
          model.opening === null || open.includes(model.opening) ? open : [...open, model.opening];
        return wanted.map((stack) => ({ stack }));
      },
      onChange: (_results, changes) => {
        const change = changes.find(({ result }) => AsyncResult.isSuccess(result));
        return change === undefined || !AsyncResult.isSuccess(change.result)
          ? undefined
          : StackListMessage.LoadedStages({
              stack: change.args.stack,
              stages: change.result.value.stages,
            });
      },
    },
  },
});

const ICON = "mt-0.5 size-4 shrink-0 text-muted-foreground";

const Chevron = <M>(h: Html.H<M>, open: boolean) =>
  Icon(h, open ? ChevronDown : ChevronRight, ICON);

/** One step of indent for each level of depth: the width of a chevron and its gap. */
const STEP_PX = 20;
const insetPx = (depth: number) => 8 + depth * STEP_PX;
const indent = (depth: number) => ({ paddingLeft: `${insetPx(depth)}px` });

/** The children of the row at `depth`, with a guide line under that row's chevron. */
const GUIDE =
  "relative before:pointer-events-none before:absolute before:inset-y-0 before:left-(--guide) before:border-l";
const guide = (depth: number) => ({ "--guide": `${insetPx(depth) + 7}px` });

/** The name that Alchemy's CI guide gives the stage of a pull request. */
const PULL_REQUEST_STAGE = /^pr-\d+$/;

/** The stages of a stack at `depth`, one level under it. */
const StageList = StackListDef.fragment((h, stack: string, depth: number) => {
  const entry = h.queries.stages.get({ stack });
  if (Option.isNone(entry)) {
    return null;
  }
  const selection = h.props.selection;
  return AsyncResult.match(entry.value.result, {
    onInitial: () => null,
    onFailure: (failure) =>
      h.p
        .class("py-1 pr-8 text-xs text-destructive")
        .style(indent(depth + 1))
        .children(failureText(failure)),
    onSuccess: ({ value }) =>
      h.ul
        .class("pb-1", GUIDE)
        .style(guide(depth))
        .children(
          value.stages.length === 0 &&
            h.li
              .class("py-1 pr-8 text-xs text-muted-foreground")
              .style(indent(depth + 1))
              .children("No stages"),
          value.stages.map((stage) => {
            const current = selection?.stack === stack && selection.stage === stage;
            return h.li.key(stage).children(
              // A link that the router follows in the page; the click only ends the start's pick.
              h.a
                .attrs({
                  href: DashboardRoute.print(stageRoute(stack, stage)),
                  "aria-current": current ? "page" : undefined,
                })
                .class(
                  "flex w-full items-start gap-1 py-1 pr-2 text-left font-mono text-sm hover:bg-muted",
                  current ? "bg-muted font-medium" : "text-muted-foreground",
                )
                .style(indent(depth + 1))
                .on("click", StackListMessage.ClickedStage())
                .children(
                  Icon(h, PULL_REQUEST_STAGE.test(stage) ? GitPullRequest : Rocket, ICON),
                  h.span.class("max-lines-3").children(stage),
                ),
            );
          }),
        ),
  });
});

/** A stack with its stages under it when it is open. Closed, it shows the selection in it. */
const StackItem = StackListDef.fragment(
  (h, openStacks: ReadonlyArray<string>, stack: string, label: string, depth: number) => {
    const open = openStacks.includes(stack);
    const current = !open && h.props.selection?.stack === stack;
    return h.li.key(`stack:${stack}`).children(
      h.button
        .attrs({ type: "button", "aria-expanded": open ? "true" : "false", title: stack })
        .class(
          "flex w-full items-start gap-1 py-1.5 pr-2 text-left font-mono text-sm hover:bg-muted",
          current && "bg-muted font-medium",
        )
        .style(indent(depth))
        .on("click", StackListMessage.ClickedStack({ stack }))
        .children(
          Chevron(h, open),
          Icon(h, Layers, ICON),
          h.span.class("max-lines-3").children(label),
        ),
      open && StageList(h, stack, depth),
    );
  },
);

/** What the rows of the tree need from the view. */
type TreeState = {
  readonly openStacks: ReadonlyArray<string>;
  readonly foldedGroups: ReadonlyArray<string>;
  readonly matches: (stack: string) => boolean;
  /** While a filter is set every group is open. */
  readonly filtering: boolean;
};

const stacksIn = (node: StackNode): ReadonlyArray<string> =>
  node.kind === "stack" ? [node.stack] : node.children.flatMap(stacksIn);

/** A row of the tree with the rows under it, or nothing when no stack in it matches the filter. */
const TreeItem = StackListDef.fragment(
  (h, state: TreeState, node: StackNode, depth: number): ReturnType<typeof StackItem> | null => {
    if (node.kind === "stack") {
      return state.matches(node.stack)
        ? StackItem(h, state.openStacks, node.stack, node.label, depth)
        : null;
    }
    if (!stacksIn(node).some(state.matches)) {
      return null;
    }
    const open = state.filtering || !state.foldedGroups.includes(node.key);
    return h.li.key(`group:${node.key}`).children(
      h.button
        .attrs({ type: "button", "aria-expanded": open ? "true" : "false" })
        .class(
          "flex w-full items-start gap-1 py-1.5 pr-2 text-left text-sm text-muted-foreground hover:bg-muted",
        )
        .style(indent(depth))
        .on("click", StackListMessage.ClickedGroup({ group: node.key }))
        .children(Chevron(h, open), h.span.class("max-lines-3").children(node.label)),
      open &&
        h.ul
          .class(GUIDE)
          .style(guide(depth))
          .children(node.children.map((child) => TreeItem(h, state, child, depth + 1))),
    );
  },
);

export const StackListNoDeps = StackListDef.make({
  init: () => ({
    filter: "",
    opening: null,
    started: false,
  }),
  update: {
    UpdatedFilter: ($, { value }) => $.evolve({ filter: value }),
    ClickedGroup: ($, { group }) => {
      const { state } = $.props;
      return $.emit(
        StackListEvents.RequestedState({
          state: { ...state, foldedGroups: toggle(state.foldedGroups, group) },
        }),
      );
    },
    // A closed stack's failed stages leave the cache with their last watcher, so opening the stack
    // again fetches them again.
    ClickedStack: ($, { stack }) => {
      const { state } = $.props;
      return $.emit(
        StackListEvents.RequestedState({
          state: { ...state, openStacks: toggle(state.openStacks, stack) },
        }),
      );
    },
    ClickedStage: ($) => $.evolve({ opening: null }),
    ClickedDiagram: ($) => $.emit(StackListEvents.RequestedClose()),
    // On start, a stack of the address that the store has leaves the open stacks as they are saved.
    // Otherwise the first stack opens and its first stage is picked when its stages arrive.
    LoadedStacks: ($, { stacks }) => {
      if ($.model.started) {
        return $.model;
      }
      const wanted = $.props.selection?.stack;
      const stack = stacks[0];
      if ((wanted !== undefined && stacks.includes(wanted)) || stack === undefined) {
        return $.evolve({ started: true });
      }
      const started = $.evolve({ started: true, opening: stack });
      return $.props.state.openStacks.includes(stack)
        ? started
        : started.emit(StackListEvents.Revealed({ stack }));
    },
    LoadedStages: ($, { stack, stages }) => {
      const first = stages[0];
      return $.model.opening !== stack || first === undefined
        ? $.model
        : $.evolve({ opening: null }).emit(StackListEvents.Picked({ stack, stage: first }));
    },
  },
  view: (h, model) => {
    const needle = model.filter.trim().toLowerCase();
    const matches = (stack: string) => stack.toLowerCase().includes(needle);
    const result = h.queries.stacks;
    const stacks = AsyncResult.isSuccess(result) ? result.value.stacks : null;
    const shown = (stacks ?? []).filter(matches);
    const health = h.queries.health;
    const version = AsyncResult.isSuccess(health) ? health.value.stateStoreVersion : null;
    return h.nav
      .attr("aria-label", "Stacks")
      .class("pb-1")
      .children(
        // The filter stays at the top while the list scrolls.
        h.div.class("sticky top-0 z-10 mb-1 flex items-center border-b bg-background").children(
          h.label.class("flex min-w-0 flex-1 items-center gap-2 px-3").children(
            Icon(h, Search, "size-4 shrink-0 text-muted-foreground"),
            h.span.class("sr-only").children("Filter stacks"),
            h.input
              .attrs({ type: "search", placeholder: "Filter stacks" })
              .class(
                "min-w-0 flex-1 bg-transparent py-2 text-base outline-none placeholder:text-muted-foreground",
              )
              .value(model.filter)
              .on("input", ({ value }) => StackListMessage.UpdatedFilter({ value })),
          ),
          h.props.diagramButton &&
            h.button
              .attrs({ type: "button", "aria-label": "Diagram", title: "Diagram" })
              .class("p-1.5 hover:bg-muted")
              .on("click", StackListMessage.ClickedDiagram())
              .children(Icon(h, PanelLeftClose, "size-4")),
        ),
        AsyncResult.isFailure(result) &&
          h.p
            .attr("role", "alert")
            .class("px-3 py-2 text-sm text-destructive")
            .children(failureText(result)),
        stacks !== null &&
          shown.length === 0 &&
          h.p
            .class("px-3 py-2 text-sm text-muted-foreground")
            .children(stacks.length === 0 ? "No stacks" : "No stack matches"),
        h.ul.children(
          stackTree(stacks ?? []).map((node) =>
            TreeItem(
              h,
              {
                openStacks: h.props.state.openStacks,
                foldedGroups: h.props.state.foldedGroups,
                matches,
                filtering: needle !== "",
              },
              node,
              0,
            ),
          ),
        ),
        version !== null &&
          h.p
            .class("px-3 py-2 text-xs text-muted-foreground")
            .children(`State store version ${version}`),
      );
  },
});

export const StackList = StackListNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetHealth.layer, GetStacks.layer, GetStages.layer).pipe(
      Layer.provide(DashboardApi.layerHttp),
    ),
  ),
);
