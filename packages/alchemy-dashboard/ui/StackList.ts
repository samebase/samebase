// The stacks of the store, grouped by the text before the first `/`, filtered by name, each with its
// stages under it when it is open.
import { Command, Component, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { ChevronDown, ChevronRight, PanelLeftClose, Search } from "lucide";
import { DashboardApi } from "./DashboardApi.ts";
import { Icon } from "./Icon.ts";
import { GetStacks, GetStages } from "./queries.ts";
import { FOLDED_GROUPS_KEY, FoldedGroups } from "./settings.ts";
import { groupStacks } from "./stackGroups.ts";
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

const Chevron = <M>(h: Html.H<M>, open: boolean) =>
  Icon(h, open ? ChevronDown : ChevronRight, "mt-0.5 size-4 shrink-0");

const StageList = StackListDef.fragment((h, stack: string, nested: boolean) => {
  const inset = nested ? "pl-13" : "pl-8";
  const entry = h.queries.stages.get({ stack });
  if (Option.isNone(entry)) {
    return null;
  }
  const selection = h.props.selection;
  return AsyncResult.match(entry.value.result, {
    onInitial: () => null,
    onFailure: (failure) =>
      h.p.class("py-1 pr-8 text-xs text-destructive", inset).children(failureText(failure)),
    onSuccess: ({ value }) =>
      h.ul.class("pb-1").children(
        value.stages.length === 0 &&
          h.li.class("py-1 pr-8 text-xs text-muted-foreground", inset).children("No stages"),
        value.stages.map((stage) => {
          const current = selection?.stack === stack && selection.stage === stage;
          return h.li.key(stage).children(
            h.button
              .attrs({ type: "button", "aria-current": current ? "page" : undefined })
              .class(
                "w-full py-1 pr-2 text-left font-mono text-sm hover:bg-muted",
                inset,
                current ? "bg-muted font-medium" : "text-muted-foreground",
              )
              .on("click", StackListMessage.ClickedStage({ stack, stage }))
              .children(h.span.class("max-lines-2").children(stage)),
          );
        }),
      ),
  });
});

/** A stack with its stages under it when it is open. In a group, `name` is the name without the group. */
const StackItem = StackListDef.fragment(
  (h, expanded: ReadonlyArray<string>, stack: string, name: string, nested: boolean) => {
    const open = expanded.includes(stack);
    return h.li.key(`stack:${stack}`).children(
      h.button
        .attrs({ type: "button", "aria-expanded": open ? "true" : "false" })
        .class(
          "flex w-full items-start gap-1 py-1.5 pr-2 text-left font-mono text-sm hover:bg-muted",
          nested ? "pl-7" : "pl-2",
        )
        .on("click", StackListMessage.ClickedStack({ stack }))
        .children(Chevron(h, open), h.span.class("max-lines-2").children(name)),
      open && StageList(h, stack, nested),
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
          groupStacks(stacks ?? []).map((entry) => {
            if (entry.kind === "stack") {
              return matches(entry.stack)
                ? StackItem(h, model.expanded, entry.stack, entry.stack, false)
                : null;
            }
            const members = entry.stacks.filter(matches);
            if (members.length === 0) {
              return null;
            }
            const open = needle !== "" || !model.folded.includes(entry.group);
            return h.li.key(`group:${entry.group}`).children(
              h.button
                .attrs({ type: "button", "aria-expanded": open ? "true" : "false" })
                .class(
                  "flex w-full items-start gap-1 px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-muted",
                )
                .on("click", StackListMessage.ClickedGroup({ group: entry.group }))
                .children(Chevron(h, open), h.span.class("max-lines-2").children(entry.group)),
              open &&
                h.ul.children(
                  members.map((stack) =>
                    StackItem(h, model.expanded, stack, stack.slice(entry.group.length + 1), true),
                  ),
                ),
            );
          }),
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
