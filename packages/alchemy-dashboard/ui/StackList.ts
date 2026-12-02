// The stacks of the store as a tree of groups by the parts of their names (see stackGroups.ts),
// filtered by name, each with its stages under it when it is open.
import { Command, Component, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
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
import { GetStacks, GetStages } from "./queries.ts";
import { FOLDED_GROUPS_KEY, FoldedGroups } from "./settings.ts";
import { type StackNode, stackTree } from "./stackGroups.ts";
import { failureText } from "./failureText.ts";

export const Selection = Schema.Struct({ stack: Schema.String, stage: Schema.String });
export type Selection = typeof Selection.Type;

export const StackListMessage = UiSchema.TaggedEnum({
  UpdatedFilter: { value: Schema.String },
  ClickedGroup: { group: Schema.String },
  ClickedStack: { stack: Schema.String },
  ClickedStage: Selection.fields,
  ClickedDiagram: {},
  LoadedStacks: { stacks: Schema.Array(Schema.String) },
  LoadedStages: { stack: Schema.String, stages: Schema.Array(Schema.String) },
});

export const StackListEvents = UiSchema.TaggedEnum({
  Picked: Selection.fields,
  RequestedClose: {},
});

/** Keeps the folded groups on this device. Storage can be off: the folds then last for this page. */
export class SaveFoldedGroups extends Command.Service<SaveFoldedGroups>()(
  "dashboard/SaveFoldedGroups",
  { args: { groups: FoldedGroups } },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = KeyValueStore.toSchemaStore(yield* KeyValueStore.KeyValueStore, FoldedGroups);
      return ({ groups }) => Effect.ignore(store.set(FOLDED_GROUPS_KEY, groups));
    }),
  );
}

const toggle = (list: ReadonlyArray<string>, item: string) =>
  list.includes(item) ? list.filter((other) => other !== item) : [...list, item];

const StackListDef = Html.component({
  name: "StackList",
  props: Schema.Struct({
    selection: Schema.NullOr(Selection),
    initialFoldedGroups: FoldedGroups,
    /** On a phone, the way from the stack list back to the diagram. */
    diagramButton: Schema.Boolean,
  }),
  model: Schema.Struct({
    filter: Schema.String,
    expanded: Schema.Array(Schema.String),
    folded: FoldedGroups,
    /** The stack opened on start whose first stage is picked when its stages arrive. */
    opening: Schema.NullOr(Schema.String),
    started: Schema.Boolean,
  }),
  message: StackListMessage,
  events: StackListEvents,
  queries: {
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
      args: ({ model }) => model.expanded.map((stack) => ({ stack })),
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
              h.button
                .attrs({ type: "button", "aria-current": current ? "page" : undefined })
                .class(
                  "flex w-full items-start gap-1 py-1 pr-2 text-left font-mono text-sm hover:bg-muted",
                  current ? "bg-muted font-medium" : "text-muted-foreground",
                )
                .style(indent(depth + 1))
                .on("click", StackListMessage.ClickedStage({ stack, stage }))
                .children(
                  Icon(h, PULL_REQUEST_STAGE.test(stage) ? GitPullRequest : Rocket, ICON),
                  h.span.class("max-lines-3").children(stage),
                ),
            );
          }),
        ),
  });
});

/** A stack with its stages under it when it is open. */
const StackItem = StackListDef.fragment(
  (h, expanded: ReadonlyArray<string>, stack: string, label: string, depth: number) => {
    const open = expanded.includes(stack);
    return h.li.key(`stack:${stack}`).children(
      h.button
        .attrs({ type: "button", "aria-expanded": open ? "true" : "false", title: stack })
        .class(
          "flex w-full items-start gap-1 py-1.5 pr-2 text-left font-mono text-sm hover:bg-muted",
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
  readonly expanded: ReadonlyArray<string>;
  readonly folded: ReadonlyArray<string>;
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
        ? StackItem(h, state.expanded, node.stack, node.label, depth)
        : null;
    }
    if (!stacksIn(node).some(state.matches)) {
      return null;
    }
    const open = state.filtering || !state.folded.includes(node.key);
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
  init: ($) => ({
    filter: "",
    expanded: [],
    folded: $.props.initialFoldedGroups,
    opening: null,
    started: false,
  }),
  update: {
    UpdatedFilter: ($, { value }) => $.evolve({ filter: value }),
    ClickedGroup: ($, { group }) => {
      const folded = toggle($.model.folded, group);
      return $.evolve({ folded }).run(SaveFoldedGroups.make({ groups: folded }));
    },
    // A closed stack's failed stages leave the cache with their last watcher, so opening the stack
    // again fetches them again.
    ClickedStack: ($, { stack }) => $.evolve({ expanded: (expanded) => toggle(expanded, stack) }),
    ClickedStage: ($, { stack, stage }) =>
      $.evolve({ opening: null }).emit(StackListEvents.Picked({ stack, stage })),
    ClickedDiagram: ($) => $.emit(StackListEvents.RequestedClose()),
    // On start the stack of the address opens. Without one, or when the store has no such stack,
    // the first stack opens and its first stage is picked when its stages arrive.
    LoadedStacks: ($, { stacks }) => {
      if ($.model.started) {
        return $.model;
      }
      const wanted = $.props.selection?.stack;
      const stack = wanted !== undefined && stacks.includes(wanted) ? wanted : stacks[0];
      return stack === undefined
        ? $.evolve({ started: true })
        : $.evolve({
            started: true,
            expanded: [stack],
            opening: stack === wanted ? null : stack,
          });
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
                expanded: model.expanded,
                folded: model.folded,
                matches,
                filtering: needle !== "",
              },
              node,
              0,
            ),
          ),
        ),
      );
  },
});

export const StackList = StackListNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetStacks.layer, GetStages.layer, SaveFoldedGroups.layer).pipe(
      Layer.provide(DashboardApi.layerHttp),
    ),
  ),
);
