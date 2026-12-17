const { readLayout } = require("./layout.mjs");

function defaults() {
  return {
    theme: "dark",
    fontSize: 16,
    lineNumbers: false,
    spellcheck: true,
    autoUpdateLinks: true,
    dailyFolder: "Daily",
    templateFolder: "Templates",
    attachmentFolder: "Attachments",
    bookmarks: [],
    tabs: [],
    active: null,
    paneLayout: null,
    plugins: [],
    accent: "#aa9cff",
    sidebarWidth: 250,
    workspaces: [],
  };
}

const record = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const label = (v) => typeof v === "string" && v.trim().length > 0;
const validPath = (p) =>
  label(p) && !/^[\\/]|[<>:"|?*\x00-\x1f]|(?:^|[\\/])\./.test(p);
const paths = (list) => [...new Set(list.filter(validPath))];
const cleanLayout = (value) =>
  readLayout(value, (p) => (validPath(p) ? p : null));

function workspace(w) {
  if (!record(w) || !label(w.name) || !Array.isArray(w.tabs)) return null;
  return {
    ...w,
    ...(w.paneLayout !== undefined
      ? { paneLayout: cleanLayout(w.paneLayout) }
      : {}),
    tabs: paths(w.tabs),
    active: validPath(w.active) ? w.active : null,
  };
}

function plugin(p) {
  if (
    !record(p) ||
    !label(p.id) ||
    !label(p.name) ||
    typeof p.enabled !== "boolean" ||
    !Array.isArray(p.commands)
  )
    return null;
  const commands = p.commands.filter(
    (c) => record(c) && label(c.name) && typeof c.insert === "string",
  );
  return { ...p, commands };
}

// Salvage usable entries from older or hand-edited files. A malformed patch
// must not reset a user's existing preferences or replace future settings.
function settingsFrom(input, current) {
  const known = defaults();
  const next = { ...(current ?? known) };
  if (!record(input)) return next;
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(known, key)) {
      if (!current && !["__proto__", "prototype", "constructor"].includes(key))
        next[key] = value;
      continue;
    }
    if (key === "paneLayout") {
      next.paneLayout =
        value === null ? null : (cleanLayout(value) ?? next.paneLayout);
      continue;
    }
    if (Array.isArray(known[key])) {
      if (!Array.isArray(value)) continue;
      const cleaned =
        key === "plugins"
          ? value.map(plugin).filter(Boolean)
          : key === "workspaces"
            ? value.map(workspace).filter(Boolean)
            : paths(value);
      if (!value.length || cleaned.length) next[key] = cleaned;
      continue;
    }
    if (typeof known[key] === "boolean" && typeof value === "boolean")
      next[key] = value;
    else if (key === "theme" && (value === "light" || value === "dark"))
      next.theme = value;
    else if (
      key === "fontSize" &&
      Number.isFinite(value) &&
      value >= 12 &&
      value <= 24
    )
      next.fontSize = value;
    else if (key === "sidebarWidth" && Number.isFinite(value) && value > 0)
      next.sidebarWidth = value;
    else if (key === "active" && (value === null || validPath(value)))
      next.active = value;
    else if (key.endsWith("Folder") && (value === "" || validPath(value)))
      next[key] = value;
    else if (
      key === "accent" &&
      typeof value === "string" &&
      /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)
    )
      next.accent = value;
  }
  return next;
}

module.exports = { settingsFrom };
