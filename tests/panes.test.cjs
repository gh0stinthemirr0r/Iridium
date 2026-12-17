const test = require("node:test");
const assert = require("node:assert/strict");
const {
  singlePane,
  listPanes,
  changeLayout,
  restoreLayout,
  serializeLayout,
} = require("../src/panes.ts");
const {
  readLayout,
  paneLimit,
  historyLimit,
} = require("../electron/layout.mjs");
const { settingsFrom } = require("../electron/settings.cjs");

const act = (state, type, fields = {}) =>
  changeLayout(state, { type, id: state.focused, ...fields });
const open = (state, path) => act(state, "open", { path });
const split = (state, direction = "right") =>
  act(state, "split", { direction });
const vault = (...files) => ({
  entries: files.map((path) => ({ path, type: "file" })),
  notes: files.filter((path) => path.endsWith(".md")).map((path) => ({ path })),
});

test("a split copies the selected tab and mode but keeps navigation independent", () => {
  const prior = act(open(singlePane("A.md"), "B.md"), "mode", { mode: "live" });
  const state = split(prior);
  const [left, right] = listPanes(state.tree);
  assert.equal(state.tree.direction, "right");
  assert.equal(state.focused, right.id);
  assert.deepEqual(left, prior.tree);
  assert.deepEqual(right.tabs, ["B.md"]);
  assert.equal(right.mode, "live");
  assert.deepEqual(right.back, []);
  const next = act(open(state, "C.md"), "mode", { mode: "source" });
  assert.deepEqual(next.tree.first.tabs, ["A.md", "B.md"]);
  assert.equal(next.tree.first.mode, "live");
  assert.deepEqual(next.tree.second.back, ["B.md"]);
  assert.equal(next.tree.second.mode, "source");
  assert.deepEqual(right.tabs, ["B.md"]);
  assert.equal(act(next, "focus", { id: left.id }).focused, left.id);
  assert.equal(act(next, "focus", { id: "missing" }), next);
});

test("splits stop at the pane limit and a new split after a merge keeps unique IDs", () => {
  let state = singlePane("A.md");
  for (let i = 1; i < paneLimit; i++)
    state = split(state, i % 2 ? "down" : "right");
  assert.equal(listPanes(state.tree).length, paneLimit);
  assert.equal(split(state), state);
  assert.deepEqual(readLayout(state), state);
  const again = split(act(state, "closePane"));
  assert.equal(listPanes(again.tree).length, paneLimit);
  assert.deepEqual(readLayout(again), again);
  const oversized = {
    tree: {
      ...state.tree,
      id: "extra",
      first: state.tree,
      second: { ...singlePane().tree, id: "overflow" },
    },
  };
  assert.equal(readLayout(oversized), null);
});

test("resizing targets one divider, clamps both extremes and ignores non-finite ratios", () => {
  const state = split(split(singlePane()), "down");
  const id = state.tree.second.id;
  const resize = (ratio) => act(state, "resize", { id, ratio });
  assert.equal(resize(-1).tree.second.ratio, 0.1);
  assert.equal(resize(3).tree.second.ratio, 0.9);
  assert.equal(resize(0.36).tree.second.ratio, 0.36);
  assert.equal(resize(0.36).tree.ratio, state.tree.ratio);
  assert.equal(resize(0.36).focused, state.focused);
  for (const ratio of [NaN, Infinity, -Infinity])
    assert.equal(resize(ratio), state);
});

test("closing a selected tab falls back to its neighbor and the final pane stays available", () => {
  const state = split(open(singlePane("A.md"), "B.md"));
  const left = state.tree.first.id;
  const next = act(state, "closeTab", { id: left, path: "B.md" });
  assert.equal(next.tree.first.active, "A.md");
  assert.deepEqual(next.tree.first.back, []);
  assert.equal(next.tree.second.active, "B.md");
  assert.equal(next.focused, state.focused);
  const one = act(next, "closeTab", { path: "B.md" });
  assert.equal(one.focused, left);
  assert.equal(one.tree.kind, "pane");
  assert.equal(one.tree.active, "A.md");
  const empty = act(one, "closeTab", { path: "A.md" });
  assert.equal(empty.tree.active, null);
  assert.deepEqual(empty.tree.tabs, []);
  assert.equal(act(empty, "closePane"), empty);
});

test("closing beside a nested split merges into the closest leaf without changing its selection", () => {
  const pair = split(open(singlePane("A.md"), "B.md"));
  const three = open(split(open(pair, "C.md"), "down"), "D.md");
  const [left, top, bottom] = listPanes(three.tree);
  const merged = act(three, "closePane", { id: left.id });
  assert.equal(merged.focused, top.id);
  assert.equal(merged.tree.direction, "down");
  assert.deepEqual(merged.tree.first.tabs, ["B.md", "C.md", "A.md"]);
  assert.equal(merged.tree.first.active, "C.md");
  assert.deepEqual(merged.tree.second, bottom);

  const mirrored = {
    ...three,
    tree: { ...three.tree, first: three.tree.second, second: left },
  };
  const other = act(mirrored, "closePane", { id: left.id });
  assert.equal(other.focused, bottom.id);
  assert.deepEqual(other.tree.first, top);
  assert.deepEqual(other.tree.second.tabs, ["C.md", "D.md", "A.md", "B.md"]);
  assert.equal(other.tree.second.active, "D.md");
});

test("moving tabs deduplicates the destination and ignores stale or self drops", () => {
  const pair = open(split(open(singlePane("A.md"), "B.md")), "C.md");
  const from = pair.tree.first.id,
    id = pair.tree.second.id;
  const moved = act(pair, "moveTab", { from, id, path: "B.md" });
  assert.deepEqual(moved.tree.first.tabs, ["A.md"]);
  assert.equal(moved.tree.first.active, "A.md");
  assert.deepEqual(moved.tree.second.tabs, ["B.md", "C.md"]);
  assert.equal(moved.tree.second.active, "B.md");
  assert.equal(moved.focused, id);
  assert.equal(act(moved, "moveTab", { from, id, path: "B.md" }), moved);
  assert.equal(act(moved, "moveTab", { from: id, id, path: "C.md" }), moved);
  const back = act(moved, "moveTab", { from: id, id: from, path: "C.md" });
  assert.equal(back.focused, from);
  assert.deepEqual(back.tree.first.tabs, ["A.md", "C.md"]);
  assert.equal(back.tree.first.active, "C.md");
  assert.deepEqual(back.tree.second.tabs, ["B.md"]);
});

test("navigation reopens closed tabs, clears forward history on new visits and never passes either end", () => {
  const first = singlePane("A.md");
  assert.equal(act(first, "back"), first);
  const last = open(open(first, "B.md"), "C.md");
  assert.equal(act(last, "forward"), last);
  const middle = act(last, "back");
  assert.equal(middle.tree.active, "B.md");
  assert.deepEqual(middle.tree.forward, ["C.md"]);
  assert.deepEqual(open(middle, "B.md"), middle);
  const closed = act(middle, "closeTab", { path: "C.md" });
  assert.deepEqual(act(closed, "forward"), last);
  const alternate = open(middle, "D.md");
  assert.deepEqual(alternate.tree.forward, []);
  assert.deepEqual(alternate.tree.back, ["A.md", "B.md"]);
  assert.equal(act(act(alternate, "back"), "back").tree.active, "A.md");
});

test("only the most recent visits survive the history limit, including after loading settings", () => {
  let state = singlePane("0.md");
  for (let i = 1; i <= historyLimit + 2; i++) state = open(state, i + ".md");
  assert.equal(state.tree.back.length, historyLimit);
  assert.equal(state.tree.back[0], "2.md");
  const old = state.tree.back;
  const long = ["old.md", ...old];
  const restored = readLayout({
    tree: { ...state.tree, back: long, forward: long },
  });
  assert.deepEqual(restored.tree.back, old);
  assert.deepEqual(restored.tree.forward, old);
});

test("malformed trees are rejected and cannot replace a valid saved layout", () => {
  const good = split(singlePane("A.md"));
  const current = settingsFrom(serializeLayout(good));
  const { tree } = good;
  const cyclic = { ...tree };
  cyclic.first = cyclic;
  for (const node of [
    null,
    cyclic,
    { ...tree, direction: "left" },
    { ...tree, second: tree.first },
    { ...tree, second: null },
    { ...tree.first, tabs: "A.md" },
    { ...tree.first, id: "bad id" },
    { ...tree.first, kind: "unknown" },
  ]) {
    const paneLayout = { tree: node, focused: "invalid" };
    assert.equal(readLayout(paneLayout), null);
    assert.deepEqual(settingsFrom({ paneLayout }, current).paneLayout, good);
    assert.equal(settingsFrom({ paneLayout }).paneLayout, null);
  }
  assert.equal(settingsFrom({ paneLayout: null }, current).paneLayout, null);
});

test("settings clean unsafe paths, duplicates, invalid modes and missing focus in current and named layouts", () => {
  const paneLayout = split(singlePane("A.md"));
  paneLayout.tree.ratio = NaN;
  paneLayout.focused = paneLayout.tree.id;
  Object.assign(paneLayout.tree.first, {
    tabs: [
      true,
      "../A.md",
      "A.md",
      "A.md",
      "C:/private",
      ".iridium/settings.json",
    ],
    active: "absent.md",
    mode: "bad",
    back: ["@tasks", null, "/tmp/file"],
    forward: "A.md",
  });
  const settings = settingsFrom({
    paneLayout,
    workspaces: [{ name: "Desk", tabs: ["A.md"], paneLayout }],
  });
  const result = settings.paneLayout;
  assert.deepEqual(settings.workspaces[0].paneLayout, result);
  assert.equal(result.tree.ratio, 0.5);
  assert.equal(result.focused, result.tree.first.id);
  assert.deepEqual(result.tree.first, {
    ...singlePane("A.md").tree,
    back: ["@tasks"],
  });
});

test("legacy tabs restore valid files and views and choose a default only on startup", () => {
  const v = vault("A.md", "Welcome.md", "Plan.canvas");
  const saved = settingsFrom({
    tabs: ["gone.md", "A.md", "@graph", "@tasks", "Plan.canvas"],
    active: "gone.md",
  });
  const restored = restoreLayout(v, saved, true);
  assert.deepEqual(restored.tree.tabs, [
    "A.md",
    "@graph",
    "@tasks",
    "Plan.canvas",
  ]);
  assert.equal(restored.tree.active, "A.md");
  assert.equal(
    restoreLayout(v, { ...saved, active: "@tasks" }, false).tree.active,
    "@tasks",
  );
  assert.deepEqual(
    restoreLayout(v, settingsFrom(), true),
    singlePane("Welcome.md"),
  );
  assert.deepEqual(
    restoreLayout(vault("A.md"), settingsFrom(), true),
    singlePane("A.md"),
  );
  assert.deepEqual(restoreLayout(v, settingsFrom(), false), singlePane());
  assert.deepEqual(restoreLayout(vault(), settingsFrom(), true), singlePane());
});

test("restoring filters missing notes, folders and invalid local graphs from every pane and history stack", () => {
  const v = vault("A.md");
  v.entries.push({ type: "folder", path: "Folder" });
  let state = open(singlePane("@local/A.md"), "Folder");
  state = split(open(state, "Gone.md"));
  state = act(open(open(state, "@tasks"), "@local/Gone.md"), "back");
  const restored = restoreLayout(v, serializeLayout(state), true);
  const [left, right] = listPanes(restored.tree);
  assert.deepEqual(left.tabs, ["@local/A.md"]);
  assert.equal(left.active, "@local/A.md");
  assert.deepEqual(right.tabs, ["@tasks"]);
  assert.deepEqual(right.back, []);
  assert.deepEqual(right.forward, []);
});

test("renaming a note updates local graph history even after its tab closes", () => {
  const state = open(open(singlePane("A.md"), "@local/A.md"), "B.md");
  const closed = act(state, "closeTab", { path: "@local/A.md" });
  const renamed = act(closed, "remap", { from: "A.md", to: "New.md" });
  assert.deepEqual(renamed.tree.tabs, ["New.md", "B.md"]);
  const reopened = act(renamed, "back");
  assert.equal(reopened.tree.active, "@local/New.md");
  assert.equal(act(reopened, "back").tree.active, "New.md");
  const trashed = act(reopened, "remap", { from: "New.md", to: null });
  assert.deepEqual(trashed.tree.tabs, ["B.md"]);
  assert.equal(trashed.tree.active, "B.md");
  assert.equal(act(trashed, "back"), trashed);
});

test("folder moves and trash remap local graph tabs and history without matching sibling path prefixes", () => {
  let state = split(open(singlePane("Plans/A.md"), "@local/Plans/A.md"));
  state = act(open(open(state, "Plans2/B.md"), "Plans/C.md"), "back");
  const moved = changeLayout(state, {
    type: "remap",
    from: "Plans",
    to: "Next/Ideas",
  });
  const [left, right] = listPanes(moved.tree);
  assert.equal(left.active, "@local/Next/Ideas/A.md");
  assert.deepEqual(left.back, ["Next/Ideas/A.md"]);
  assert.deepEqual(right.tabs, [
    "@local/Next/Ideas/A.md",
    "Plans2/B.md",
    "Next/Ideas/C.md",
  ]);
  assert.deepEqual(right.back, ["@local/Next/Ideas/A.md"]);
  assert.deepEqual(right.forward, ["Next/Ideas/C.md"]);
  const trashed = changeLayout(moved, {
    type: "remap",
    from: "Next/Ideas",
    to: null,
  });
  assert.equal(trashed.tree.first.active, null);
  assert.deepEqual(trashed.tree.first.tabs, []);
  assert.deepEqual(trashed.tree.second.tabs, ["Plans2/B.md"]);
  assert.equal(trashed.tree.second.active, "Plans2/B.md");
  assert.deepEqual(trashed.tree.second.back, []);
  assert.deepEqual(trashed.tree.second.forward, []);
});

test("removing the active note skips consecutive visits to the fallback tab", () => {
  const state = open(singlePane("A.md"), "B.md");
  const remaining = act(state, "remap", { from: "B.md", to: null });
  assert.equal(remaining.tree.active, "A.md");
  assert.equal(act(remaining, "back"), remaining);
  assert.equal(act(remaining, "forward"), remaining);
  const restored = readLayout({
    ...state,
    tree: { ...state.tree, back: ["A.md", "A.md", "B.md", "B.md"] },
  });
  assert.deepEqual(restored.tree.back, ["A.md"]);
});

test("nested session and named workspace round trips preserve mode, history, ratio and selected pane", () => {
  const v = vault("A.md", "B.md");
  let state = split(open(singlePane("A.md"), "B.md"));
  state = split(open(state, "@graph"), "down");
  state = act(open(state, "@tasks"), "back");
  state = act(state, "mode", { mode: "split", id: state.tree.first.id });
  state = act(state, "resize", { id: state.tree.second.id, ratio: 0.64 });
  const saved = serializeLayout(state);
  assert.deepEqual(saved.tabs, ["A.md", "B.md", "@graph", "@tasks"]);
  assert.equal(saved.active, "B.md");
  const settings = settingsFrom(
    JSON.parse(
      JSON.stringify({ ...saved, workspaces: [{ ...saved, name: "Desk" }] }),
    ),
  );
  for (const item of [settings, settings.workspaces[0]]) {
    const restored = restoreLayout(v, item, false);
    assert.deepEqual(restored, state);
    assert.deepEqual(
      changeLayout(singlePane(), { type: "restore", layout: restored }),
      state,
    );
  }
});
