import { Clock, Maximize, Minus, Plus } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { DiagramBoxPayload, StagePayload } from "../src/schema.ts";
import { AlchemyIsometricIcon } from "./AlchemyIsometricIcon.tsx";
import { KitIcon } from "./KitIcon.tsx";
import { curveBetween, layoutDiagram, ownBindings, type DiagramLayout } from "./layout.ts";

/** The Alchemy statuses of a row after its last apply finished. */
const SETTLED = new Set(["created", "updated"]);

const MIN_SCALE = 0.2;
const MAX_SCALE = 2.5;
/** The space around the diagram when it fits the canvas, in CSS pixels. */
const FIT_MARGIN = 32;

type View = { x: number; y: number; scale: number };

const clamp = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** The view that shows the whole diagram in a canvas of `width` by `height`, at most at 1. */
function fitView(layout: DiagramLayout, width: number, height: number): View {
  const scale = clamp(
    Math.min(
      (width - FIT_MARGIN * 2) / Math.max(layout.width, 1),
      (height - FIT_MARGIN * 2) / Math.max(layout.height, 1),
      1,
    ),
  );
  return {
    scale,
    x: (width - layout.width * scale) / 2,
    y: (height - layout.height * scale) / 2,
  };
}

function DiagramBox({
  box,
  open,
  dim,
  onSelect,
  onHover,
}: {
  box: DiagramBoxPayload;
  open: boolean;
  dim: boolean;
  onSelect: () => void;
  onHover: (hovered: boolean) => void;
}) {
  const unsettled = box.statuses.filter((status) => !SETTLED.has(status));
  const bindings = ownBindings(box);
  return (
    <div
      data-box
      className={`relative flex h-full flex-col border bg-background p-[0.625em] transition-opacity ${open ? "border-foreground" : ""} ${dim ? "opacity-40" : ""}`}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      <div className="flex h-[3.125em] items-center gap-[0.625em]">
        <AlchemyIsometricIcon
          resourceType={box.resourceType}
          category={box.category}
          icon={box.icon}
        />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            aria-pressed={open}
            className="cursor-pointer text-left font-mono text-[0.8125em] leading-[1.3] font-medium after:absolute after:inset-0"
            onClick={onSelect}
          >
            <span className="max-lines-2">{box.name}</span>
          </button>
          <div className="flex items-center gap-[0.5em] text-[0.75em] leading-[1.33] text-muted-foreground">
            <span className="truncate">{box.typeName}</span>
            {box.schedule ? (
              <span className="shrink-0" title={box.schedule}>
                <Clock aria-hidden="true" className="size-[1em]" />
                <span className="sr-only">{box.schedule}</span>
              </span>
            ) : null}
            {unsettled.length > 0 ? (
              <span className="shrink-0 text-amber-700 dark:text-amber-300">
                {unsettled.join(", ")}
              </span>
            ) : null}
          </div>
        </div>
      </div>
      {box.link ? (
        <a
          className="relative mt-[0.5em] truncate font-mono text-[0.75em] leading-[1.5] underline"
          href={box.link}
          title={box.link}
          target="_blank"
          rel="noreferrer"
        >
          {new URL(box.link).host}
        </a>
      ) : null}
      {bindings.length === 0 ? null : (
        <ul className="mt-[0.667em] text-[0.75em] leading-[1.667]" aria-label="Bindings">
          {bindings.map((binding) => (
            <li
              key={binding.name}
              className="flex min-w-0 items-center gap-[0.5em]"
              title={[binding.name, binding.kind, binding.target].filter(Boolean).join(" ")}
            >
              <KitIcon
                icon={binding.icon}
                className="size-[1.167em] shrink-0 text-muted-foreground"
              />
              {/* One line each: the layout gives a binding 20 px. */}
              <span className="max-w-[60%] shrink-0 truncate font-mono">{binding.name}</span>
              <span className="truncate text-muted-foreground">
                {binding.kind}
                {binding.target ? <span className="font-mono"> {binding.target}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {box.folded.length === 0 ? null : (
        <span className="mt-[0.333em] text-[0.75em] leading-[1.33] text-muted-foreground">
          {box.folded.length} more
        </span>
      )}
    </div>
  );
}

type CanvasProps = {
  payload: StagePayload;
  selected: string | null;
  onSelect: (box: string | null) => void;
};

/** The stage diagram, or the resources of a stage without a box as a list. */
export function DiagramCanvas(props: CanvasProps) {
  const { payload } = props;
  if (payload.diagram.boxes.length > 0) {
    return <Canvas {...props} />;
  }
  return (
    <div className="flex-1 overflow-auto p-4 text-sm">
      <p className="text-muted-foreground">
        {payload.resourceCount === 0
          ? "This stage has no resources."
          : "No resource of this stage gets a box in the diagram."}
      </p>
      {payload.resources.length === 0 ? null : (
        <ul className="mt-3 grid gap-1">
          {payload.resources.map((resource) => (
            <li key={resource.fqn}>
              <span className="font-mono">{resource.logicalId}</span>{" "}
              <span className="text-muted-foreground">
                {resource.typeName}, {resource.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Point = { x: number; y: number };

/** The centre of two touch points and the distance between them. */
function pinchOf(points: ReadonlyMap<number, Point>) {
  const [a, b] = [...points.values()];
  return a && b
    ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) }
    : null;
}

/** A tap moves less than this, in CSS pixels. */
const TAP_SLOP = 8;

/**
The diagram on a canvas: drag to pan, the wheel or the buttons to zoom, and Fit to show it whole. On
a touch screen two fingers pan and pinch, and one finger is left to the browser, which swipes the
panes. A click on a box selects it, a click on the canvas clears the selection. Hovering or selecting
a box dims the boxes and lines that do not touch it.
*/
function Canvas({ payload, selected, onSelect }: CanvasProps) {
  const id = `diagram-${useId().replace(/[^\w-]/g, "")}`;
  const layout = useMemo(() => layoutDiagram(payload.diagram), [payload.diagram]);
  const canvas = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [hovered, setHovered] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const touchPoints = useRef(new Map<number, Point>());
  const pinch = useRef<ReturnType<typeof pinchOf>>(null);
  const tap = useRef<(Point & { id: number }) | null>(null);

  const fit = useCallback(() => {
    const element = canvas.current;
    if (element) {
      setView(fitView(layout, element.clientWidth, element.clientHeight));
    }
  }, [layout]);

  // A new layout fits the canvas before it paints, and fits again when the pane changes size, such
  // as when the details pane opens or a pane is resized: the fit needs the canvas size.
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) {
      return;
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [fit]);

  const zoomAt = useCallback((factor: number, cx: number, cy: number) => {
    setView((current) => {
      const scale = clamp(current.scale * factor);
      const ratio = scale / current.scale;
      return { scale, x: cx - (cx - current.x) * ratio, y: cy - (cy - current.y) * ratio };
    });
  }, []);

  // The wheel zooms at the pointer. React adds wheel listeners as passive, which cannot keep the
  // page from scrolling or the browser from zooming, so this one is added here.
  useEffect(() => {
    const element = canvas.current;
    if (!element) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * 0.002), event.clientX - rect.left, event.clientY - rect.top);
    };
    // Two fingers move the diagram, so the browser must not scroll the panes with them.
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        event.preventDefault();
      }
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("touchmove", onTouchMove);
    };
  }, [zoomAt]);

  /** A touch point that leaves or that the browser takes for its own swipe. */
  const endTouch = (event: PointerEvent<HTMLDivElement>) => {
    touchPoints.current.delete(event.pointerId);
    pinch.current = pinchOf(touchPoints.current);
  };

  // A touch is never captured: one finger stays free for the browser to swipe the panes.
  const onTouchDown = (event: PointerEvent<HTMLDivElement>) => {
    touchPoints.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    pinch.current = pinchOf(touchPoints.current);
    const onCanvas = !(event.target instanceof Element && event.target.closest("[data-box]"));
    tap.current =
      touchPoints.current.size === 1 && onCanvas
        ? { id: event.pointerId, x: event.clientX, y: event.clientY }
        : null;
  };
  const onTouchMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!touchPoints.current.has(event.pointerId)) {
      return;
    }
    touchPoints.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const last = pinch.current;
    const next = pinchOf(touchPoints.current);
    pinch.current = next;
    const element = canvas.current;
    if (!last || !next || !element) {
      return;
    }
    const rect = element.getBoundingClientRect();
    const cx = last.x - rect.left;
    const cy = last.y - rect.top;
    setView((current) => {
      const scale = clamp((current.scale * next.distance) / Math.max(last.distance, 1));
      const ratio = scale / current.scale;
      return {
        scale,
        x: cx - (cx - current.x) * ratio + next.x - last.x,
        y: cy - (cy - current.y) * ratio + next.y - last.y,
      };
    });
  };
  const onTouchUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = tap.current;
    if (
      start?.id === event.pointerId &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) < TAP_SLOP
    ) {
      onSelect(null);
    }
    tap.current = null;
    endTouch(event);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") {
      onTouchDown(event);
      return;
    }
    if (
      event.button !== 0 ||
      (event.target instanceof Element && event.target.closest("[data-box]"))
    ) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, moved: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") {
      onTouchMove(event);
      return;
    }
    const start = drag.current;
    if (!start) {
      return;
    }
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) {
      start.moved = true;
    }
    drag.current = { x: event.clientX, y: event.clientY, moved: start.moved };
    setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") {
      onTouchUp(event);
      return;
    }
    if (drag.current && !drag.current.moved) {
      onSelect(null);
    }
    drag.current = null;
  };

  const center = () => {
    const element = canvas.current;
    return element ? [element.clientWidth / 2, element.clientHeight / 2] : [0, 0];
  };
  const zoomButton = (factor: number) => () => {
    const [cx = 0, cy = 0] = center();
    zoomAt(factor, cx, cy);
  };

  const active = hovered ?? selected;
  const touches = (line: { source: string; target: string }) =>
    line.source === active || line.target === active;
  const near = new Set(
    layout.lines.flatMap((line) => (touches(line) ? [line.source, line.target] : [])),
  );
  const marker = (lit: boolean) => `url(#${id}-${lit ? "lit" : "dim"})`;

  return (
    <div className="relative min-w-0 flex-1 overflow-hidden">
      <div
        ref={canvas}
        className="absolute inset-0 cursor-grab touch-pan-x select-none active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={(event) => {
          drag.current = null;
          tap.current = null;
          endTouch(event);
        }}
      >
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{
            width: layout.width,
            height: layout.height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          }}
        >
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 overflow-visible"
            width={layout.width}
            height={layout.height}
          >
            <defs>
              {[false, true].map((lit) => (
                <marker
                  key={String(lit)}
                  id={`${id}-${lit ? "lit" : "dim"}`}
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="12"
                  markerHeight="12"
                  markerUnits="userSpaceOnUse"
                  orient="auto-start-reverse"
                >
                  <path
                    d="M0,1 L9,5 L0,9 Z"
                    className={lit ? "fill-foreground" : "fill-muted-foreground"}
                  />
                </marker>
              ))}
            </defs>
            {layout.lines.map((line) => {
              const lit = active !== null && touches(line);
              return (
                <path
                  key={line.id}
                  d={curveBetween(line.start, line.end)}
                  fill="none"
                  vectorEffect="non-scaling-stroke"
                  className={`transition-opacity ${lit ? "stroke-foreground" : "stroke-muted-foreground"} ${active !== null && !lit ? "opacity-30" : ""}`}
                  markerStart={line.arrow === "start" ? marker(lit) : undefined}
                  markerEnd={line.arrow === "end" ? marker(lit) : undefined}
                />
              );
            })}
          </svg>
          {layout.frames.map((frame) => (
            <div
              key={frame.id}
              className="absolute border"
              style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}
            >
              <span className="absolute top-2 left-3 font-mono text-xs text-muted-foreground">
                {frame.name}
              </span>
            </div>
          ))}
          {layout.lines.map((line) =>
            line.labels.length === 0 ? null : (
              <div
                key={line.id}
                className={`absolute -translate-1/2 bg-background px-1 text-center font-mono text-[11px] leading-[14px] whitespace-pre text-muted-foreground transition-opacity ${active !== null && !touches(line) ? "opacity-30" : ""}`}
                style={{
                  left: (line.start.x + line.end.x) / 2,
                  top: (line.start.y + line.end.y) / 2,
                }}
              >
                {line.labels.join("\n")}
              </div>
            ),
          )}
          {layout.placed.map((node) => (
            <div
              key={node.box.id}
              className="absolute"
              style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
            >
              <DiagramBox
                box={node.box}
                open={node.box.id === selected}
                dim={active !== null && node.box.id !== active && !near.has(node.box.id)}
                onSelect={() => onSelect(node.box.id === selected ? null : node.box.id)}
                onHover={(over) => setHovered(over ? node.box.id : null)}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="absolute bottom-3 left-3 flex border bg-background">
        <button
          type="button"
          onClick={zoomButton(1.25)}
          aria-label="Zoom in"
          title="Zoom in"
          className="p-1.5 hover:bg-muted"
        >
          <Plus className="size-4" />
        </button>
        <button
          type="button"
          onClick={zoomButton(0.8)}
          aria-label="Zoom out"
          title="Zoom out"
          className="border-l p-1.5 hover:bg-muted"
        >
          <Minus className="size-4" />
        </button>
        <button
          type="button"
          onClick={fit}
          aria-label="Fit"
          title="Fit"
          className="border-l p-1.5 hover:bg-muted"
        >
          <Maximize className="size-4" />
        </button>
      </div>
    </div>
  );
}
