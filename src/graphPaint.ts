import {
  edgeBudget,
  toScreen,
  type GraphModel,
  type GraphNode,
  type Point,
  type Projection,
  type Size,
} from "./graphModel";

type Scene = {
  model: GraphModel;
  view: Projection;
  moved: Map<string, Point>;
  size: Size;
  selected?: GraphNode;
  hovered?: GraphNode;
  adjacent: Set<GraphNode>;
  radius: number;
};

export function drawGraph(canvas: HTMLCanvasElement, scene: Scene) {
  const { model, view, moved, size, selected, hovered, adjacent, radius } =
    scene;
  const { width, height } = size;
  const ctx = canvas.getContext("2d");
  if (!ctx || !width || !height) return;
  const dpr = Math.min(2, window.devicePixelRatio);
  if (canvas.width !== Math.round(width * dpr))
    canvas.width = Math.round(width * dpr);
  if (canvas.height !== Math.round(height * dpr))
    canvas.height = Math.round(height * dpr);
  const styles = getComputedStyle(canvas);
  const color = (name: string) => styles.getPropertyValue("--" + name).trim();
  const accent = color("accent");
  const position = (node: GraphNode) =>
    toScreen(moved.get(node.note.path) ?? node, view);
  const visible = (p: Point) =>
    p.x >= -14 && p.x <= width + 14 && p.y >= -14 && p.y <= height + 14;
  const link = (a: Point, b: Point) => {
    if (
      (a.x < 0 && b.x < 0) ||
      (a.y < 0 && b.y < 0) ||
      (a.x > width && b.x > width) ||
      (a.y > height && b.y > height)
    )
      return;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  };
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  // Batch lines by style, then draw selected relationships on top.
  ctx.beginPath();
  ctx.lineWidth = model.edges.length > 300 ? 0.65 : 1.2;
  ctx.strokeStyle = color("graph-edge");
  ctx.globalAlpha = selected ? 0.2 : model.edges.length > 300 ? 0.42 : 0.85;
  for (const { from, to } of model.edges) link(position(from), position(to));
  ctx.stroke();
  if (selected) {
    const center = position(selected);
    ctx.beginPath();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.8;
    let count = 0;
    for (const node of adjacent) {
      if (count++ >= edgeBudget) break;
      link(center, position(node));
    }
    ctx.stroke();
  }
  const dot = (p: Point, r: number) => {
    ctx.moveTo(p.x + r, p.y);
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  };
  const nodeRadius = (node: GraphNode) =>
    radius * (1 + Math.min(0.65, Math.log2(1 + node.degree) * 0.15));
  const groups = [color("graph-dot"), color("graph-hub"), accent];
  const labelCandidates: GraphNode[] = [];
  if (hovered) labelCandidates.push(hovered);
  if (selected) labelCandidates.push(selected);
  if (selected)
    for (const n of adjacent) {
      if (labelCandidates.length >= 60) break;
      labelCandidates.push(n);
    }
  // Tiny overview dots use fillRect to avoid thousands of path segments.
  for (const [index, fill] of groups.entries()) {
    ctx.fillStyle = fill;
    ctx.globalAlpha = selected && index !== 2 ? 0.34 : 1;
    ctx.beginPath();
    for (const node of model.nodes) {
      if (node === selected || node === hovered) continue;
      const group = adjacent.has(node) ? 2 : node.degree > 2 ? 1 : 0;
      if (group !== index) continue;
      const p = position(node);
      if (!visible(p)) continue;
      const r = nodeRadius(node);
      if (radius >= 3.8 && !selected && labelCandidates.length < 90)
        labelCandidates.push(node);
      if (r < 2.8) ctx.fillRect(p.x - r, p.y - r, 2 * r, 2 * r);
      else dot(p, r);
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const node of new Set([selected, hovered])) {
    if (!node) continue;
    const p = position(node),
      r = Math.max(4, nodeRadius(node));
    ctx.fillStyle = accent;
    ctx.beginPath();
    dot(p, r);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = accent;
    ctx.beginPath();
    dot(p, r + 4);
    ctx.stroke();
  }
  ctx.font = '12px "Segoe UI", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 4;
  ctx.lineJoin = "round";
  ctx.strokeStyle = color("background");
  const labels: (Point & { half: number })[] = [];
  const text = color("text"),
    muted = color("muted");
  for (const node of new Set(labelCandidates)) {
    if (labels.length >= 36) break;
    const p = position(node);
    if (!visible(p)) continue;
    const t = node.note.title;
    const title = t.length > 32 ? t.slice(0, 30) + "…" : t;
    const half = ctx.measureText(title).width / 2 + 4;
    const x = Math.max(half, Math.min(width - half, p.x));
    const offset = nodeRadius(node) + 17;
    const y = p.y + offset + 9 > height ? p.y - offset : p.y + offset;
    if (
      labels.some(
        (other) =>
          Math.abs(other.y - y) < 18 &&
          Math.abs(other.x - x) < other.half + half,
      )
    )
      continue;
    labels.push({ x, y, half });
    ctx.fillStyle = node === hovered || node === selected ? text : muted;
    ctx.strokeText(title, x, y);
    ctx.fillText(title, x, y);
  }
  ctx.restore();
  canvas.dataset.ready = "true";
}
