const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

// Preserve the pre-0.3 storage format. A move renames the bucket as a whole,
// leaving every snapshot (including its original path) byte-for-byte intact.
const key = (rel) =>
  crypto.createHash("sha256").update(rel).digest("hex").slice(0, 24);
const isKey = (s) => typeof s === "string" && /^[0-9a-f]{24}$/.test(s);
const isRevision = (s) => /^\d+-[0-9a-f]+\.json$/.test(s);
const retention = 60;

function revisionId() {
  return Date.now() + "-" + crypto.randomBytes(8).toString("hex");
}

async function present(file) {
  try {
    const stat = await fs.lstat(file);
    if (stat.isSymbolicLink())
      throw new Error("Unexpected link in revision storage");
    return true;
  } catch (e) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
}

class RevisionStore {
  constructor(vault) {
    this.vault = vault;
  }

  async root(trashId) {
    if (trashId != null && !/^\d+-[a-f0-9]+$/.test(trashId))
      throw new Error("Invalid trash item");
    const rel = trashId
      ? ".iridium/trash/" + trashId + "/history"
      : ".iridium/history";
    const root = await this.vault.scoped(rel, true);
    await present(root);
    return root;
  }

  async bucket(rel) {
    const dir = path.join(await this.root(), key(rel));
    await present(dir);
    return dir;
  }

  async record(rel, content, pendingId) {
    const dir = await this.bucket(rel);
    const id = pendingId || revisionId();
    const snapshot = { id, path: rel, time: Date.now(), content };
    await this.vault.atomic(
      path.join(dir, id + ".json"),
      JSON.stringify(snapshot),
      null,
    );
    // A failed multi-file rename must not evict an older revision.
    if (!pendingId) await this.trim(rel, dir);
  }

  async trim(rel, dir) {
    dir ??= await this.bucket(rel);
    const files = (await fs.readdir(dir)).filter(isRevision).sort();
    for (const old of files.slice(0, -retention))
      await fs.rm(path.join(dir, old));
  }

  async undoRecord(rel, id, previous) {
    if (!isRevision(id + ".json")) throw new Error("Invalid pending revision");
    const file = path.join(await this.bucket(rel), id + ".json");
    if (!(await present(file))) return;
    const saved = JSON.parse(await fs.readFile(file, "utf8"));
    if (saved.id === id && saved.path === rel && saved.content === previous)
      await fs.rm(file);
  }

  async list(rel) {
    const dir = await this.bucket(rel);
    if (!(await present(dir))) return [];
    const files = (await fs.readdir(dir)).filter(isRevision).sort().reverse();
    const items = [];
    for (const name of files) {
      const file = path.join(dir, name);
      if (!(await present(file))) continue;
      const data = await fs.readFile(file, "utf8");
      try {
        const snapshot = JSON.parse(data);
        if (
          typeof snapshot?.content !== "string" ||
          !Number.isFinite(snapshot.time) ||
          name !== snapshot.id + ".json"
        )
          throw new Error("Invalid snapshot");
        // Consumers restore to the current file, even for a legacy record.
        items.push({ ...snapshot, path: rel });
      } catch {
        this.vault.emit("issue", "Skipped a damaged revision for " + rel);
      }
      if (items.length === retention) break;
    }
    return items.sort((a, b) => b.time - a.time);
  }

  async roots({ from, to, trashId }) {
    const live = await this.root();
    if (!trashId) return { source: live, destination: live };
    const trash = await this.root(trashId);
    return { source: from ? live : trash, destination: to ? live : trash };
  }

  // Persist the plan before touching any files. A single readdir avoids a
  // filesystem probe per note when moving a large directory.
  async plan(move, suffixes) {
    const { source, destination } = await this.roots(move);
    const keys = async (dir) => {
      const entries = (await present(dir))
        ? await fs.readdir(dir, { withFileTypes: true })
        : [];
      const buckets = new Map(entries.map((e) => [e.name, e]));
      return (id) => {
        const entry = buckets.get(id);
        if (entry && !entry.isDirectory())
          throw new Error("Invalid revision directory");
        return !!entry;
      };
    };
    const sources = await keys(source);
    const destinations =
      source === destination ? sources : await keys(destination);
    const from = move.from || move.to;
    const to = move.to || move.from;
    const created = new Set(move.changes.map((c) => c.path));
    for (const rel of created) {
      if (rel !== to && !rel.startsWith(to + "/")) sources(key(rel));
    }
    const plan = [];
    for (const suffix of suffixes) {
      const a = key(from + suffix),
        b = key(to + suffix);
      // Link rewrites record their pre-edit content at the source path.
      const transfer = sources(a) || created.has(to + suffix);
      const occupied = destinations(b);
      if (transfer || occupied)
        plan.push({
          from: transfer ? a : null,
          to: b,
          // An externally deleted file may still have history here. Keep
          // that history separate so it cannot be restored into a new note.
          archive: occupied ? crypto.randomBytes(12).toString("hex") : null,
        });
    }
    return plan;
  }

  // In reverse order these steps are repeatable after interruption, even
  // between retiring an old destination and moving in the new history.
  async transfer(move, reverse = false) {
    if (!move.history?.length) return;
    const { source, destination } = await this.roots(move);
    await fs.mkdir(reverse ? source : destination, { recursive: true });
    for (const { from, to, archive } of move.history) {
      if (
        !isKey(to) ||
        (from !== null && !isKey(from)) ||
        (archive !== null && !isKey(archive))
      )
        throw new Error("Invalid revision move");
      const a = from && path.join(source, from);
      const b = path.join(destination, to);
      const displaced =
        archive && path.join(destination, "retired-" + to + "-" + archive);
      const hasSource = a && (await present(a));
      const hasTarget = await present(b);
      if (reverse) {
        if (displaced && !(await present(displaced))) continue;
        if (a && !hasSource && hasTarget) await this.vault.movePath(b, a);
        if (displaced) await this.vault.movePath(displaced, b);
      } else {
        if (displaced) await this.vault.movePath(b, displaced);
        if (a) await this.vault.movePath(a, b);
      }
    }
  }
}

module.exports = { RevisionStore, revisionId };
