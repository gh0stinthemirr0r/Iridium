// Partial updates only replace existing paths. A change to the file set or
// membership of the Markdown index always produces a full snapshot.
function replaceByPath(items, replacements) {
  if (!replacements.length) return items;
  const byPath = new Map(replacements.map((item) => [item.path, item]));
  return items.map((item) => byPath.get(item.path) ?? item);
}

export function applyIndexUpdate(state, update) {
  if (!update.partial) return update;
  return {
    ...state,
    entries: replaceByPath(state.entries, update.entries),
    notes: replaceByPath(state.notes, update.notes),
    indexedAt: update.indexedAt,
  };
}
