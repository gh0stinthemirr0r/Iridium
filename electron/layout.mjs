// Shared by the settings reader, rename journal and renderer. Never trust a
// persisted tree to be acyclic, bounded, or to contain valid pane IDs.
export const paneLimit = 8;
export const historyLimit = 100;
export const clampRatio = (ratio) => Math.max(0.1, Math.min(0.9, ratio));

export function readLayout(value, mapPath = (path) => path) {
  const ids = new Set();
  const panes = [];
  const paths = (items) =>
    Array.isArray(items)
      ? items
          .filter((p) => typeof p === "string" && p)
          .map(mapPath)
          .filter(Boolean)
      : [];
  function visit(node) {
    if (
      !node ||
      typeof node.id !== "string" ||
      !/^[\w-]{1,80}$/.test(node.id) ||
      ids.has(node.id) ||
      ids.size >= paneLimit * 2 - 1
    )
      return null;
    ids.add(node.id);
    const id = node.id;
    if (node.kind === "branch") {
      if (node.direction !== "right" && node.direction !== "down") return null;
      const first = visit(node.first),
        second = visit(node.second);
      if (!first || !second) return null;
      return {
        kind: "branch",
        id,
        direction: node.direction,
        ratio: Number.isFinite(node.ratio) ? clampRatio(node.ratio) : 0.5,
        first,
        second,
      };
    }
    if (node.kind !== "pane" || !Array.isArray(node.tabs)) return null;
    panes.push(id);
    const tabs = [...new Set(paths(node.tabs))];
    const selected = paths([node.active])[0];
    const active = tabs.includes(selected) ? selected : (tabs[0] ?? null);
    // A missing or trashed note can leave two consecutive visits to the
    // same path, including the tab that became active as a fallback.
    const stack = (items) => {
      const visits = paths(items).filter((p, i, all) => p !== all[i - 1]);
      if (visits.at(-1) === active) visits.pop();
      return visits.slice(-historyLimit);
    };
    return {
      kind: "pane",
      id,
      tabs,
      active,
      mode: ["read", "source", "split", "live"].includes(node.mode)
        ? node.mode
        : "read",
      back: stack(node.back),
      forward: stack(node.forward),
    };
  }
  const tree = visit(value?.tree);
  return tree
    ? {
        tree,
        focused: panes.includes(value.focused) ? value.focused : panes[0],
      }
    : null;
}
