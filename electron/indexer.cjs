const { parentPort } = require("node:worker_threads");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { DiskIndex } = require("./disk-index.cjs");
const { makeFilter, searchNotes } = require("./search.cjs");
const {
  parseNote,
  resolveLink,
  prepareResolver,
} = require("./index-utils.cjs");
const cache = new Map();
let inventory = new Map();
let resolver;
let disk;
async function readEntry(root, p, changed = false) {
  const full = path.join(root, p);
  try {
    const stat = await fs.lstat(full);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      inventory.delete(p);
      cache.delete(p);
      return;
    }
    inventory.set(p, {
      path: p,
      name: path.basename(p),
      type: "file",
      size: stat.size,
      mtime: stat.mtimeMs,
    });
    if (/\.md$/i.test(p) && stat.size < 5 * 1024 * 1024) {
      const old = cache.get(p);
      if (
        changed ||
        !old ||
        old.mtime !== stat.mtimeMs ||
        old.size !== stat.size
      ) {
        const content = await fs.readFile(full, "utf8");
        // Re-read Markdown even when timestamps match on a subsequent open.
        // The cache cannot supply source text, save hashes or edit locations.
        const hash = createHash("sha256").update(content).digest("hex");
        const metadata = disk.lookup(hash);
        // Detach regex captures and slices from the original backing string.
        const note = structuredClone(parseNote(p, content, stat, metadata));
        note.hash = hash;
        if (!metadata) disk.remember(note);
        cache.set(p, {
          mtime: stat.mtimeMs,
          size: stat.size,
          note,
          filter: makeFilter(content),
        });
      }
    } else cache.delete(p);
  } catch (e) {
    if (e.code === "ENOENT") {
      inventory.delete(p);
      cache.delete(p);
    } else throw e;
  }
}
async function fullIndex(root) {
  inventory = new Map();
  const files = [];
  async function walk(dir, rel = "") {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      if (
        e.name.startsWith(".") ||
        e.name === "node_modules" ||
        e.isSymbolicLink()
      )
        continue;
      const p = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) {
        inventory.set(p, { path: p, name: e.name, type: "folder" });
        await walk(path.join(dir, e.name), p);
      } else if (e.isFile()) files.push(p);
    }
  }
  await walk(root);
  // Bound concurrent reads without waiting for the slowest file in a batch.
  const paths = files.values();
  // Drain every reader before a failed scan can yield to a new request.
  // Otherwise a slow reader may write stale data into a freshly reset cache.
  const readers = await Promise.allSettled(
    Array.from({ length: Math.min(32, files.length) }, async () => {
      for (const file of paths) await readEntry(root, file);
    }),
  );
  const error = readers.find((result) => result.status === "rejected");
  if (error) throw error.reason;
}
async function index(root, changes) {
  if (
    !resolver ||
    !changes ||
    changes.some(
      (c) =>
        c.event === "addDir" ||
        c.event === "unlinkDir" ||
        // Native recursive notifications don't distinguish folders from files.
        // A path outside the known file set can be a whole new directory.
        !resolver.files.has(c.path),
    )
  )
    await fullIndex(root);
  else {
    let partial = true;
    for (const c of changes) {
      const p = c.path;
      const wasNote = cache.has(p);
      // Check the actual file even for unlink events. An external editor
      // might have already replaced it during the watcher debounce.
      await readEntry(root, p, true);
      if (!inventory.has(p) || wasNote !== cache.has(p)) partial = false;
    }
    if (partial) {
      const entries = changes.map(({ path }) => inventory.get(path));
      const notes = changes
        .map(({ path }) => cache.get(path)?.note)
        .filter(Boolean);
      for (const note of notes)
        for (const link of note.links)
          link.target = resolveLink(link.raw, note.path, entries, resolver);
      return { partial: true, entries, notes, indexedAt: Date.now() };
    }
  }
  const entries = [...inventory.values()].sort((a, b) => {
    const ap = a.path.split("/"),
      bp = b.path.split("/");
    for (let i = 0; i < Math.min(ap.length, bp.length); i++) {
      if (ap[i] === bp[i]) continue;
      const ad = i < ap.length - 1 || a.type === "folder",
        bd = i < bp.length - 1 || b.type === "folder";
      if (ad !== bd) return ad ? -1 : 1;
      return ap[i].localeCompare(bp[i]);
    }
    return ap.length - bp.length;
  });
  resolver = prepareResolver(entries);
  for (const key of cache.keys())
    if (!resolver.files.has(key)) cache.delete(key);
  const notes = [...cache.values()].map((v) => v.note);
  for (const n of notes)
    for (const l of n.links)
      l.target = resolveLink(l.raw, n.path, entries, resolver);
  return { entries, notes, indexedAt: Date.now() };
}
async function readSearchFile(root, note) {
  const file = path.join(root, note.path);
  try {
    const stat = await fs.lstat(file);
    if (
      !stat.isFile() ||
      stat.size !== note.size ||
      path.relative(file, await fs.realpath(file))
    )
      return null;
    const text = await fs.readFile(file, "utf8");
    return createHash("sha256").update(text).digest("hex") === note.hash
      ? text
      : null;
  } catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return null;
    throw e;
  }
}
let latestSearch;
parentPort.on(
  "message",
  async ({ id, root, changes, rebuild = false, query }) => {
    if (typeof query === "string") {
      latestSearch = id;
      try {
        const result = await searchNotes(
          cache.values(),
          query,
          (note) => readSearchFile(root, note),
          () => latestSearch !== id,
        );
        parentPort.postMessage({ id, result });
      } catch (e) {
        parentPort.postMessage({ id, error: e.message });
      }
      return;
    }
    try {
      if (!disk || rebuild || disk.root !== root) {
        resolver = undefined;
        cache.clear();
        disk = new DiskIndex(root);
        await disk.load(rebuild);
      }
      disk.resetStats();
      const result = await index(root, changes);
      await disk.commit(cache.values());
      if (!result.partial) {
        result.indexCache = disk.stats();
      }
      parentPort.postMessage({ id, result });
    } catch (e) {
      // A failed batch may have left the worker ahead of the main process.
      resolver = undefined;
      parentPort.postMessage({ id, error: e.message });
    }
  },
);
