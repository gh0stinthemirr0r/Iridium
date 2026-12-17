// Shared by the index worker, rename planner and browser renderer. Paths in
// snapshots always use "/" regardless of the host operating system.
export function normalized(p) {
  return p.replaceAll("\\", "/").replace(/^\.\//, "");
}

const stem = (p) => p.replace(/\.md$/i, "");
const basename = (p) => p.slice(p.lastIndexOf("/") + 1);

export function prepareResolver(entries) {
  const files = new Set();
  const names = new Map();
  for (const entry of entries) {
    if (entry.type !== "file" || files.has(entry.path)) continue;
    files.add(entry.path);
    const name = stem(basename(entry.path));
    if (!names.has(name)) names.set(name, []);
    names.get(name).push(entry.path);
  }
  return { files, names };
}

function joinPath(dir, target) {
  const parts = dir ? dir.split("/") : [];
  for (const part of target.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

export function resolveLink(raw, from, entries, prepared) {
  let target = raw.split("#")[0];
  try {
    target = decodeURIComponent(target);
  } catch {
    // A literal percent sign is legal in a filename.
  }
  if (!target) return from;
  target = normalized(target);
  const { files, names } = prepared || prepareResolver(entries);
  const dir = from.slice(0, from.lastIndexOf("/") + 1).slice(0, -1);
  const rooted = target.startsWith("/");
  const candidates = rooted
    ? [joinPath("", target)]
    : [joinPath(dir, target), joinPath("", target)];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (files.has(candidate)) return candidate;
    if (files.has(candidate + ".md")) return candidate + ".md";
  }
  if (rooted || target.split("/").includes("..")) return null;
  const suffix = stem(target);
  const matches = (names.get(basename(suffix)) || []).filter(
    (p) => stem(p) === suffix || stem(p).endsWith("/" + suffix),
  );
  return matches.length === 1 ? matches[0] : null;
}
