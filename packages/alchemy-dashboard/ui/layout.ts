// The places of a stage diagram's boxes, frames and lines, from dagre, left to right, and then with
// the boxes that the user moved or resized.
import { Graph, layout, type EdgeLabel, type GraphLabel, type NodeLabel } from "@dagrejs/dagre";
import type { DiagramBoxPayload, StagePayload } from "../src/schema.ts";
import type { BoxChange } from "../src/uiStateSchema.ts";

type Diagram = StagePayload["diagram"];

export const BOX_WIDTH = 248;

/** The bindings that a box lists: a binding to another box is the line to that box instead. */
export const ownBindings = (box: DiagramBoxPayload) =>
  box.bindings.filter((binding) => binding.box === null);

/**
The resources that a box lists, each once: the Cloudflare Email box holds its rows in `rows` and
again in `folded`.
*/
export const boxResources = ({ resources }: StagePayload, box: DiagramBoxPayload) => {
  const byFqn = new Map(resources.map((resource) => [resource.fqn, resource]));
  return [...new Set([...box.rows, ...box.folded])]
    .map((fqn) => byFqn.get(fqn))
    .filter((resource) => resource !== undefined);
};

/** The text of a binding in a box: its name, its kind, and its target when it has one. */
export const bindingText = ({ name, kind, target }: DiagramBoxPayload["bindings"][number]) =>
  [name, kind, target].filter((part) => part !== null).join(" ");

/**
The lines that `text` takes in `width` pixels, at most `max`. A character is 0.62 of `fontSize`, a
little wider than the monospace fonts are, so a text is never cut before the lines that it gets.
*/
const linesOf = (text: string, width: number, fontSize: number, max: number) =>
  Math.min(max, Math.max(1, Math.ceil((text.length * fontSize * 0.62) / width)));

/** The box without its border and padding, and the space beside the icon and beside a binding's icon. */
const INNER_WIDTH = BOX_WIDTH - 22;
const TEXT_WIDTH = INNER_WIDTH - 54;
const BINDING_WIDTH = INNER_WIDTH - 20;

/**
The lines that each text of a box gets. The layout needs the height of a box before the browser
draws it, so the box shows each text with these lines and cuts the rest.
*/
export const boxLines = (box: DiagramBoxPayload) => ({
  name: linesOf(box.name, TEXT_WIDTH, 13, 3),
  typeName: linesOf(box.typeName, TEXT_WIDTH, 12, 2),
  link: box.link === null ? 0 : linesOf(new URL(box.link).host, INNER_WIDTH, 12, 2),
  bindings: ownBindings(box).map((binding) => linesOf(bindingText(binding), BINDING_WIDTH, 12, 2)),
});

/** Border and padding, the icon row, the link row, the bindings, and the "N more" row, in pixels. */
const boxHeight = (box: DiagramBoxPayload) => {
  const lines = boxLines(box);
  const bindings = lines.bindings.reduce((sum, count) => sum + count * 20, 0);
  return (
    22 +
    Math.max(50, Math.ceil(lines.name * 16.9 + lines.typeName * 16)) +
    (lines.link > 0 ? 6 + lines.link * 18 : 0) +
    (bindings > 0 ? 8 + bindings : 0) +
    (box.folded.length > 0 ? 20 : 0)
  );
};

const FRAME_PADDING = 12;
const FRAME_TITLE = 24;

export type Point = { x: number; y: number };

/**
A line between a box with a URL and a box without one starts at the box with the URL, so boxes with
a URL come first. The arrow of a line points at the box that the other box depends on. A namespace
is a dagre cluster, drawn as a frame around its boxes.
*/
export function layoutDiagram({ boxes, lines: diagramLines }: Diagram) {
  const graph = new Graph<GraphLabel, NodeLabel, EdgeLabel>({ compound: true });
  const longest = Math.max(0, ...diagramLines.flatMap((line) => line.labels.map((l) => l.length)));
  // A label is 11px monospace text, about 6.7px for each character.
  graph.setGraph({ rankdir: "LR", nodesep: 32, ranksep: Math.max(72, longest * 6.7 + 48) });
  const byId = new Map(boxes.map((box) => [box.id, box]));
  for (const box of boxes) {
    graph.setNode(box.id, { width: BOX_WIDTH, height: boxHeight(box) });
    if (box.namespace.length > 0) {
      const frame = `namespace:${box.namespace.join("/")}`;
      graph.setNode(frame, { width: 0, height: 0 });
      graph.setParent(box.id, frame);
    }
  }
  const hasUrl = (id: string) => (byId.get(id)?.urls.length ?? 0) > 0;
  const lines = diagramLines.map((line, index) => {
    const dependent = line.from === line.b ? line.b : line.a;
    const other = dependent === line.a ? line.b : line.a;
    const reversed = hasUrl(other) && !hasUrl(dependent);
    const [source, target] = reversed ? [other, dependent] : [dependent, other];
    graph.setEdge(source, target, {});
    return {
      id: `line-${index}`,
      source,
      target,
      arrow: line.from === null ? null : reversed ? ("start" as const) : ("end" as const),
      labels: line.labels,
    };
  });
  // dagre puts every box without lines in its first column, so such a box without a URL gets a
  // hidden line from a box with a URL, of its own namespace when one has a URL.
  const linked = new Set(lines.flatMap((line) => [line.source, line.target]));
  const entries = boxes.filter((box) => box.urls.length > 0);
  for (const box of boxes.filter((box) => !linked.has(box.id) && box.urls.length === 0)) {
    const entry =
      entries.find((other) => other.namespace.join("/") === box.namespace.join("/")) ??
      entries.at(0);
    if (entry) {
      graph.setEdge(entry.id, box.id, {});
    }
  }
  layout(graph);

  // dagre sets `x` and `y`, the centre, of every node in `layout`.
  const placed = boxes.map((box) => {
    const { x = 0, y = 0, width, height } = graph.node(box.id);
    return { box, x: x - width / 2, y: y - height / 2, width, height, sized: false };
  });
  const { x, y } = boundsOf([...placed, ...framesOf(placed)]);
  return drawn(
    placed.map((node) => ({ ...node, x: node.x - x, y: node.y - y })),
    lines,
  );
}

type Rect = { x: number; y: number; width: number; height: number };

/** A box in its place. `sized` is true when its size is set, not the one its texts give. */
type Placed = Rect & { box: DiagramBoxPayload; sized: boolean };

type Line = {
  id: string;
  source: string;
  target: string;
  arrow: "start" | "end" | null;
  labels: ReadonlyArray<string>;
};

/** A frame around the boxes of each namespace. */
const framesOf = (placed: ReadonlyArray<Placed>) =>
  [...new Set(placed.map((node) => node.box.namespace.join("/")))]
    .filter((name) => name !== "")
    .map((name) => {
      const members = placed.filter((node) => node.box.namespace.join("/") === name);
      const x = Math.min(...members.map((node) => node.x)) - FRAME_PADDING;
      const y = Math.min(...members.map((node) => node.y)) - FRAME_PADDING - FRAME_TITLE;
      return {
        id: `namespace:${name}`,
        name,
        x,
        y,
        width: Math.max(...members.map((node) => node.x + node.width)) + FRAME_PADDING - x,
        height: Math.max(...members.map((node) => node.y + node.height)) + FRAME_PADDING - y,
      };
    });

const boundsOf = (extent: ReadonlyArray<Rect>): Rect => {
  if (extent.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const x = Math.min(...extent.map((node) => node.x));
  const y = Math.min(...extent.map((node) => node.y));
  return {
    x,
    y,
    width: Math.max(...extent.map((node) => node.x + node.width)) - x,
    height: Math.max(...extent.map((node) => node.y + node.height)) - y,
  };
};

/** The frames, the lines from side to side of their boxes, and the bounds of it all. */
const drawn = (placed: ReadonlyArray<Placed>, lines: ReadonlyArray<Line>) => {
  const byId = new Map(placed.map((node) => [node.box.id, node]));
  const side = (id: string, at: "left" | "right"): Point => {
    const node = byId.get(id);
    return node
      ? { x: at === "left" ? node.x : node.x + node.width, y: node.y + node.height / 2 }
      : { x: 0, y: 0 };
  };
  const frames = framesOf(placed);
  return {
    placed,
    frames,
    lines: lines.map(({ id, source, target, arrow, labels }) => ({
      id,
      source,
      target,
      arrow,
      labels,
      start: side(source, "right"),
      end: side(target, "left"),
    })),
    ...boundsOf([...placed, ...frames]),
  };
};

export type DiagramLayout = ReturnType<typeof drawn>;

/**
`layout` with the boxes moved and sized by `changes`, by box id. The bounds may start below 0, so
that nothing else moves while a box is dragged.
*/
export function arrangeDiagram(
  layout: DiagramLayout,
  changes: Readonly<Record<string, BoxChange>>,
): DiagramLayout {
  return drawn(
    layout.placed.map((node) => {
      const change = changes[node.box.id];
      return change === undefined
        ? node
        : {
            ...node,
            x: node.x + change.dx,
            y: node.y + change.dy,
            width: change.width ?? node.width,
            height: change.height ?? node.height,
            sized: change.width !== null || change.height !== null,
          };
    }),
    layout.lines,
  );
}

/** A curve from `start` to `end` that leaves and arrives level, as between two box sides. */
export function curveBetween(start: Point, end: Point) {
  const bend = Math.abs(end.x - start.x) / 2;
  return `M${start.x},${start.y} C${start.x + bend},${start.y} ${end.x - bend},${end.y} ${end.x},${end.y}`;
}
