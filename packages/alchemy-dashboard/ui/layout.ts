// The places of a stage diagram's boxes, frames and lines, from dagre, left to right. It follows the
// layout of the stage diagram of apps/samebase (src/components/AlchemyStageDiagram.tsx).
import { Graph, layout, type EdgeLabel, type GraphLabel, type NodeLabel } from "@dagrejs/dagre";
import type { DiagramBoxPayload, StagePayload } from "../src/schema.ts";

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

/** Border and padding, the icon row, the link row, the bindings, and the "N more" row, in pixels. */
const boxHeight = (box: DiagramBoxPayload) =>
  72 +
  (box.link ? 24 : 0) +
  (ownBindings(box).length > 0 ? 8 + ownBindings(box).length * 20 : 0) +
  (box.folded.length > 0 ? 20 : 0);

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
    return { box, x: x - width / 2, y: y - height / 2, width, height };
  });
  const frames = [...new Set(boxes.map((box) => box.namespace.join("/")))]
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
  const side = (id: string, at: "left" | "right"): Point => {
    const node = placed.find((candidate) => candidate.box.id === id);
    return node
      ? { x: at === "left" ? node.x : node.x + node.width, y: node.y + node.height / 2 }
      : { x: 0, y: 0 };
  };
  const routed = lines.map((line) => ({
    ...line,
    start: side(line.source, "right"),
    end: side(line.target, "left"),
  }));
  const extent = [...placed, ...frames];
  const left = Math.min(0, ...extent.map((node) => node.x));
  const top = Math.min(0, ...extent.map((node) => node.y));
  const shift = <T extends Point>(node: T) => ({ ...node, x: node.x - left, y: node.y - top });
  return {
    placed: placed.map(shift),
    frames: frames.map(shift),
    lines: routed.map((line) => ({ ...line, start: shift(line.start), end: shift(line.end) })),
    width: Math.max(0, ...extent.map((node) => node.x + node.width)) - left,
    height: Math.max(0, ...extent.map((node) => node.y + node.height)) - top,
  };
}

export type DiagramLayout = ReturnType<typeof layoutDiagram>;

/** A curve from `start` to `end` that leaves and arrives level, as between two box sides. */
export function curveBetween(start: Point, end: Point) {
  const bend = Math.abs(end.x - start.x) / 2;
  return `M${start.x},${start.y} C${start.x + bend},${start.y} ${end.x - bend},${end.y} ${end.x},${end.y}`;
}
