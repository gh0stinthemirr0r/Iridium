import {
  clampRatio,
  historyLimit,
  paneLimit,
  readLayout,
} from "../electron/layout.mjs";
import type {
  Branch,
  Pane,
  PaneLayout,
  PaneNode,
  SavedLayout,
  Snapshot,
  ViewMode,
} from "./types";

export const isGraphPath = (p: string) =>
  p === "@graph" || p.startsWith("@local/");
export const isView = (p: string) => p === "@tasks" || isGraphPath(p);
const sourcePath = (p: string) => (p.startsWith("@local/") ? p.slice(7) : p);
export const under = (p: string, parent: string) =>
  p === parent || p.startsWith(parent + "/");

export function listPanes(node: PaneNode): Pane[] {
  return node.kind === "pane"
    ? [node]
    : [...listPanes(node.first), ...listPanes(node.second)];
}

function pane(
  id: string,
  active: string | null,
  mode: ViewMode = "read",
): Pane {
  return {
    kind: "pane",
    id,
    tabs: active ? [active] : [],
    active,
    mode,
    back: [],
    forward: [],
  };
}

export function singlePane(active: string | null = null): PaneLayout {
  return { tree: pane("p1", active), focused: "p1" };
}

export function restoreLayout(
  vault: Snapshot,
  saved: SavedLayout,
  useDefault: boolean,
): PaneLayout {
  const files = new Set(
    vault.entries.filter((e) => e.type === "file").map((e) => e.path),
  );
  const exists = (p: string) =>
    p === "@graph" || p === "@tasks" || files.has(sourcePath(p));
  const restored = readLayout(saved.paneLayout, (p) => (exists(p) ? p : null));
  if (restored) return restored;
  // Flat tabs from releases before pane layouts were added.
  const tabs = [...new Set(saved.tabs.filter(exists))];
  if (!tabs.length && useDefault) {
    return singlePane(
      files.has("Welcome.md") ? "Welcome.md" : (vault.notes[0]?.path ?? null),
    );
  }
  const active =
    saved.active && tabs.includes(saved.active)
      ? saved.active
      : (tabs[0] ?? null);
  return { tree: { ...pane("p1", active), tabs }, focused: "p1" };
}

export function serializeLayout(layout: PaneLayout): SavedLayout {
  const panes = listPanes(layout.tree);
  return {
    tabs: [...new Set(panes.flatMap((p) => p.tabs))],
    active: panes.find((p) => p.id === layout.focused)?.active ?? null,
    paneLayout: layout,
  };
}

function replace(
  node: PaneNode,
  id: string,
  edit: (n: PaneNode) => PaneNode,
): PaneNode {
  if (node.id === id) return edit(node);
  if (node.kind === "pane") return node;
  const first = replace(node.first, id, edit),
    second = replace(node.second, id, edit);
  return node.first === first && node.second === second
    ? node
    : { ...node, first, second };
}

function updatePane(node: PaneNode, id: string, edit: (p: Pane) => Pane) {
  return replace(node, id, (n) => (n.kind === "pane" ? edit(n) : n));
}

function push(stack: string[], path: string | null) {
  if (!path || stack.at(-1) === path) return stack;
  return [...stack, path].slice(-historyLimit);
}

function visit(p: Pane, path: string, direction?: "back" | "forward"): Pane {
  const tabs = p.tabs.includes(path) ? p.tabs : [...p.tabs, path];
  if (direction) {
    const opposite = direction === "back" ? "forward" : "back";
    return {
      ...p,
      tabs,
      active: path,
      [direction]: p[direction].slice(0, -1),
      [opposite]: push(p[opposite], p.active),
    };
  }
  if (path === p.active) return p;
  return {
    ...p,
    tabs,
    active: path,
    back: push(p.back, p.active),
    forward: [],
  };
}

function withoutTab(p: Pane, path: string): Pane {
  const tabs = p.tabs.filter((t) => t !== path);
  if (p.active !== path) return { ...p, tabs };
  const active = tabs[Math.max(0, p.tabs.indexOf(path) - 1)] ?? null;
  return {
    ...p,
    tabs,
    active,
    back: p.back.at(-1) === active ? p.back.slice(0, -1) : p.back,
    forward: [],
  };
}

// Keep all tabs reachable when removing a split. The adjacent pane keeps
// its selected tab, even when a document was visible on both sides.
function mergePane(layout: PaneLayout, pane: Pane): PaneLayout {
  let focused = layout.focused;
  function merge(node: PaneNode): PaneNode {
    if (node.kind === "pane") return node;
    if (node.first.id !== pane.id && node.second.id !== pane.id) {
      return { ...node, first: merge(node.first), second: merge(node.second) };
    }
    const isFirst = node.first.id === pane.id;
    const other = isFirst ? node.second : node.first;
    const neighbor = listPanes(other).at(isFirst ? 0 : -1)!;
    focused = neighbor.id;
    return updatePane(other, neighbor.id, (p) => ({
      ...p,
      tabs: [...new Set([...p.tabs, ...pane.tabs])],
      active: p.active ?? pane.active,
    }));
  }
  const tree = merge(layout.tree);
  return { tree, focused };
}

export type PaneAction =
  | { type: "restore"; layout: PaneLayout }
  | { type: "remap"; from: string; to: string | null }
  | { type: "resize"; id: string; ratio: number }
  | { type: "focus" | "closePane"; id: string }
  | { type: "split"; id: string; direction: Branch["direction"] }
  | { type: "mode"; id: string; mode: ViewMode }
  | { type: "open" | "closeTab"; id: string; path: string }
  | { type: "moveTab"; id: string; path: string; from: string }
  | { type: "back" | "forward"; id: string };

export function changeLayout(
  state: PaneLayout,
  action: PaneAction,
): PaneLayout {
  if (action.type === "restore") return action.layout;
  if (action.type === "remap") {
    return readLayout(state, (path) => {
      const file = sourcePath(path);
      if (!under(file, action.from)) return path;
      if (action.to === null) return null;
      return (
        (path.startsWith("@local/") ? "@local/" : "") +
        action.to +
        file.slice(action.from.length)
      );
    })!;
  }
  const { id } = action;
  if (action.type === "resize") {
    if (!Number.isFinite(action.ratio)) return state;
    return {
      ...state,
      tree: replace(state.tree, id, (n) =>
        n.kind === "branch" ? { ...n, ratio: clampRatio(action.ratio) } : n,
      ),
    };
  }
  const panes = listPanes(state.tree);
  const target = panes.find((p) => p.id === id);
  if (!target) return state;
  const edit = (fn: (p: Pane) => Pane): PaneLayout => ({
    tree: updatePane(state.tree, id, fn),
    focused: id,
  });
  switch (action.type) {
    case "focus":
      return state.focused === id ? state : { ...state, focused: id };
    case "mode":
      return edit((p) => ({ ...p, mode: action.mode }));
    case "open":
      return edit((p) => visit(p, action.path));
    case "back":
    case "forward": {
      const path = target[action.type].at(-1);
      return path ? edit((p) => visit(p, path, action.type)) : state;
    }
    case "split": {
      if (panes.length >= paneLimit) return state;
      const ids = new Set<string>();
      function collect(n: PaneNode) {
        ids.add(n.id);
        if (n.kind === "branch") {
          collect(n.first);
          collect(n.second);
        }
      }
      collect(state.tree);
      let i = 1;
      while (ids.has("p" + i) || ids.has("b" + i)) i++;
      const other = pane("p" + i, target.active, target.mode);
      return {
        tree: replace(state.tree, id, (first) => ({
          kind: "branch",
          id: "b" + i,
          direction: action.direction,
          ratio: 0.5,
          first,
          second: other,
        })),
        focused: other.id,
      };
    }
    case "closePane":
      return panes.length > 1 ? mergePane(state, target) : state;
    case "closeTab": {
      const next = withoutTab(target, action.path);
      if (!next.tabs.length && panes.length > 1) return mergePane(state, next);
      return { ...state, tree: updatePane(state.tree, id, () => next) };
    }
    case "moveTab": {
      const source = panes.find((p) => p.id === action.from);
      if (!source?.tabs.includes(action.path) || source.id === id) return state;
      const moved = edit((p) => visit(p, action.path));
      return {
        ...moved,
        tree: updatePane(moved.tree, source.id, (p) =>
          withoutTab(p, action.path),
        ),
      };
    }
  }
}
