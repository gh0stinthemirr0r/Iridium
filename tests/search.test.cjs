const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { parseNote } = require("../electron/index-utils.cjs");
const { makeFilter, searchNotes } = require("../electron/search.cjs");
const { VaultService, hash } = require("../electron/vault.cjs");

function index(files) {
  const records = Object.entries(files).map(([name, text]) => ({
    note: parseNote(name, text, { mtimeMs: 1, size: Buffer.byteLength(text) }),
    filter: makeFilter(text),
  }));
  const reads = [];
  const search = (query) =>
    searchNotes(records, query, async (note) => {
      reads.push(note.path);
      return files[note.path];
    });
  return { records, reads, search };
}

const paths = (result) => result.items.map((item) => item.path);

test("snippets follow the original line when lowercasing expands a character", async () => {
  const { search } = index({
    "İ.md": "İ".repeat(80) + "\nexact needle\n" + "x".repeat(100),
  });
  assert.equal((await search("needle")).items[0].snippet, "exact needle");
});

test("metadata, task states and title matches can be resolved without reading a file", async () => {
  const { search, reads } = index({
    "Field notes/May.md":
      "---\ntitle: Spring routes\ntags: [Travel]\n---\n- [ ] Check train\n- [x] Reserve seats",
    "Archive/May.md": "#travel\n- [x] Check train",
    "Field notes/June.md": "#travel\n- [ ] Rent car",
  });
  const may = ["Field notes/May.md"];
  assert.deepEqual(
    paths(await search('path:"Field notes" file:May tag:#TRAVEL')),
    may,
  );
  assert.deepEqual(
    paths(await search('task-todo:"check train" task-done:seats')),
    may,
  );
  assert.deepEqual(paths(await search("task:train -path:archive")), may);
  assert.deepEqual(paths(await search("task-done:check -task-todo:train")), [
    "Archive/May.md",
  ]);
  assert.deepEqual(paths(await search('file:May -"spring routes"')), [
    "Archive/May.md",
  ]);
  assert.deepEqual(paths(await search('"SPRING ROUTES"')), may);
  assert.deepEqual(reads, []);
});

test("quoted phrases, negation and content-only terms distinguish titles from source", async () => {
  const { search } = index({
    "River bank.md": "Blue marsh",
    "Trail.md": "A quiet RIVER BANK\n#travel",
    "City.md": "River bank beside the bridge",
    "Partial.md": "River on the far bank",
  });
  assert.deepEqual(paths(await search('"river bank" -bridge')), [
    "River bank.md",
    "Trail.md",
  ]);
  assert.deepEqual(
    paths(await search('content:"river bank" -content:bridge')),
    ["Trail.md"],
  );
  assert.deepEqual(paths(await search('river bank -content:"river bank"')), [
    "Partial.md",
    "River bank.md",
  ]);
  assert.deepEqual(paths(await search('"river bank" -tag:travel -file:city')), [
    "River bank.md",
  ]);
});

test("metadata and missing trigrams rule out reads, and multiple terms share one candidate read", async () => {
  const { search, reads } = index({
    "A.md": "#project\nHidden Dandelion among the poppies",
    "B.md": "#project\nother text",
    "C.md": "Hidden dandelion among the poppies",
  });
  const result = await search("tag:project content:dandelion poppies");
  assert.deepEqual(reads, ["A.md"]);
  assert.deepEqual(result, {
    items: [
      {
        path: "A.md",
        title: "A",
        snippet: "Hidden Dandelion among the poppies",
      },
    ],
    more: false,
  });
});

test("Bloom false positives are verified for positive and negative queries", async () => {
  const { search, records } = index({ "A.md": "Just a normal sentence." });
  records[0].filter.fill(255);
  assert.deepEqual(paths(await search("content:ghost")), []);
  assert.deepEqual(paths(await search("-content:ghost")), ["A.md"]);
  assert.deepEqual(paths(await search("-content:normal")), []);
});

test("short, Unicode and quoted searches return bounded excerpts around a match", async () => {
  const { search } = index({
    "Hike.md":
      "prefix\r\n" +
      "x".repeat(500) +
      " Café 猫 🥾" +
      "y".repeat(300) +
      "\r\nlast",
    "Other.md": "unrelated",
  });
  for (const query of ['"CAFÉ 猫"', "content:猫", "🥾"]) {
    const result = await search(query);
    assert.deepEqual(paths(result), ["Hike.md"]);
    const snippet = result.items[0].snippet;
    assert.ok(snippet.length <= 160);
    assert.match(snippet, /Café 猫 🥾/);
    assert.doesNotMatch(snippet, /[\r\n]/);
  }
});

test("incomplete quotes and unknown operators are safe to type and punctuation stays literal", async () => {
  const { search } = index({
    "A.md": "alpha protocol:green [unfinished",
    "B.md": "beta protocol:blue",
  });
  for (const query of ['"alpha', "protocol:green", "[unfinished"]) {
    assert.deepEqual(paths(await search(query)), ["A.md"]);
  }
  assert.deepEqual(paths(await search("   ")), ["A.md", "B.md"]);
});

test("results are newest first and explicitly distinguish 200 matches from an overflow", async () => {
  const files = Object.fromEntries(
    Array.from({ length: 500 }, (_, i) => ["Note " + i + ".md", "shared"]),
  );
  const { search, records, reads } = index(files);
  records.forEach(({ note }, i) => (note.mtime = i));
  const result = await search("content:shared");
  assert.equal(result.items.length, 200);
  assert.equal(result.more, true);
  assert.equal(result.items[0].path, "Note 499.md");
  assert.equal(result.items.at(-1).path, "Note 300.md");
  assert.ok(
    reads.length < records.length,
    "stop after confirming the overflow",
  );
  records.length = 200;
  const exact = await search("");
  assert.equal(exact.items.length, 200);
  assert.equal(exact.more, false);
});

test("cancellation stops new reads and discards an in-flight final batch", async () => {
  const { records } = index({ "A.md": "candidate" });
  let cancelled = false;
  const search = () =>
    searchNotes(
      records,
      "candidate",
      async () => {
        assert.equal(cancelled, false);
        await Promise.resolve();
        cancelled = true;
        return "candidate";
      },
      () => cancelled,
    );
  assert.equal(await search(), null);
  assert.equal(await search(), null);
});

async function fixture(t, files) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "iridium-search-"));
  const services = [];
  t.after(async () => {
    for (const service of services) await service.close();
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
  });
  for (const [name, text] of Object.entries(files)) {
    await fs.writeFile(path.join(root, name), text);
  }
  return async () => {
    const v = new VaultService(root);
    services.push(v);
    // Drive each refresh explicitly so stale-index windows are deterministic.
    v.startWatcher = () => {};
    await v.init();
    return v;
  };
}

test("initial, partial and structural snapshots contain metadata without bodies or filters", async (t) => {
  const text = "# Heading\nHidden prose 1\n- [ ] Buy tea\n[[B]]";
  const open = await fixture(t, { "A.md": text, "B.md": "# B" });
  const v = await open();
  function check(snapshot, expected) {
    assert.doesNotMatch(JSON.stringify(snapshot), /Hidden prose/);
    const note = snapshot.notes.find((n) => n.path === "A.md");
    assert.equal("content" in note, false);
    assert.equal("filter" in note, false);
    assert.equal(note.hash, hash(expected));
    assert.equal(note.links[0].target, "B.md");
    assert.equal(note.tasks[0].line, 3);
  }
  check(v.snapshot(), text);
  const updates = [];
  v.on("changed", (full, partial) => updates.push({ full, partial }));
  const updated = text.replace("1", "2");
  await v.save({ path: "A.md", content: updated, expectedHash: hash(text) });
  assert.equal(updates[0].partial.partial, true);
  assert.equal(updates[0].partial.notes.length, 1);
  check(updates[0].partial, updated);
  check(updates[0].full, updated);
  await v.create("C.md", "A new file");
  assert.equal(updates[1].partial, null);
  check(updates[1].full, updated);
  assert.equal((await v.read("A.md")).content, updated);
});

test("worker rejects stale same-size body matches and uses current filters after refresh and reopen", async (t) => {
  const open = await fixture(t, { "A.md": "common sunrise" });
  const v = await open();
  const file = path.join(v.root, "A.md");
  assert.deepEqual(paths(await v.search("sunrise")), ["A.md"]);
  await fs.writeFile(file, "common evening");
  assert.deepEqual(paths(await v.search("common")), []);
  await v.refresh([{ event: "change", path: "A.md" }]);
  assert.deepEqual(paths(await v.search("sunrise")), []);
  assert.deepEqual(paths(await v.search("evening")), ["A.md"]);
  await v.close();
  const next = await open();
  assert.equal(next.state.indexCache.diskHits, 1);
  assert.deepEqual(paths(await next.search("evening")), ["A.md"]);
  await fs.unlink(file);
  assert.deepEqual(paths(await next.search("evening")), []);
});

test("invalid IPC queries fail before worker dispatch and closing cancels future searches", async (t) => {
  const open = await fixture(t, {});
  const v = await open();
  await assert.rejects(v.search({}), /search/i);
  await assert.rejects(v.search("a".repeat(2049)), /search/i);
  assert.equal(v.requests.size, 0);
  await v.close();
  assert.equal(await v.search("late"), null);
});
