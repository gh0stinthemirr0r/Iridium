const fs = require("node:fs/promises");
const fss = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Worker } = require("node:worker_threads");
const { EventEmitter } = require("node:events");
const chokidar = require("chokidar");
const { applyIndexUpdate } = require("./index-update.mjs");
const { settingsFrom } = require("./settings.cjs");
const { RevisionStore, revisionId } = require("./revisions.cjs");
const { readLayout } = require("./layout.mjs");
const {
  prepareResolver,
  resolveLink,
  normalized,
} = require("./index-utils.cjs");
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
const editorLimit = 10 * 1024 * 1024;

async function existingBytes(p) {
  try {
    return await fs.readFile(p);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return null;
  }
}

class FileChanged extends Error {
  constructor(rel, bytes) {
    super(rel + " changed before the write completed");
    this.current = bytes?.toString("utf8") ?? null;
  }
}

function conflict(current) {
  return {
    conflict: true,
    current: current ?? "",
    hash: current === null ? null : hash(current),
  };
}

function mapPath(p, from, to) {
  if (p !== from && !p?.startsWith(from + "/")) return p;
  return to == null ? null : to + p.slice(from.length);
}

function remapSettings(settings, from, to) {
  const remap = (p) => mapPath(p, from, to);
  const tab = (p) => {
    if (!p?.startsWith("@local/")) return remap(p);
    const target = remap(p.slice("@local/".length));
    return target && "@local/" + target;
  };
  const layout = ({ tabs, active, paneLayout }) => {
    const kept = tabs.map(tab).filter(Boolean);
    return {
      tabs: kept,
      active: active ? tab(active) || kept[0] || null : null,
      ...(paneLayout ? { paneLayout: readLayout(paneLayout, tab) } : {}),
    };
  };
  const next = {
    ...settings,
    ...layout(settings),
    bookmarks: settings.bookmarks.map(remap).filter(Boolean),
    workspaces: settings.workspaces.map((w) => ({ ...w, ...layout(w) })),
  };
  if (to)
    for (const k of ["dailyFolder", "templateFolder", "attachmentFolder"])
      next[k] = remap(settings[k]);
  return next;
}

function relativeDestination(source, target) {
  return path.posix.relative("/" + path.posix.dirname(source), "/" + target);
}

async function planLinkChanges({ entries, notes }, from, to, read) {
  const remap = (p) => mapPath(p, from, to);
  const moved = entries.map((e) => ({ ...e, path: remap(e.path) }));
  const resolver = prepareResolver(moved);
  const changes = [];
  for (const note of notes) {
    const source = remap(note.path);
    const pieces = [];
    let content;
    let cursor = 0;
    for (const link of note.links) {
      if (!link.target || !link.raw || link.raw.startsWith("#")) continue;
      const target = remap(link.target);
      const matches = (raw) =>
        resolveLink(raw, source, moved, resolver) === target;
      const relative = relativeDestination(source, target);
      const { destStart } = link;
      const original = link.raw.split("#")[0];
      const rooted = original.startsWith("/");
      // Even stationary links can be shadowed by a new same-name neighbor.
      // Markdown paths must also keep working outside Iridium's name lookup.
      const unchanged = rooted
        ? target === link.target
        : (link.kind === "wiki" && !/[\\/]/.test(original)) ||
          relative === relativeDestination(note.path, link.target);
      if (unchanged && matches(link.raw)) continue;

      let dest;
      if (link.kind === "wiki") {
        const wiki = (p) => p.replace(/[%#\[\]]/g, encodeURIComponent);
        const short = (p) =>
          /\.md$/i.test(original) ? p : p.replace(/\.md$/i, "");
        const paths = rooted
          ? ["/" + short(target), "/" + target]
          : [short(target), short(relative), relative];
        dest = paths.map(wiki).find(matches);
      } else {
        dest = (rooted ? "/" + target : relative)
          .split("/")
          .map(encodeURIComponent)
          .join("/")
          .replaceAll("(", "%28")
          .replaceAll(")", "%29");
      }
      if (!dest || !matches(dest))
        throw new Error("Cannot preserve a link in " + note.path);
      if (dest === original) continue;
      if (content === undefined) {
        const file = await read(note.path);
        if (file.hash !== note.hash)
          throw new Error(
            note.path +
              " changed before the move. Review the note and try again.",
          );
        content = file.content;
      }
      pieces.push(content.slice(cursor, destStart), dest);
      cursor = destStart + original.length;
    }
    if (pieces.length) {
      pieces.push(content.slice(cursor));
      changes.push({
        path: source,
        content: pieces.join(""),
        previous: content,
      });
    }
  }
  return changes;
}

class VaultService extends EventEmitter {
  constructor(root) {
    super();
    this.root = path.resolve(root);
    this.state = { entries: [], notes: [] };
    this.queue = Promise.resolve();
    this.counter = 0;
    this.requests = new Map();
    this.settings = settingsFrom();
    this.revisions = new RevisionStore(this);
  }
  async init() {
    this.root = await fs.realpath(this.root);
    await this.scoped(".iridium", true);
    await fs.mkdir(path.join(this.root, ".iridium"), { recursive: true });
    try {
      const file = await this.scoped(".iridium/settings.json", true);
      this.settings = settingsFrom(JSON.parse(await fs.readFile(file, "utf8")));
    } catch {}
    this.worker = new Worker(path.join(__dirname, "indexer.cjs"));
    this.worker.on("message", (m) => {
      const r = this.requests.get(m.id);
      if (r) {
        this.requests.delete(m.id);
        m.error ? r.reject(new Error(m.error)) : r.resolve(m.result);
      }
    });
    this.worker.on("error", (e) => {
      for (const r of this.requests.values()) r.reject(e);
      this.requests.clear();
      this.emit("issue", e.message);
    });
    await this.recoverTransactions();
    await this.refresh();
    this.startWatcher();
    return this.snapshot();
  }
  startWatcher() {
    const ignored = (rel) =>
      rel.split("/").some((x) => x.startsWith(".") || x === "node_modules");
    const changes = new Map();
    const queue = (event, filename) => {
      const rel = filename ? normalized(filename) : "";
      if (rel && (ignored(rel) || path.isAbsolute(rel))) return;
      changes.set(rel, { event, path: rel });
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        const batch = changes.has("") ? undefined : [...changes.values()];
        changes.clear();
        this.refresh(batch).catch((e) => this.emit("issue", e.message));
      }, 340);
    };
    // Windows delivers relative paths from a single recursive directory
    // handle. Watching each file makes atomic replacements rescan siblings.
    this.nativeWatcher = false;
    if (process.platform === "win32") {
      try {
        this.watcher = fss.watch(this.root, { recursive: true }, queue);
        this.nativeWatcher = true;
      } catch {
        // Some filesystems cannot provide recursive notifications.
      }
    }
    if (!this.nativeWatcher) {
      this.watcher = chokidar.watch(this.root, {
        ignoreInitial: true,
        followSymlinks: false,
        ignored: (p) => ignored(normalized(path.relative(this.root, p))),
        awaitWriteFinish: { stabilityThreshold: 180, pollInterval: 50 },
      });
      this.watcher.on("all", (event, full) =>
        queue(event, path.relative(this.root, full)),
      );
    }
    this.watcher.on("error", (e) => this.emit("issue", e.message));
  }
  async movePath(source, destination) {
    // Windows won't move a directory with open watcher handles below it.
    // All callers rescan the tree after moving it.
    const restart =
      process.platform === "win32" &&
      !this.nativeWatcher &&
      this.watcher &&
      (await fs.lstat(source)).isDirectory();
    if (restart) {
      clearTimeout(this.timer);
      await this.watcher.close();
    }
    try {
      await fs.lstat(destination);
      throw new Error("Destination already exists");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      await fs.rename(source, destination);
    } finally {
      if (restart) this.startWatcher();
    }
  }
  snapshot() {
    return {
      ...this.state,
      root: this.root,
      name: path.basename(this.root),
      settings: this.settings,
    };
  }
  requestIndex(message) {
    const id = ++this.counter;
    return new Promise((resolve, reject) => {
      this.requests.set(id, { resolve, reject });
      this.worker.postMessage({ id, root: this.root, ...message });
    });
  }
  async search(query) {
    if (typeof query !== "string" || query.length > 2048)
      throw new Error("Search queries must contain at most 2,048 characters.");
    if (this.refreshing) await this.refreshing;
    if (this.closing) return null;
    return this.requestIndex({ query });
  }
  rebuildIndex() {
    return this.serial(async () => {
      await this.refresh(undefined, true);
      return {
        notes: this.state.notes.length,
        available: !!this.state.indexCache?.available,
      };
    });
  }
  async refresh(changes, rebuild = false) {
    if (rebuild) this.rebuildRequested = true;
    if (!this.pendingChanges) this.pendingChanges = new Map();
    if (!changes) this.fullRefresh = true;
    else for (const c of changes) this.pendingChanges.set(c.path, c);
    if (this.refreshing) {
      this.refreshAgain = true;
      return this.refreshing;
    }
    this.refreshing = (async () => {
      do {
        this.refreshAgain = false;
        const batch = this.fullRefresh
          ? undefined
          : [...this.pendingChanges.values()];
        this.fullRefresh = false;
        this.pendingChanges.clear();
        const rebuild = !!this.rebuildRequested;
        this.rebuildRequested = false;
        const update = await this.requestIndex({ changes: batch, rebuild });
        this.state = applyIndexUpdate(this.state, update);
        this.emit("changed", this.snapshot(), update.partial ? update : null);
      } while (this.refreshAgain);
    })();
    try {
      return await this.refreshing;
    } finally {
      this.refreshing = null;
    }
  }
  async scoped(rel, allowInternal = false) {
    if (
      typeof rel !== "string" ||
      rel.includes("\0") ||
      path.isAbsolute(rel) ||
      /^[a-z]:/i.test(rel)
    )
      throw new Error("Invalid vault path");
    if (
      rel
        .split(/[\\/]/)
        .some(
          (s) =>
            /[<>:\x22|?*]/.test(s) ||
            (/[. ]$/.test(s) && s !== "." && s !== "..") ||
            /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s),
        )
    )
      throw new Error("Invalid Windows filename");
    const full = path.resolve(this.root, rel);
    if (full === this.root || !full.startsWith(this.root + path.sep))
      throw new Error("Path is outside the vault");
    if (
      !allowInternal &&
      path
        .relative(this.root, full)
        .split(path.sep)
        .some((s) => s.startsWith("."))
    )
      throw new Error("Hidden and internal paths are protected");
    let probe = full;
    while (true) {
      try {
        const real = await fs.realpath(probe);
        if (real !== this.root && !real.startsWith(this.root + path.sep))
          throw new Error("Links outside the vault are not allowed");
        break;
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
        const parent = path.dirname(probe);
        if (parent === probe) throw e;
        probe = parent;
      }
    }
    return full;
  }
  serial(fn) {
    const p = this.queue.then(fn);
    this.queue = p.catch(() => {});
    return p;
  }
  async read(rel) {
    const p = await this.scoped(rel);
    const stat = await fs.stat(p);
    if (stat.size > editorLimit)
      throw new Error("Text file exceeds the 10 MB editor limit");
    const content = await fs.readFile(p, "utf8");
    return { path: rel, content, hash: hash(content), mtime: stat.mtimeMs };
  }
  async atomic(p, text, expected) {
    await this.scoped(path.relative(this.root, p), true);
    await fs.mkdir(path.dirname(p), { recursive: true });
    const temp = path.join(
      path.dirname(p),
      ".iridium-write-" + crypto.randomUUID(),
    );
    try {
      const h = await fs.open(temp, "wx");
      try {
        await h.writeFile(text, "utf8");
        await h.sync();
      } finally {
        await h.close();
      }
      // History and staging can take time. Recheck the bytes immediately
      // before replacement, including the case of recreating a deleted file.
      if (expected !== undefined) {
        const current = await existingBytes(p);
        if (
          expected === null
            ? current !== null
            : !current?.equals(Buffer.from(expected))
        )
          throw new FileChanged(path.relative(this.root, p), current);
      }
      await fs.rename(temp, p);
    } finally {
      await fs.rm(temp, { force: true }).catch(() => {});
    }
  }
  async historyRecord(rel, text, pendingId) {
    return this.revisions.record(normalized(rel), text, pendingId);
  }
  async save({ path: rel, content, expectedHash }) {
    return this.serial(async () => {
      if (
        typeof content !== "string" ||
        Buffer.byteLength(content) > editorLimit
      )
        throw new Error("Invalid or oversized document");
      const p = await this.scoped(rel);
      rel = normalized(path.relative(this.root, p));
      const old = (await existingBytes(p))?.toString("utf8") ?? null;
      if (
        expectedHash !== undefined &&
        expectedHash !== (old === null ? null : hash(old))
      )
        return conflict(old);
      if (old !== null && old !== content) await this.historyRecord(rel, old);
      try {
        await this.atomic(p, content, old);
      } catch (e) {
        if (e instanceof FileChanged) return conflict(e.current);
        throw e;
      }
      await this.refresh([{ event: "change", path: rel }]);
      return { path: rel, hash: hash(content), mtime: Date.now() };
    });
  }
  async create(rel, content = "", folder = false) {
    return this.serial(async () => {
      const p = await this.scoped(rel);
      await fs.mkdir(path.dirname(p), { recursive: true });
      if (folder) {
        await fs.mkdir(p);
      } else {
        await fs.writeFile(p, content, { flag: "wx", encoding: "utf8" });
      }
      await this.refresh();
      return normalized(path.relative(this.root, p));
    });
  }
  async rename(from, to, updateLinks = true) {
    return this.serial(async () => {
      const a = await this.scoped(normalized(from)),
        b = await this.scoped(normalized(to));
      from = normalized(path.relative(this.root, a));
      to = normalized(path.relative(this.root, b));
      if (a === b) return { path: to, updated: 0 };
      if (to.startsWith(from + "/"))
        throw new Error("Cannot move a folder inside itself");
      await this.refresh();
      const changes = updateLinks
        ? await planLinkChanges(this.state, from, to, (rel) => this.read(rel))
        : [];
      const next = remapSettings(this.settings, from, to);
      await this.commitMove(
        { from, to, changes },
        next,
        this.fileSuffixes(from),
      );
      return { path: to, updated: changes.length };
    });
  }
  fileSuffixes(from) {
    if (!this.state.entries.some((e) => e.type === "folder" && e.path === from))
      return [""];
    return this.state.entries
      .filter((e) => e.type === "file" && e.path.startsWith(from + "/"))
      .map((e) => e.path.slice(from.length));
  }
  async moveEndpoints({ from, to, trashId }) {
    if (!trashId) return [await this.scoped(from), await this.scoped(to)];
    if (!/^\d+-[a-f0-9]+$/.test(trashId) || !!from === !!to)
      throw new Error("Invalid trash transaction");
    const stored = await this.scoped(
      ".iridium/trash/" + trashId + "/content",
      true,
    );
    return from
      ? [await this.scoped(from), stored]
      : [stored, await this.scoped(to)];
  }
  // File, folder and trash moves share the same commit point. Until the
  // journal is removed, a restart can restore both content and revisions.
  async commitMove(transaction, next, suffixes) {
    const { from, to, changes } = transaction;
    const [a, b] = await this.moveEndpoints(transaction);
    for (const c of changes) c.revisionId = revisionId();
    transaction.history = await this.revisions.plan(transaction, suffixes);
    if (JSON.stringify(this.settings) !== JSON.stringify(next)) {
      transaction.previousSettings = this.settings;
      transaction.settingsHash = hash(JSON.stringify(next));
    }
    const journal = path.join(
      this.root,
      ".iridium/transactions",
      crypto.randomUUID() + ".json",
    );
    await fs.mkdir(path.dirname(b), { recursive: true });
    await this.atomic(journal, JSON.stringify(transaction));
    let moved = false;
    const applied = [];
    try {
      await this.movePath(a, b);
      moved = true;
      for (const c of changes) {
        await this.historyRecord(
          mapPath(c.path, to, from),
          c.previous,
          c.revisionId,
        );
        await this.atomic(await this.scoped(c.path), c.content, c.previous);
        applied.push(c);
      }
      await this.revisions.transfer(transaction);
      if (transaction.previousSettings) await this.persistSettings(next);
      await fs.rm(journal, { force: true });
    } catch (error) {
      try {
        if (moved) await this.rollbackMove(transaction, applied);
        await fs.rm(journal, { force: true });
      } catch {
        throw new Error(
          error.message + ". Interrupted move retained for recovery on reopen",
        );
      }
      await this.refresh();
      throw error;
    }
    for (const c of changes)
      await this.revisions
        .trim(c.path)
        .catch((e) => this.emit("issue", e.message));
    await this.refresh();
  }
  async rollbackMove(transaction, applied = transaction.changes || []) {
    const { from, to, changes, previousSettings, settingsHash } = transaction;
    const [source, destination] = await this.moveEndpoints(transaction);
    for (const c of applied) {
      // A journal includes planned edits that may never have been applied.
      // Revert only the bytes this transaction wrote, never an external edit.
      const p = await this.scoped(c.path);
      try {
        if ((await fs.readFile(p, "utf8")) === c.content)
          await this.atomic(p, c.previous, c.content);
      } catch (e) {
        if (e.code !== "ENOENT" && !(e instanceof FileChanged)) throw e;
      }
    }
    await this.revisions.transfer(transaction, true);
    for (const c of changes || []) {
      if (c.revisionId)
        await this.revisions.undoRecord(
          mapPath(c.path, to, from),
          c.revisionId,
          c.previous,
        );
    }
    if (previousSettings) {
      // Older journals predate paneLayout. Ignore its default only when
      // checking an older hash, never a newly configured pane layout.
      const candidate = { ...this.settings };
      if (
        !Object.hasOwn(previousSettings, "paneLayout") &&
        candidate.paneLayout === null
      )
        delete candidate.paneLayout;
      if (settingsHash === hash(JSON.stringify(candidate)))
        await this.persistSettings(
          settingsFrom(previousSettings, this.settings),
        );
    }
    await fs.mkdir(path.dirname(source), { recursive: true });
    await this.movePath(destination, source);
  }
  async recoverTransactions() {
    const dir = path.join(this.root, ".iridium/transactions");
    await this.scoped(path.relative(this.root, dir), true);
    await fs.mkdir(dir, { recursive: true });
    for (const file of await fs.readdir(dir)) {
      if (!file.endsWith(".json")) continue;
      const p = await this.scoped(".iridium/transactions/" + file, true);
      const j = JSON.parse(await fs.readFile(p, "utf8"));
      const [a, b] = await this.moveEndpoints(j);
      if (!fss.existsSync(a) && fss.existsSync(b)) await this.rollbackMove(j);
      await fs.rm(p, { force: true });
      if (j.trashId && !j.to && !fss.existsSync(b))
        await this.cleanTrashMetadata(path.dirname(b));
    }
  }
  async remove(rel) {
    return this.serial(async () => {
      const p = await this.scoped(normalized(rel)),
        id = Date.now() + "-" + crypto.randomBytes(4).toString("hex");
      rel = normalized(path.relative(this.root, p));
      const next = remapSettings(this.settings, rel, null);
      const dir = await this.scoped(".iridium/trash/" + id, true);
      if ((await fs.lstat(p)).isDirectory()) await this.refresh();
      const suffixes = this.fileSuffixes(rel);
      await fs.mkdir(path.dirname(dir), { recursive: true });
      await fs.mkdir(dir);
      try {
        await this.atomic(
          path.join(dir, "metadata.json"),
          JSON.stringify({ id, path: rel, time: Date.now(), suffixes }),
        );
        await this.commitMove(
          { from: rel, to: null, trashId: id, changes: [] },
          next,
          suffixes,
        );
      } catch (e) {
        // A failed rollback may still have valuable content here.
        if (!fss.existsSync(path.join(dir, "content")))
          await this.cleanTrashMetadata(dir);
        throw e;
      }
      return id;
    });
  }
  async cleanTrashMetadata(dir) {
    await fs.rm(path.join(dir, "metadata.json"), { force: true });
    for (const p of [path.join(dir, "history"), dir]) {
      try {
        await fs.rmdir(p);
      } catch (e) {
        if (e.code !== "ENOENT" && e.code !== "ENOTEMPTY") throw e;
      }
    }
  }
  async trash() {
    const root = path.join(this.root, ".iridium/trash");
    await this.scoped(path.relative(this.root, root), true);
    await fs.mkdir(root, { recursive: true });
    const result = [];
    for (const id of await fs.readdir(root))
      try {
        await this.scoped(".iridium/trash/" + id + "/metadata.json", true);
        await fs.lstat(path.join(root, id, "content"));
        const m = JSON.parse(
          await fs.readFile(path.join(root, id, "metadata.json"), "utf8"),
        );
        result.push({ id, path: m.path, time: m.time });
      } catch {}
    return result.sort((a, b) => b.time - a.time);
  }
  async restoreTrash(id) {
    return this.serial(async () => {
      if (!/^\d+-[a-f0-9]+$/.test(id)) throw new Error("Invalid trash item");
      const dir = await this.scoped(".iridium/trash/" + id, true),
        m = JSON.parse(
          await fs.readFile(path.join(dir, "metadata.json"), "utf8"),
        ),
        p = await this.scoped(m.path);
      try {
        await fs.access(p);
        throw new Error("A file already exists at the original path");
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
      const to = normalized(path.relative(this.root, p));
      // Legacy trash items never detached the revision directories.
      await this.commitMove(
        { from: null, to, trashId: id, changes: [] },
        this.settings,
        m.suffixes ?? [],
      );
      await this.cleanTrashMetadata(dir);
      return to;
    });
  }
  async history(rel) {
    return this.serial(async () => {
      const file = await this.scoped(normalized(rel));
      return this.revisions.list(normalized(path.relative(this.root, file)));
    });
  }
  async persistSettings(settings) {
    await this.atomic(
      path.join(this.root, ".iridium/settings.json"),
      JSON.stringify(settings, null, 2),
    );
    this.settings = settings;
  }
  async setSettings(patch) {
    return this.serial(async () => {
      await this.persistSettings(settingsFrom(patch, this.settings));
      return this.settings;
    });
  }
  async saveRecording(bytes) {
    if (
      !Array.isArray(bytes) ||
      bytes.length > 30 * 1024 * 1024 ||
      bytes.some((x) => !Number.isInteger(x) || x < 0 || x > 255)
    )
      throw new Error("Invalid recording");
    const rel =
      (this.settings.attachmentFolder || "Attachments") +
      "/Recording " +
      new Date().toISOString().replace(/[:.]/g, "-") +
      ".webm";
    const p = await this.scoped(rel);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, Buffer.from(bytes), { flag: "wx" });
    await this.refresh();
    return rel;
  }
  async importFiles(files) {
    const folder = this.settings.attachmentFolder || "Attachments";
    const imported = [];
    for (const src of files) {
      let name = path.basename(src);
      let dest = folder + "/" + name;
      let n = 1;
      while (fss.existsSync(await this.scoped(dest))) {
        const ext = path.extname(name);
        dest = folder + "/" + path.basename(name, ext) + " " + n++ + ext;
      }
      const full = await this.scoped(dest);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.copyFile(src, full, fss.constants.COPYFILE_EXCL);
      imported.push(dest);
    }
    await this.refresh();
    return imported;
  }
  async close() {
    this.closing = true;
    clearTimeout(this.timer);
    await this.queue;
    if (this.watcher) await this.watcher.close();
    clearTimeout(this.timer);
    // Let any in-flight watcher refresh finish staging its cache pages.
    await this.refreshing?.catch(() => {});
    if (this.worker) await this.worker.terminate();
    for (const r of this.requests.values()) r.reject(new Error("Vault closed"));
    this.requests.clear();
  }
}
module.exports = { VaultService, hash };
