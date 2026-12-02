// The stage diagram: drag to pan, the wheel or the buttons to zoom, and Fit to show it whole. On a
// touch screen two fingers pan and pinch, and one finger is left to the browser, which swipes the
// panes. A click on a box selects it, a click on the canvas clears the selection. Hovering or
// selecting a box dims the boxes and lines that do not touch it. A box in progress pulses, and a box
// that an answer adds or changes flashes once.
import { Component, Mount, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { Clock, Maximize, Minus, Plus } from "lucide";
import type { DiagramBoxPayload, StagePayload } from "../src/schema.ts";
import { DashboardApi } from "./DashboardApi.ts";
import { failureText } from "./failureText.ts";
import { Icon } from "./Icon.ts";
import { IsometricIcon } from "./IsometricIcon.ts";
import {
  bindingText,
  boxLines,
  curveBetween,
  layoutDiagram,
  ownBindings,
  type DiagramLayout,
} from "./layout.ts";
import { GetStage } from "./queries.ts";

/** The Alchemy statuses of a row after its last apply finished. */
const SETTLED = new Set(["created", "updated"]);

/**
The statuses that Alchemy writes to a row while a deploy works on it, before the one it writes when
it is done. `replaced` waits for the old resource to be deleted.

@see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.87/packages/alchemy/src/State/ResourceState.ts
*/
export const IN_PROGRESS = new Set([
  "creating",
  "updating",
  "deleting",
  "replacing",
  "replaced",
  "running",
]);

const MIN_SCALE = 0.2;
const MAX_SCALE = 2.5;
/** The space around the diagram when it fits the canvas, in CSS pixels. */
const FIT_MARGIN = 32;
/** A tap moves less than this, in CSS pixels. */
const TAP_SLOP = 8;

const View = Schema.Struct({ x: Schema.Number, y: Schema.Number, scale: Schema.Number });
type View = typeof View.Type;
const Point = Schema.Struct({ x: Schema.Number, y: Schema.Number });
type Point = typeof Point.Type;
const Touch = Schema.Struct({ id: Schema.Number, x: Schema.Number, y: Schema.Number });
type Touch = typeof Touch.Type;
const Size = Schema.Struct({ width: Schema.Number, height: Schema.Number });
type Size = typeof Size.Type;

const clamp = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** The view that shows the whole diagram in a canvas of `size`, at most at 1. */
const fitView = (layout: DiagramLayout, { width, height }: Size): View => {
  const scale = clamp(
    Math.min(
      (width - FIT_MARGIN * 2) / Math.max(layout.width, 1),
      (height - FIT_MARGIN * 2) / Math.max(layout.height, 1),
      1,
    ),
  );
  return { scale, x: (width - layout.width * scale) / 2, y: (height - layout.height * scale) / 2 };
};

/** `view` zoomed by `factor`, keeping the canvas point (cx, cy) in place. */
const zoomAt = (view: View, factor: number, cx: number, cy: number): View => {
  const scale = clamp(view.scale * factor);
  const ratio = scale / view.scale;
  return { scale, x: cx - (cx - view.x) * ratio, y: cy - (cy - view.y) * ratio };
};

/** The centre of the first two touch points and the distance between them. */
const pinchOf = (touches: ReadonlyArray<Touch>) => {
  const [a, b] = touches;
  return a && b
    ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) }
    : null;
};

/**
The dagre layout of a diagram. The library has no memo for a value derived from a query result, and
a layout is no state of the Model, so it is cached here: by the result's own object, and by what the
layout reads, so that an answer that changes only statuses keeps every box in place.
*/
const layouts = new WeakMap<StagePayload["diagram"], DiagramLayout>();
const layoutsByShape = new Map<string, DiagramLayout>();
const layoutOf = (diagram: StagePayload["diagram"]) => {
  const known = layouts.get(diagram);
  if (known !== undefined) {
    return known;
  }
  const shape = JSON.stringify([
    diagram.lines,
    diagram.boxes.map((box) => [
      box.id,
      box.namespace,
      box.urls.length > 0,
      boxLines(box),
      box.folded.length,
    ]),
  ]);
  const layout = layoutsByShape.get(shape) ?? layoutDiagram(diagram);
  layouts.set(diagram, layout);
  // The latest shapes only: a deploy makes a few.
  layoutsByShape.delete(shape);
  layoutsByShape.set(shape, layout);
  for (const old of layoutsByShape.keys()) {
    if (layoutsByShape.size <= 8) {
      break;
    }
    layoutsByShape.delete(old);
  }
  return layout;
};

/** A short hash of what a box shows, to tell an answer that changed it. */
const boxHash = (box: DiagramBoxPayload) => {
  const text = JSON.stringify(box);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(36);
};

export const DiagramMessage = UiSchema.TaggedEnum({
  PressedCanvas: Point.fields,
  MovedPointer: Point.fields,
  ReleasedPointer: {},
  CancelledPointer: {},
  /** A touch point comes down on the canvas, or on one of its boxes. Points are in the canvas. */
  TouchedCanvas: { pointerId: Schema.Number, ...Point.fields, box: Schema.Boolean },
  MovedTouch: { pointerId: Schema.Number, ...Point.fields },
  LiftedTouch: { pointerId: Schema.Number, ...Point.fields },
  CancelledTouch: { pointerId: Schema.Number },
  ResizedCanvas: Size.fields,
  WheeledCanvas: { factor: Schema.Number, x: Schema.Number, y: Schema.Number },
  EnteredBox: { box: Schema.String },
  LeftBox: { box: Schema.String },
  ClickedBox: { box: Schema.String },
  ClickedZoomIn: {},
  ClickedZoomOut: {},
  ClickedFit: {},
  LoadedStage: {},
});
type DiagramMessage = typeof DiagramMessage.Type;

export const DiagramEvents = UiSchema.TaggedEnum({
  RequestedSelect: { box: Schema.NullOr(Schema.String) },
});

/**
What the library does not model on the canvas, reported as plain facts for `update`:
- its size, for Fit;
- the wheel, whose listener must not be passive, so that it zooms the diagram and not the page;
- a `touchmove` listener that is not passive, so that the browser does not scroll the panes while
  two fingers move the diagram;
- the touch points. The mouse's `pointerdown` handler captures the pointer, and a handler captures
  every pointer it sends a message for, so touches are heard here instead, never captured: one
  finger stays free for the browser's swipe between the panes and its pull-to-refresh.
*/
export const TrackCanvas = Mount.makeStream("TrackCanvas", {}, (node: HTMLDivElement) =>
  Stream.callback<DiagramMessage>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const send = (message: DiagramMessage) => Queue.offerUnsafe(queue, message);
        const inCanvas = (event: MouseEvent) => {
          const rect = node.getBoundingClientRect();
          return { x: event.clientX - rect.left, y: event.clientY - rect.top };
        };
        const observer = new ResizeObserver(() =>
          send(
            DiagramMessage.ResizedCanvas({ width: node.clientWidth, height: node.clientHeight }),
          ),
        );
        observer.observe(node);
        const listeners = {
          wheel: (event: WheelEvent) => {
            event.preventDefault();
            send(
              DiagramMessage.WheeledCanvas({
                factor: Math.exp(-event.deltaY * 0.002),
                ...inCanvas(event),
              }),
            );
          },
          touchmove: (event: TouchEvent) => {
            if (event.touches.length > 1) {
              event.preventDefault();
            }
          },
          pointerdown: (event: PointerEvent) => {
            if (event.pointerType === "touch") {
              const box =
                event.target instanceof Element && event.target.closest("[data-box]") !== null;
              send(
                DiagramMessage.TouchedCanvas({
                  pointerId: event.pointerId,
                  ...inCanvas(event),
                  box,
                }),
              );
            }
          },
          pointermove: (event: PointerEvent) => {
            if (event.pointerType === "touch") {
              send(DiagramMessage.MovedTouch({ pointerId: event.pointerId, ...inCanvas(event) }));
            }
          },
          pointerup: (event: PointerEvent) => {
            if (event.pointerType === "touch") {
              send(DiagramMessage.LiftedTouch({ pointerId: event.pointerId, ...inCanvas(event) }));
            }
          },
          pointercancel: (event: PointerEvent) => {
            if (event.pointerType === "touch") {
              send(DiagramMessage.CancelledTouch({ pointerId: event.pointerId }));
            }
          },
        } satisfies { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void };
        node.addEventListener("wheel", listeners.wheel, { passive: false });
        node.addEventListener("touchmove", listeners.touchmove, { passive: false });
        node.addEventListener("pointerdown", listeners.pointerdown);
        node.addEventListener("pointermove", listeners.pointermove);
        node.addEventListener("pointerup", listeners.pointerup);
        node.addEventListener("pointercancel", listeners.pointercancel);
        return () => {
          observer.disconnect();
          node.removeEventListener("wheel", listeners.wheel);
          node.removeEventListener("touchmove", listeners.touchmove);
          node.removeEventListener("pointerdown", listeners.pointerdown);
          node.removeEventListener("pointermove", listeners.pointermove);
          node.removeEventListener("pointerup", listeners.pointerup);
          node.removeEventListener("pointercancel", listeners.pointercancel);
        };
      }),
      (stop) => Effect.sync(stop),
    ),
  ),
);

const DiagramDef = Html.component({
  name: "Diagram",
  props: Schema.Struct({
    stack: Schema.String,
    stage: Schema.String,
    selected: Schema.NullOr(Schema.String),
    /** The stage is live: an answer keeps the pan and zoom. */
    live: Schema.Boolean,
  }),
  model: Schema.Struct({
    view: View,
    /**
    The hash of each box as the last answer showed it, by box id: the memory of the page before,
    which the next answer is compared with. The library keeps no earlier query result.
    */
    shown: Schema.Record(Schema.String, Schema.String),
    /** The boxes that the last answer added or changed. */
    changed: Schema.Array(Schema.String),
    size: Schema.NullOr(Size),
    drag: Schema.NullOr(Schema.Struct({ ...Point.fields, moved: Schema.Boolean })),
    hovered: Schema.NullOr(Schema.String),
    /** The touch points on the diagram, in the order they came down. */
    touches: Schema.Array(Touch),
    /** A touch that may be a tap on the canvas, which clears the selection. */
    tap: Schema.NullOr(Touch),
  }),
  message: DiagramMessage,
  events: DiagramEvents,
  queries: {
    stage: {
      query: GetStage,
      args: ({ props }) => ({ stack: props.stack, stage: props.stage }),
      onChange: (result) =>
        AsyncResult.isSuccess(result) ? DiagramMessage.LoadedStage() : undefined,
    },
  },
});

/** The view that fits the stage's diagram in the canvas, or the current one before both are known. */
const fitted = DiagramDef.update(($) => {
  const size = $.model.size;
  const stage = $.queries.stage;
  return size === null || !AsyncResult.isSuccess(stage)
    ? $.model
    : $.evolve({ view: fitView(layoutOf(stage.value.diagram), size) });
});

const zoomedAtCentre = (factor: number) =>
  DiagramDef.update(($) => {
    const size = $.model.size;
    return size === null
      ? $.model
      : $.evolve({ view: (view) => zoomAt(view, factor, size.width / 2, size.height / 2) });
  });

const touchedUp = (pointerId: number) =>
  DiagramDef.update(($) =>
    $.evolve({ touches: (touches) => touches.filter(({ id }) => id !== pointerId), tap: null }),
  );

/** The animation of a box: a pulse while a row of it is in progress, a flash when it changed. */
const boxAnimation = (busy: boolean, flash: boolean) =>
  busy && flash
    ? "animate-live-flash-pulse motion-reduce:animate-none"
    : busy
      ? "animate-live-pulse motion-reduce:animate-none"
      : flash
        ? "animate-live-flash motion-reduce:animate-none"
        : null;

/** The `max-lines-*` class of a text with `count` lines, as whole names that Tailwind finds. */
const maxLines = (count: number) =>
  count >= 3 ? "max-lines-3" : count === 2 ? "max-lines-2" : "max-lines-1";

const DiagramBox = DiagramDef.fragment(
  (h, box: DiagramBoxPayload, index: number, open: boolean, dim: boolean, flash: boolean) => {
    const unsettled = box.statuses.filter((status) => !SETTLED.has(status));
    const bindings = ownBindings(box);
    const lines = boxLines(box);
    return (
      h.div
        .attr("data-box", "")
        .class(
          "relative flex h-full flex-col border bg-background p-[0.625em] transition-opacity",
          open && "border-foreground",
          dim && "opacity-40",
          boxAnimation(
            box.statuses.some((status) => IN_PROGRESS.has(status)),
            flash,
          ),
        )
        // A press on a box is the box's: an event goes only to the innermost element with a
        // handler for it, so the canvas starts no drag.
        .on("pointerdown", () => undefined)
        .on("pointerenter", ({ pointerType }) =>
          pointerType === "touch" ? undefined : DiagramMessage.EnteredBox({ box: box.id }),
        )
        .on("pointerleave", ({ pointerType }) =>
          pointerType === "touch" ? undefined : DiagramMessage.LeftBox({ box: box.id }),
        )
        .children(
          h.div.class("flex min-h-[3.125em] items-center gap-[0.625em]").children(
            IsometricIcon(h, {
              resourceType: box.resourceType,
              category: box.category,
              icon: box.icon,
              id: `iso-box-${index}`,
            }),
            h.div.class("min-w-0 flex-1").children(
              h.button
                .attrs({ type: "button", "aria-pressed": open ? "true" : "false" })
                .class(
                  "cursor-pointer text-left font-mono text-[0.8125em] leading-[1.3] font-medium after:absolute after:inset-0",
                )
                .on("click", DiagramMessage.ClickedBox({ box: box.id }))
                .children(h.span.class(maxLines(lines.name)).children(box.name)),
              h.div
                .class(
                  "flex items-center gap-[0.5em] text-[0.75em] leading-[1.33] text-muted-foreground",
                )
                .children(
                  h.span.class(maxLines(lines.typeName)).children(box.typeName),
                  box.schedule !== null &&
                    h.span
                      .class("shrink-0")
                      .attr("title", box.schedule)
                      .children(
                        Icon(h, Clock, "size-[1em]"),
                        h.span.class("sr-only").children(box.schedule),
                      ),
                  unsettled.length > 0 &&
                    h.span
                      .class("shrink-0 text-amber-700 dark:text-amber-300")
                      .children(unsettled.join(", ")),
                ),
            ),
          ),
          box.link !== null &&
            h.a
              .class(
                "relative mt-[0.5em] font-mono text-[0.75em] leading-[1.5] underline",
                maxLines(lines.link),
              )
              .attrs({ href: box.link, title: box.link, target: "_blank", rel: "noreferrer" })
              .children(new URL(box.link).host),
          bindings.length > 0 &&
            h.ul
              .class("mt-[0.667em] text-[0.75em] leading-[1.667]")
              .attr("aria-label", "Bindings")
              .children(
                bindings.map((binding, at) =>
                  h.li
                    .key(binding.name)
                    .class("flex min-w-0 items-start gap-[0.5em]")
                    .attr("title", bindingText(binding))
                    .children(
                      Icon(
                        h,
                        binding.icon,
                        "mt-[0.25em] size-[1.167em] shrink-0 text-muted-foreground",
                      ),
                      h.span
                        .class(maxLines(lines.bindings[at] ?? 1))
                        .children(
                          h.span.class("font-mono").children(binding.name),
                          h.span
                            .class("text-muted-foreground")
                            .children(
                              ` ${binding.kind}`,
                              binding.target !== null &&
                                h.span.class("font-mono").children(` ${binding.target}`),
                            ),
                        ),
                    ),
                ),
              ),
          box.folded.length > 0 &&
            h.span
              .class("mt-[0.333em] text-[0.75em] leading-[1.33] text-muted-foreground")
              .children(`${box.folded.length} more`),
        )
    );
  },
);

/**
The lines, frames, labels and boxes: built again only when the layout, the boxes, the selection or
the hover change. The layout places the boxes, and the boxes are those of the last answer. A box is
built again when its hash changes, so that it flashes once more.
*/
const DiagramContent = DiagramDef.fragment(
  (
    h,
    layout: DiagramLayout,
    boxes: ReadonlyArray<DiagramBoxPayload>,
    shown: Readonly<Record<string, string>>,
    changed: ReadonlyArray<string>,
    selected: string | null,
    hovered: string | null,
  ) => {
    const placed = new Map(layout.placed.map((node) => [node.box.id, node]));
    const active = hovered ?? selected;
    const touches = (line: { source: string; target: string }) =>
      line.source === active || line.target === active;
    const near = new Set(
      layout.lines.flatMap((line) => (touches(line) ? [line.source, line.target] : [])),
    );
    const marker = (lit: boolean) => `url(#diagram-${lit ? "lit" : "dim"})`;
    return h.div.class("contents").children(
      h.svg
        .attrs({
          "aria-hidden": "true",
          width: String(layout.width),
          height: String(layout.height),
        })
        .class("pointer-events-none absolute top-0 left-0 overflow-visible")
        .children(
          h.defs.children(
            [false, true].map((lit) =>
              h.marker
                .key(String(lit))
                .attrs({
                  id: `diagram-${lit ? "lit" : "dim"}`,
                  viewBox: "0 0 10 10",
                  refX: "9",
                  refY: "5",
                  markerWidth: "12",
                  markerHeight: "12",
                  markerUnits: "userSpaceOnUse",
                  orient: "auto-start-reverse",
                })
                .children(
                  h.path
                    .attr("d", "M0,1 L9,5 L0,9 Z")
                    .class(lit ? "fill-foreground" : "fill-muted-foreground"),
                ),
            ),
          ),
          layout.lines.map((line) => {
            const lit = active !== null && touches(line);
            return h.path
              .key(line.id)
              .attrs({
                d: curveBetween(line.start, line.end),
                fill: "none",
                "vector-effect": "non-scaling-stroke",
                "marker-start": line.arrow === "start" ? marker(lit) : undefined,
                "marker-end": line.arrow === "end" ? marker(lit) : undefined,
              })
              .class(
                "transition-opacity",
                lit ? "stroke-foreground" : "stroke-muted-foreground",
                active !== null && !lit && "opacity-30",
              );
          }),
        ),
      layout.frames.map((frame) =>
        h.div
          .key(frame.id)
          .class("absolute border")
          .style({
            left: `${frame.x}px`,
            top: `${frame.y}px`,
            width: `${frame.width}px`,
            height: `${frame.height}px`,
          })
          .children(
            h.span
              .class("absolute top-2 left-3 font-mono text-xs text-muted-foreground")
              .children(frame.name),
          ),
      ),
      layout.lines.map((line) =>
        line.labels.length === 0
          ? null
          : h.div
              .key(`label:${line.id}`)
              .class(
                "absolute -translate-1/2 bg-background px-1 text-center font-mono text-[11px] leading-[14px] whitespace-pre text-muted-foreground transition-opacity",
                active !== null && !touches(line) && "opacity-30",
              )
              .style({
                left: `${(line.start.x + line.end.x) / 2}px`,
                top: `${(line.start.y + line.end.y) / 2}px`,
              })
              .children(line.labels.join("\n")),
      ),
      boxes.flatMap((box, index) => {
        const node = placed.get(box.id);
        return node === undefined
          ? []
          : [
              h.div
                .key(`box:${box.id}:${shown[box.id] ?? ""}`)
                .class("absolute")
                .style({
                  left: `${node.x}px`,
                  top: `${node.y}px`,
                  width: `${node.width}px`,
                  height: `${node.height}px`,
                })
                .children(
                  DiagramBox(
                    h,
                    box,
                    index,
                    box.id === selected,
                    active !== null && box.id !== active && !near.has(box.id),
                    changed.includes(box.id),
                  ),
                ),
            ];
      }),
    );
  },
);

const ZoomButton = DiagramDef.fragment(
  (h, label: string, message: DiagramMessage, first: boolean) =>
    h.button
      .attrs({ type: "button", "aria-label": label, title: label })
      .class("p-1.5 hover:bg-muted", !first && "border-l")
      .on("click", message),
);

/** The resources of a stage without a box, as a list. */
const ResourceList = DiagramDef.fragment((h, payload: StagePayload) =>
  h.div
    .class("flex-1 overflow-auto p-4 text-sm")
    .children(
      h.p
        .class("text-muted-foreground")
        .children(
          payload.resourceCount === 0
            ? "This stage has no resources."
            : "No resource of this stage gets a box in the diagram.",
        ),
      payload.resources.length > 0 &&
        h.ul
          .class("mt-3 grid gap-1")
          .children(
            payload.resources.map((resource) =>
              h.li
                .key(resource.fqn)
                .children(
                  h.span.class("font-mono").children(resource.logicalId),
                  " ",
                  h.span
                    .class("text-muted-foreground")
                    .children(`${resource.typeName}, ${resource.status}`),
                ),
            ),
          ),
    ),
);

export const DiagramNoDeps = DiagramDef.make({
  init: () => ({
    view: { x: 0, y: 0, scale: 1 },
    shown: {},
    changed: [],
    size: null,
    drag: null,
    hovered: null,
    touches: [],
    tap: null,
  }),
  update: {
    PressedCanvas: ($, { x, y }) => $.evolve({ drag: { x, y, moved: false } }),
    MovedPointer: ($, { x, y }) => {
      const drag = $.model.drag;
      if (drag === null) {
        return $.model;
      }
      const dx = x - drag.x;
      const dy = y - drag.y;
      return $.evolve({
        drag: { x, y, moved: drag.moved || Math.abs(dx) + Math.abs(dy) > 2 },
        view: (view) => ({ ...view, x: view.x + dx, y: view.y + dy }),
      });
    },
    // A press on the canvas that did not move is a click, which clears the selection.
    ReleasedPointer: ($) => {
      const step = $.evolve({ drag: null });
      return $.model.drag?.moved === false
        ? step.emit(DiagramEvents.RequestedSelect({ box: null }))
        : step;
    },
    CancelledPointer: ($) => $.evolve({ drag: null }),
    // A finger on the canvas, not on a box, may be a tap.
    TouchedCanvas: ($, { pointerId, x, y, box }) => {
      const touch = { id: pointerId, x, y };
      const touches = [...$.model.touches.filter(({ id }) => id !== pointerId), touch];
      return $.evolve({ touches, tap: !box && touches.length === 1 ? touch : null });
    },
    // Two fingers pan by the move of their centre and zoom by the change of their distance.
    MovedTouch: ($, { pointerId, x, y }) => {
      if (!$.model.touches.some(({ id }) => id === pointerId)) {
        return $.model;
      }
      const touches = $.model.touches.map((touch) =>
        touch.id === pointerId ? { id: pointerId, x, y } : touch,
      );
      const last = pinchOf($.model.touches);
      const next = pinchOf(touches);
      if (last === null || next === null) {
        return $.evolve({ touches });
      }
      const zoomed = zoomAt(
        $.model.view,
        next.distance / Math.max(last.distance, 1),
        last.x,
        last.y,
      );
      return $.evolve({
        touches,
        view: { ...zoomed, x: zoomed.x + next.x - last.x, y: zoomed.y + next.y - last.y },
      });
    },
    LiftedTouch: ($, { pointerId, x, y }) => {
      const tap = $.model.tap;
      const step = $.combine(touchedUp(pointerId));
      return tap?.id === pointerId && Math.hypot(x - tap.x, y - tap.y) < TAP_SLOP
        ? step.emit(DiagramEvents.RequestedSelect({ box: null }))
        : step;
    },
    CancelledTouch: ($, { pointerId }) => $.combine(touchedUp(pointerId)),
    // A new size fits the diagram again, such as when the details pane opens or a pane is resized.
    ResizedCanvas: ($, size) => $.combine(($) => $.evolve({ size }), fitted),
    WheeledCanvas: ($, { factor, x, y }) =>
      $.evolve({ view: (view) => zoomAt(view, factor, x, y) }),
    EnteredBox: ($, { box }) => $.evolve({ hovered: box }),
    LeftBox: ($, { box }) => ($.model.hovered === box ? $.evolve({ hovered: null }) : $.model),
    ClickedBox: ($, { box }) =>
      $.emit(DiagramEvents.RequestedSelect({ box: box === $.props.selected ? null : box })),
    ClickedZoomIn: ($) => $.combine(zoomedAtCentre(1.25)),
    ClickedZoomOut: ($) => $.combine(zoomedAtCentre(0.8)),
    ClickedFit: ($) => $.combine(fitted),
    // The first answer for the stage fits its diagram, and so does each later one, such as a
    // refresh's, while the stage is not live. The boxes that an answer adds or changes flash.
    LoadedStage: ($) => {
      const stage = $.queries.stage;
      if (!AsyncResult.isSuccess(stage)) {
        return $.model;
      }
      const before = $.model.shown;
      const first = Object.keys(before).length === 0;
      const shown = Object.fromEntries(
        stage.value.diagram.boxes.map((box) => [box.id, boxHash(box)]),
      );
      const changed = first ? [] : Object.keys(shown).filter((id) => before[id] !== shown[id]);
      return $.combine(
        ($) => $.evolve({ shown, changed }),
        first || !$.props.live ? fitted : ($) => $.model,
      );
    },
  },
  view: (h, model) => {
    const stage = h.queries.stage;
    if (AsyncResult.isFailure(stage)) {
      return h.p
        .attr("role", "alert")
        .class("p-4 text-sm text-destructive")
        .children(failureText(stage));
    }
    if (!AsyncResult.isSuccess(stage)) {
      return h.text("");
    }
    const payload = stage.value;
    if (payload.diagram.boxes.length === 0) {
      return ResourceList(h, payload);
    }
    const layout = layoutOf(payload.diagram);
    const { view } = model;
    const mouse = (pointerType: Html.PointerType) => pointerType !== "touch";
    return h.div.class("relative min-w-0 flex-1 overflow-hidden").children(
      // The mouse drags the canvas, with the pointer captured. Touches go to `TrackCanvas`.
      h.div
        .class(
          "absolute inset-0 cursor-grab touch-pan-x touch-pan-y select-none active:cursor-grabbing",
        )
        .onMount(TrackCanvas())
        .on(
          "pointerdown",
          ({ button, pointerType, x, y }) =>
            mouse(pointerType) && button === 0 ? DiagramMessage.PressedCanvas({ x, y }) : undefined,
          { capturePointer: true },
        )
        .on("pointermove", ({ pointerType, x, y }) =>
          mouse(pointerType) && model.drag !== null
            ? DiagramMessage.MovedPointer({ x, y })
            : undefined,
        )
        .on("pointerup", ({ pointerType }) =>
          mouse(pointerType) && model.drag !== null ? DiagramMessage.ReleasedPointer() : undefined,
        )
        .on("pointercancel", ({ pointerType }) =>
          mouse(pointerType) && model.drag !== null ? DiagramMessage.CancelledPointer() : undefined,
        )
        .children(
          h.div
            .class("absolute top-0 left-0 origin-top-left")
            .style({
              width: `${layout.width}px`,
              height: `${layout.height}px`,
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            })
            .children(
              h.lazy(
                DiagramContent,
                layout,
                payload.diagram.boxes,
                model.shown,
                model.changed,
                h.props.selected,
                model.hovered,
              ),
            ),
        ),
      h.div
        .class("absolute bottom-3 left-3 flex border bg-background")
        .children(
          ZoomButton(h, "Zoom in", DiagramMessage.ClickedZoomIn(), true).children(
            Icon(h, Plus, "size-4"),
          ),
          ZoomButton(h, "Zoom out", DiagramMessage.ClickedZoomOut(), false).children(
            Icon(h, Minus, "size-4"),
          ),
          ZoomButton(h, "Fit", DiagramMessage.ClickedFit(), false).children(
            Icon(h, Maximize, "size-4"),
          ),
        ),
    );
  },
});

export const Diagram = DiagramNoDeps.pipe(
  Component.provide(GetStage.layer.pipe(Layer.provide(DashboardApi.layerHttp))),
);
