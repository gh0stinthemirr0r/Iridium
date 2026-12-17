const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { VaultService, hash } = require("../electron/vault.cjs");

async function fixture(t, files = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "iridium-index-"));
  const cache = path.join(root, ".iridium", "index-v1");
  const services = [];
  t.after(async () => {
    for (const v of services) await v.close();
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
  });
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), text);
  }
  return {
    root,
    cache,
    page: (text) => path.join(cache, hash(text)[0] + ".json"),
    async open() {
      const v = new VaultService(root);
      services.push(v);
      await v.init();
      return v;
    },
  };
}

test("a reopened vault can reuse read-only metadata without caching source or edit offsets", async (t) => {
  const content =
    "---\r\ntags: [project]\r\ntitle: Project A\r\n---\r\n# Heading\r\nPrivate prose. [[Another]] #tag\r\n- [x] Private task";
  const { open, page } = await fixture(t, { "A.md": content });
  const first = await open();
  assert.deepEqual(first.state.indexCache, {
    diskHits: 0,
    parsed: 1,
    available: true,
  });
  await first.close();
  const raw = await fs.readFile(page(content), "utf8");
  assert.doesNotMatch(
    raw,
    /Private prose|Private task|Another|destStart|destEnd/,
  );
  const second = await open();
  assert.deepEqual(second.state.indexCache, {
    diskHits: 1,
    parsed: 0,
    available: true,
  });
  assert.deepEqual(second.state.notes, first.state.notes);

  const changed = content.replace("Project A", "Project B");
  await second.save({
    path: "A.md",
    content: changed,
    expectedHash: hash(content),
  });
  await second.close();
  const third = await open();
  assert.equal(third.state.indexCache.diskHits, 1);
  assert.equal(third.state.notes[0].title, "Project B");
  assert.doesNotMatch(await fs.readFile(page(content), "utf8"), /Project A/);
});

test("edits with matching size and mtime, moves, additions and deletions while closed are reflected on reopen", async (t) => {
  const files = {
    "A.md": "# Old\n[[B]]",
    "Old/B.md": "# B",
    "Gone.md": "# Gone",
  };
  const { root, open, page } = await fixture(t, files);
  const file = path.join(root, "A.md");
  const fixed = new Date("2024-01-01T00:00:00Z");
  await fs.utimes(file, fixed, fixed);
  const v = await open();
  await v.close();
  await fs.writeFile(file, "# New\n[[B]]");
  await fs.utimes(file, fixed, fixed);
  await fs.rename(path.join(root, "Old"), path.join(root, "Moved"));
  await fs.unlink(path.join(root, "Gone.md"));
  await fs.writeFile(path.join(root, "Added.md"), "[[A]]");
  const reopened = await open();
  const notes = new Map(reopened.state.notes.map((n) => [n.path, n]));
  assert.equal(notes.size, 3);
  assert.equal(notes.get("A.md").headings[0].text, "New");
  assert.equal(notes.get("A.md").links[0].target, "Moved/B.md");
  assert.equal(notes.get("Moved/B.md").name, "B");
  assert.equal(notes.get("Added.md").links[0].target, "A.md");
  assert.equal(reopened.state.indexCache.diskHits, 1);
  assert.equal(reopened.state.indexCache.parsed, 2);
  assert.doesNotMatch(
    await fs.readFile(page(files["Gone.md"]), "utf8"),
    /Gone/,
  );
});

test("damaged, obsolete and malformed pages are disposable", async (t) => {
  const text = "# Example";
  const { open, page } = await fixture(t, { "A.md": text });
  await (await open()).close();
  const file = page(text);
  const original = JSON.parse(await fs.readFile(file, "utf8"));
  const records = [
    [hash(text), { ...original.records[0][1], headings: [null] }],
  ];
  for (const invalid of [
    "truncated {",
    JSON.stringify({ ...original, version: 999 }),
    JSON.stringify({ ...original, checksum: "wrong" }),
    JSON.stringify({
      ...original,
      records,
      checksum: hash(JSON.stringify(records)),
    }),
  ]) {
    await fs.writeFile(file, invalid);
    const v = await open();
    assert.equal(v.state.indexCache.parsed, 1);
    assert.equal(v.state.notes[0].headings[0].text, "Example");
    await v.close();
    assert.deepEqual(JSON.parse(await fs.readFile(file, "utf8")), original);
  }
});

test("a manipulated page cannot forge source text, save hashes, task lines or rename offsets", async (t) => {
  const source = "# Title\n- [ ] Real\n~~~\n- [ ] Example\n~~~\n[[B]]";
  const { open, page } = await fixture(t, { "A.md": source, "B.md": "B" });
  await (await open()).close();
  const file = page(source);
  const data = JSON.parse(await fs.readFile(file, "utf8"));
  const entry = data.records.find(([key]) => key === hash(source))[1];
  Object.assign(entry, {
    content: "Not the note",
    hash: hash("Not the note"),
    tasks: [{ line: 4, text: "Real", done: false }],
    links: [{ kind: "wiki", raw: "B", destStart: 2, destEnd: 7 }],
  });
  data.checksum = hash(JSON.stringify(data.records));
  await fs.writeFile(file, JSON.stringify(data));
  const v = await open();
  const note = v.state.notes.find((n) => n.path === "A.md");
  assert.equal(Object.hasOwn(note, "content"), false);
  assert.equal((await v.read(note.path)).content, source);
  assert.equal(note.hash, hash(source));
  assert.deepEqual(note.tasks, [{ line: 2, done: false, text: "Real" }]);
  await v.rename("B.md", "C.md");
  assert.equal(
    (await v.read("A.md")).content,
    source.replace("[[B]]", "[[C]]"),
  );
});

test("a cache directory junction cannot cause reads or writes outside the vault", async (t) => {
  const { root, cache, open } = await fixture(t, { "A.md": "# A" });
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "iridium-cache-"));
  t.after(() => fs.rm(outside, { recursive: true, force: true }));
  await fs.mkdir(path.dirname(cache));
  try {
    await fs.symlink(
      outside,
      cache,
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch (e) {
    if (e.code !== "EPERM") throw e;
    return t.skip("Directory link creation unavailable");
  }
  const v = await open();
  assert.equal(v.state.indexCache.available, false);
  assert.equal(v.state.notes[0].title, "A");
  const result = await v.save({
    path: "A.md",
    content: "# Changed",
    expectedHash: hash("# A"),
  });
  assert.equal(result.hash, hash("# Changed"));
  assert.equal(await fs.readFile(path.join(root, "A.md"), "utf8"), "# Changed");
  assert.deepEqual(await fs.readdir(outside), []);
});

test("a page replaced by a hard link or directory is never overwritten", async (t) => {
  const text = "# A";
  const { root, page, open } = await fixture(t, { "A.md": text });
  await (await open()).close();
  const file = page(text);
  await fs.unlink(file);
  await fs.link(path.join(root, "A.md"), file);
  const unavailable = await open();
  assert.equal(unavailable.state.indexCache.available, false);
  await unavailable.close();
  assert.equal(await fs.readFile(file, "utf8"), text);
  await fs.unlink(file);
  await fs.mkdir(file);
  const blocked = await open();
  assert.equal(blocked.state.notes[0].hash, hash(text));
  assert.equal((await blocked.read("A.md")).content, text);
  assert.equal(blocked.state.indexCache.available, false);
  assert.ok((await fs.stat(file)).isDirectory());
});

test("concurrent instances leave a readable cache with no staging files", async (t) => {
  const { open, cache } = await fixture(t, {
    "A.md": "# Same",
    "B.md": "Other",
  });
  const [a, b] = await Promise.all([open(), open()]);
  await Promise.all([a.close(), b.close()]);
  const final = await open();
  assert.equal(final.state.indexCache.diskHits, 2);
  assert.ok(
    (await fs.readdir(cache)).every((name) => /^[0-9a-f]\.json$/.test(name)),
  );
});

test("explicit rebuild disregards in-memory and persistent metadata and leaves Markdown unchanged", async (t) => {
  const content = "---\ntitle: Original\n---\n# Original\n";
  const { root, open, page } = await fixture(t, { "A.md": content });
  await (await open()).close();
  const file = page(content);
  const data = JSON.parse(await fs.readFile(file, "utf8"));
  data.records[0][1].properties.title = "Outdated";
  data.checksum = hash(JSON.stringify(data.records));
  await fs.writeFile(file, JSON.stringify(data));
  const v = await open();
  assert.equal(v.state.notes[0].title, "Outdated");
  assert.deepEqual(await v.rebuildIndex(), { notes: 1, available: true });
  assert.equal(v.state.notes[0].title, "Original");
  assert.equal(v.state.indexCache.diskHits, 0);
  assert.equal(v.state.indexCache.parsed, 1);
  assert.equal(await fs.readFile(path.join(root, "A.md"), "utf8"), content);
  await v.close();
  const reopened = await open();
  assert.equal(reopened.state.indexCache.diskHits, 1);
  assert.equal(reopened.state.notes[0].title, "Original");
});

test("identical Markdown shares metadata but retains per-file titles and relative links", async (t) => {
  const content = "[[Neighbor]]";
  const { open } = await fixture(t, {
    "First/A.md": content,
    "Second/B.md": content,
    "First/Neighbor.md": "# Here",
    "Second/Neighbor.md": "# There",
  });
  await (await open()).close();
  const reopened = await open();
  assert.equal(reopened.state.indexCache.diskHits, 4);
  for (const [folder, title] of [
    ["First", "A"],
    ["Second", "B"],
  ]) {
    const note = reopened.state.notes.find(
      (n) => n.path === folder + "/" + title + ".md",
    );
    assert.equal(note.title, title);
    assert.equal(note.links[0].target, folder + "/Neighbor.md");
  }
});
