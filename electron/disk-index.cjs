const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");

// Bump the schema when the meaning of the cached metadata changes.
const version = 1;
const maxPageBytes = 4 * 1024 * 1024;
const digest = (text) => createHash("sha256").update(text).digest("hex");
const isObject = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);

function validMetadata(value) {
  return (
    isObject(value) &&
    isObject(value.properties) &&
    Number.isSafeInteger(value.words) &&
    value.words >= 0 &&
    Array.isArray(value.tags) &&
    value.tags.every((tag) => typeof tag === "string") &&
    Array.isArray(value.headings) &&
    value.headings.every(
      (heading) =>
        isObject(heading) &&
        typeof heading.text === "string" &&
        Number.isSafeInteger(heading.line) &&
        heading.line >= 1 &&
        Number.isInteger(heading.level) &&
        heading.level >= 1 &&
        heading.level <= 6,
    )
  );
}

// YAML can contain cycles, aliases and non-finite numbers. Skip properties
// that cannot make a lossless, bounded round trip through JSON.
function cacheable(value, seen = new Set(), depth = 0) {
  if (typeof value === "bigint") return false;
  if (typeof value === "number") return Number.isFinite(value);
  if (!value || typeof value !== "object") return true;
  if (depth > 50 || seen.has(value)) return false;
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return false;
  seen.add(value);
  return Object.values(value).every((item) => cacheable(item, seen, depth + 1));
}

async function safeDirectory(root, directory, create = false) {
  const parent = path.join(root, ".iridium");
  if (!(await fs.lstat(parent)).isDirectory()) return false;
  if (create) {
    try {
      await fs.mkdir(directory, { mode: 0o700 });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
  return (
    (await fs.lstat(directory)).isDirectory() &&
    path.relative(directory, await fs.realpath(directory)) === ""
  );
}

async function pageStat(file) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.nlink !== 1)
      throw new Error("Unsafe index page");
    return stat;
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return null;
  }
}

async function replacePage(file, text) {
  await pageStat(file);
  const temporary = file + "." + randomUUID() + ".tmp";
  const handle = await fs.open(temporary, "wx", 0o600);
  try {
    try {
      await handle.writeFile(text);
    } finally {
      await handle.close();
    }
    await fs.rename(temporary, file);
  } catch (e) {
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw e;
  }
}

// Fixed filenames, never paths supplied by a cache record. A one-note edit
// typically changes two small pages rather than rewriting the entire index.
class DiskIndex {
  constructor(root) {
    this.root = root;
    this.directory = path.join(root, ".iridium", "index-v1");
    this.pages = new Map(
      [..."0123456789abcdef"].map((key) => [key, new Map()]),
    );
    this.dirty = new Set();
    this.loaded = new WeakSet();
    this.available = true;
  }

  resetStats() {
    this.diskHits = 0;
    this.parsed = 0;
  }

  stats() {
    return {
      diskHits: this.diskHits,
      parsed: this.parsed,
      available: this.available,
    };
  }

  async load(rebuild) {
    try {
      if (!(await safeDirectory(this.root, this.directory, true))) {
        this.available = false;
        return;
      }
      await Promise.all(
        [...this.pages].map(async ([key, page]) => {
          try {
            const file = path.join(this.directory, key + ".json");
            const stat = await pageStat(file);
            if (!stat) return;
            if (rebuild || stat.size > maxPageBytes) {
              this.dirty.add(key);
              return;
            }
            const data = JSON.parse(await fs.readFile(file, "utf8"));
            if (
              data?.version !== version ||
              !Array.isArray(data.records) ||
              data.checksum !== digest(JSON.stringify(data.records))
            ) {
              this.dirty.add(key);
              return;
            }
            for (const [hash, value] of data.records) {
              if (
                typeof hash !== "string" ||
                !/^[0-9a-f]{64}$/.test(hash) ||
                hash[0] !== key ||
                !validMetadata(value) ||
                !cacheable(value.properties)
              ) {
                this.dirty.add(key);
                continue;
              }
              page.set(hash, value);
              this.loaded.add(value);
            }
          } catch (e) {
            page.clear();
            if (
              e instanceof SyntaxError ||
              e instanceof TypeError ||
              e instanceof RangeError
            )
              this.dirty.add(key);
            else this.available = false;
          }
        }),
      );
    } catch {
      this.available = false;
    }
  }

  lookup(hash) {
    const value = this.pages.get(hash[0]).get(hash);
    if (this.loaded.has(value)) this.diskHits++;
    else if (!value) this.parsed++;
    return value;
  }

  remember({ hash, properties, words, tags, headings }) {
    if (!this.available || !cacheable(properties)) return;
    this.pages.get(hash[0]).set(hash, { properties, words, tags, headings });
    this.dirty.add(hash[0]);
  }

  async commit(notes) {
    if (!this.available) return;
    const live = new Set();
    for (const { note } of notes) live.add(note.hash);
    for (const [key, page] of this.pages) {
      for (const hash of page.keys()) {
        if (!live.has(hash)) {
          page.delete(hash);
          this.dirty.add(key);
        }
      }
    }
    if (!this.dirty.size) return;
    try {
      if (!(await safeDirectory(this.root, this.directory))) {
        this.available = false;
        return;
      }
      await Promise.all(
        [...this.dirty].map(async (key) => {
          const records = [...this.pages.get(key)];
          const checksum = digest(JSON.stringify(records));
          const text = JSON.stringify({ version, checksum, records });
          if (Buffer.byteLength(text) > maxPageBytes) {
            this.available = false;
            return;
          }
          await replacePage(path.join(this.directory, key + ".json"), text);
        }),
      );
      this.dirty.clear();
    } catch {
      // This disposable index must never turn a completed save into an error.
      this.available = false;
    }
  }
}
module.exports = { DiskIndex };
