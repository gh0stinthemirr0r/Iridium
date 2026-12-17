import type { Note } from "./types";

export type Point = { x: number; y: number };
export type Camera = Point & { zoom: number };
export type GraphNode = Point & {
  note: Note;
  degree: number;
};
export type GraphEdge = { from: GraphNode; to: GraphNode };
export type GraphModel = {
  nodes: GraphNode[];
  byPath: Map<string, GraphNode>;
  edges: GraphEdge[];
  linkCount: number;
};
export const edgeBudget = 3200;
export const buttonLimit = 120;
export const initialCamera: Camera = { x: 0, y: 0, zoom: 1 };

function neighborhood(notes: Note[], path: string) {
  const paths = new Set([path]);
  for (const note of notes) {
    if (note.path === path) {
      for (const link of note.links) if (link.target) paths.add(link.target);
    } else if (note.links.some((link) => link.target === path))
      paths.add(note.path);
  }
  return paths;
}

export function buildGraph(
  notes: Note[],
  local?: string,
  filter = "",
): GraphModel {
  const paths = local && neighborhood(notes, local);
  const query = filter.trim().toLowerCase();
  const byPath = new Map<string, GraphNode>();
  for (const note of notes) {
    if (paths && !paths.has(note.path)) continue;
    if (
      query &&
      !note.title.toLowerCase().includes(query) &&
      !note.path.toLowerCase().includes(query) &&
      !note.tags.some((tag) => ("#" + tag).toLowerCase().includes(query))
    )
      continue;
    byPath.set(note.path, { note, degree: 0, x: 0, y: 0 });
  }
  // Asynchronous indexing may deliver the same paths in different orders.
  const nodes = Array.from(byPath.values()).sort((a, b) =>
    a.note.path < b.note.path ? -1 : a.note.path > b.note.path ? 1 : 0,
  );
  const edges: GraphEdge[] = [];
  let linkCount = 0;
  // Count every link and compute exact degrees. Use a repeatable reservoir
  // sample for the overview so early alphabetical paths don't monopolize it.
  let seed = 23;
  for (const from of nodes) {
    for (const link of from.note.links) {
      const to = link.target && byPath.get(link.target);
      if (!to) continue;
      from.degree++;
      to.degree++;
      linkCount++;
      if (edges.length < edgeBudget) edges.push({ from, to });
      else {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const slot = Math.floor((seed / 4294967296) * linkCount);
        if (slot < edgeBudget) edges[slot] = { from, to };
      }
    }
  }
  // Keep the local note or highest-degree hub at the center. Sorting breaks
  // ties independently of filesystem read order. A sunflower spiral avoids
  // piling thousands of distinct notes on the same outer ring.
  nodes.sort(
    (a, b) =>
      Number(b.note.path === local) - Number(a.note.path === local) ||
      b.degree - a.degree,
  );
  const count = nodes.length;
  for (let i = 1; i < count; i++) {
    const angle =
      count <= 10 ? ((i - 1) * Math.PI * 2) / (count - 1) : i * 2.39996323;
    const radius = count <= 10 ? 0.85 : Math.sqrt(i / (count - 1));
    nodes[i].x = Math.cos(angle) * radius;
    nodes[i].y = Math.sin(angle) * radius;
  }
  return { nodes, byPath, edges, linkCount };
}

// Selection uses the complete link set, even for edges omitted in the overview.
export function neighbors(model: GraphModel, selected?: GraphNode) {
  const adjacent = new Set<GraphNode>();
  if (!selected) return adjacent;
  for (const link of selected.note.links) {
    const other = link.target && model.byPath.get(link.target);
    if (other) adjacent.add(other);
  }
  for (const node of model.nodes)
    if (node.note.links.some((link) => link.target === selected.note.path))
      adjacent.add(node);
  adjacent.delete(selected);
  return adjacent;
}

export type Size = { width: number; height: number };
export function projection(size: Size, camera: Camera) {
  return {
    x: size.width / 2 + camera.x,
    y: size.height / 2 + camera.y,
    scaleX:
      Math.max(12, size.width / 2 - Math.min(size.width * 0.14, 82)) *
      camera.zoom,
    scaleY:
      Math.max(12, size.height / 2 - Math.min(size.height * 0.16, 46)) *
      camera.zoom,
  };
}

export type Projection = ReturnType<typeof projection>;
export function toScreen(point: Point, view: Projection): Point {
  return {
    x: view.x + point.x * view.scaleX,
    y: view.y + point.y * view.scaleY,
  };
}
export function toGraph(point: Point, view: Projection): Point {
  return {
    x: (point.x - view.x) / view.scaleX,
    y: (point.y - view.y) / view.scaleY,
  };
}

// Anchor is relative to the center of the viewport.
export function zoomAt(
  camera: Camera,
  factor: number,
  anchor: Point = { x: 0, y: 0 },
): Camera {
  const zoom = Math.min(32, Math.max(0.4, camera.zoom * factor));
  const ratio = zoom / camera.zoom;
  return {
    x: anchor.x + (camera.x - anchor.x) * ratio,
    y: anchor.y + (camera.y - anchor.y) * ratio,
    zoom,
  };
}

export function hitTest(
  model: GraphModel,
  point: Point,
  view: Projection,
  moved: Map<string, Point>,
  radius: number,
) {
  let nearest: GraphNode | undefined;
  let best = radius * radius;
  for (const node of model.nodes) {
    const position = moved.get(node.note.path) ?? node;
    const dx = view.x + position.x * view.scaleX - point.x;
    const dy = view.y + position.y * view.scaleY - point.y;
    const distance = dx * dx + dy * dy;
    if (distance <= best) {
      nearest = node;
      best = distance;
    }
  }
  return nearest;
}
