const assert = require("node:assert/strict");
const test = require("node:test");
const {
  collectionCell,
  compareRows,
  editCard,
  parseCanvas,
  parseCollection,
  removeCard,
} = require("../src/viewData.ts");
const sample = require("../electron/welcome.cjs");
const board = JSON.parse(sample["Ideas.canvas"]);
const [file, text] = board.nodes;
const [edge] = board.edges;

test("sample canvas and collection validate without losing their fields", () => {
  assert.deepEqual(parseCanvas(sample["Ideas.canvas"]).data, board);
  assert.deepEqual(parseCollection(sample["Projects.base"]).data, {
    name: "Projects",
    filters: { folder: "Projects" },
    columns: ["title", "status", "priority", "tags"],
  });
  assert.deepEqual(parseCollection("").data, {});
  assert.deepEqual(parseCanvas('{"nodes":[],"edges":[]}').data, {
    nodes: [],
    edges: [],
  });
});

test("broken canvas nodes and connections surface a repair message", () => {
  for (const raw of ["{", "null", "[]", '{"nodes":{}}']) {
    assert.ok(parseCanvas(raw).error, raw);
  }
  for (const node of [
    null,
    { ...file, file: {} },
    { ...text, text: [] },
    { ...text, id: "" },
    { ...text, x: "100" },
    { ...text, width: 0 },
    { ...text, height: -1 },
    { ...text, color: 3 },
    { ...text, type: "unknown" },
    file,
  ]) {
    const raw = JSON.stringify({ nodes: [file, node], edges: [] });
    assert.ok(parseCanvas(raw).error, raw);
  }
  for (const edges of [
    [null],
    [edge, edge],
    [{ ...edge, label: {} }],
    [{ ...edge, fromNode: "missing" }],
    [{ ...edge, toNode: null }],
  ]) {
    const raw = JSON.stringify({ ...board, edges });
    assert.ok(parseCanvas(raw).error, raw);
  }
});

test("editing and deleting cards preserves metadata and unrelated connections", () => {
  const { x, y, width, height } = text;
  const group = {
    x,
    y,
    width,
    height,
    id: "g",
    type: "group",
    background: "Cover.jpg",
  };
  const link = {
    x,
    y,
    width,
    height,
    id: "l",
    type: "link",
    url: "https://example.org",
  };
  const extraEdge = { id: "e2", fromNode: "g", toNode: "l", fromSide: "right" };
  const input = {
    nodes: [file, { ...text, custom: { order: 7 } }, group, link],
    edges: [edge, extraEdge, { id: "e3", fromNode: text.id, toNode: file.id }],
    metadata: { origin: "another editor" },
  };
  const original = parseCanvas(JSON.stringify(input)).data;
  let data = editCard(original, text.id, "");
  data = editCard(data, "g", "Design");
  data = editCard(data, "l", "https://example.com");
  data = removeCard(data, file.id);
  assert.deepEqual(original, input);
  assert.deepEqual(parseCanvas(JSON.stringify(data)).data, {
    metadata: input.metadata,
    nodes: [
      { ...input.nodes[1], text: "" },
      { ...group, label: "Design" },
      { ...link, url: "https://example.com" },
    ],
    edges: [extraEdge],
  });
});

test("collections reject malformed YAML, names, columns and filters", () => {
  for (const value of [
    "[",
    "true",
    "name: {}",
    "columns: title",
    "columns: [title, 1]",
    "columns: [title, title]",
    "columns: []",
    "columns: [title, {}]",
    "filters: true",
    "filters: { tag: [one, two] }",
    "filters: { folder: 1 }",
  ])
    assert.ok(parseCollection(value).error, value);
});

test("collection cells handle nested properties and sort modification times chronologically", () => {
  const a = {
    mtime: Date.UTC(2025, 11, 31, 8),
    properties: { details: { toString: "custom" }, completed: false },
  };
  const b = { mtime: Date.UTC(2026, 0, 1, 8) };
  const c = { mtime: b.mtime + 1 };
  assert.equal(collectionCell(a, "details"), '{"toString":"custom"}');
  assert.equal(collectionCell(a, "completed"), "false");
  assert.equal(collectionCell(a, "constructor"), "");
  assert.ok(compareRows(a, b, "modified") < 0);
  assert.ok(compareRows(c, b, "modified") > 0);
});
