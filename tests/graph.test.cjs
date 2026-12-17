const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  buildGraph,
  edgeBudget,
  hitTest,
  initialCamera,
  neighbors,
  projection,
  toGraph,
  toScreen,
  zoomAt,
} = require("../src/graphModel.ts");

function note(path, targets = [], tags = []) {
  return {
    path,
    title: path.split("/").pop().slice(0, -3),
    tags,
    links: targets.map((target) => ({ target })),
  };
}
const vault = [
  note("A.md", ["B.md", "B.md", "Reading/C.md", null, "asset.png"]),
  note("B.md", ["D.md"], ["Garden"]),
  note("Reading/C.md", ["B.md", "Reading/C.md"], ["garden/design"]),
  note("D.md", ["A.md"]),
  note("Unrelated.md"),
];

test("local graph includes only the note, its inbound links and its outbound links", () => {
  const local = buildGraph(vault, "B.md");
  assert.deepEqual(
    new Set(local.byPath.keys()),
    new Set(["A.md", "B.md", "Reading/C.md", "D.md"]),
  );
  assert.equal(local.nodes[0].note.path, "B.md");
  assert.equal(local.linkCount, 7);
  assert.equal(local.byPath.get("A.md").degree, 4);
  assert.equal(local.byPath.get("Reading/C.md").degree, 4);
  assert.deepEqual(
    [...neighbors(local, local.byPath.get("Reading/C.md"))]
      .map((n) => n.note.path)
      .sort(),
    ["A.md", "B.md"],
  );
  const isolated = buildGraph(vault, "Unrelated.md");
  assert.equal(isolated.nodes.length, 1);
  assert.equal(isolated.linkCount, 0);
  assert.equal(buildGraph(vault, "missing.md").nodes.length, 0);
});

test("graph filters match note title, path or tag and recompute scope and link counts", () => {
  const tagged = buildGraph(vault, undefined, "  #GARDEN ");
  assert.deepEqual(
    new Set(tagged.byPath.keys()),
    new Set(["B.md", "Reading/C.md"]),
  );
  assert.equal(tagged.linkCount, 2);
  assert.equal(tagged.byPath.get("B.md").degree, 1);
  assert.equal(buildGraph(vault, "A.md", "reading/").nodes.length, 1);
  assert.equal(buildGraph(vault, "B.md", "unrelated").nodes.length, 0);
  assert.equal(
    buildGraph([{ ...note("A.md"), title: "White birds" }], undefined, "BIRDS")
      .nodes.length,
    1,
  );
});

test("10,000 notes retain distinct positions and exact counts with bounded, repeatable sampling", () => {
  const count = 10000;
  const files = Array.from({ length: count }, (_, i) =>
    note(i + ".md", [((i + 1) % count) + ".md"]),
  );
  const forward = buildGraph(files);
  const reverse = buildGraph(files.toReversed());
  assert.equal(forward.nodes.length, count);
  assert.equal(forward.linkCount, count);
  assert.ok(forward.nodes.every((node) => node.degree === 2));
  assert.equal(
    new Set(forward.nodes.map((n) => [n.x, n.y].join(","))).size,
    count,
  );
  assert.equal(forward.edges.length, edgeBudget);
  const paths = (g) => g.edges.map((e) => e.from.note.path);
  assert.deepEqual(paths(forward), paths(reverse));
  const rendered = new Set(paths(forward));
  const omitted = forward.nodes.find((n) => !rendered.has(n.note.path));
  const index = Number(omitted.note.title);
  const adjacent = neighbors(forward, omitted);
  assert.equal(adjacent.size, 2);
  assert.ok(adjacent.has(forward.byPath.get(((index + 1) % count) + ".md")));
});

test("a zoomed viewport keeps the pointer attached to the same graph coordinate", () => {
  const size = { width: 540, height: 230 };
  const camera = { x: 40, y: -25, zoom: 1.75 };
  const cursor = { x: 116, y: 74 };
  const anchor = {
    x: cursor.x - size.width / 2,
    y: cursor.y - size.height / 2,
  };
  const point = toGraph(cursor, projection(size, camera));
  for (const factor of [0.001, 0.6, 1.25, 900]) {
    const changed = zoomAt(camera, factor, anchor);
    assert.ok(changed.zoom >= 0.4 && changed.zoom <= 32);
    const screen = toScreen(point, projection(size, changed));
    assert.ok(Math.abs(screen.x - cursor.x) < 1e-9);
    assert.ok(Math.abs(screen.y - cursor.y) < 1e-9);
  }
});

test("hit testing follows dragged positions and changing aspect ratios", () => {
  const graph = buildGraph([note("A.md"), note("B.md")]);
  const node = graph.byPath.get("B.md");
  const moved = new Map([["B.md", { x: 0.4, y: -0.25 }]]);
  for (const size of [
    { width: 1024, height: 480 },
    { width: 310, height: 600 },
  ]) {
    const view = projection(size, initialCamera);
    assert.equal(
      hitTest(graph, toScreen(node, view), view, new Map(), 8),
      node,
    );
    assert.equal(
      hitTest(graph, toScreen(node, view), view, moved, 8),
      undefined,
    );
    assert.equal(
      hitTest(graph, toScreen(moved.get("B.md"), view), view, moved, 8),
      node,
    );
    assert.equal(hitTest(graph, { x: 1, y: 1 }, view, moved, 8), undefined);
  }
});
