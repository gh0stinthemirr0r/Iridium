const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { VaultService, hash } = require("../electron/vault.cjs");
const { parseNote, resolveLink } = require("../electron/index-utils.cjs");
async function fixture(t, files = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "iridium-test-"));
  for (const [p, c] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, p)), { recursive: true });
    await fs.writeFile(path.join(root, p), c);
  }
  const v = new VaultService(root);
  await v.init();
  t.after(async () => {
    await v.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  return v;
}
test("Markdown metadata extracts links, tasks, tags and headings but ignores fenced code", () => {
  const n = parseNote(
    "A.md",
    "---\ntags: [project]\nstatus: active\n---\n# Heading\n[[B|Alias]] ![[C.png]] [D](Folder/D.md#part) #idea\n- [x] Done\n```\n[[Not a link]]\n```",
    { mtimeMs: 1, size: 2 },
  );
  assert.equal(n.links.length, 3);
  assert.equal(n.links[0].alias, "Alias");
  assert.deepEqual(n.tags, ["idea", "project"]);
  assert.equal(n.tasks[0].done, true);
  assert.equal(n.headings[0].text, "Heading");
});
test("frontmatter never executes JavaScript", () => {
  global.IRIDIUM_ATTACK = false;
  const n = parseNote(
    "A.md",
    "---js\n(global.IRIDIUM_ATTACK=true)\n---\n# Safe",
    { mtimeMs: 0, size: 0 },
  );
  assert.equal(global.IRIDIUM_ATTACK, false);
  assert.deepEqual(n.properties, {});
});
test("duplicate names resolve locally and remain ambiguous elsewhere", () => {
  const entries = ["a/Note.md", "b/Note.md"].map((path) => ({
    path,
    type: "file",
  }));
  assert.equal(resolveLink("Note", "a/Here.md", entries), "a/Note.md");
  assert.equal(resolveLink("Note", "c/Here.md", entries), null);
  assert.equal(
    resolveLink("../b/Note#part", "a/Here.md", entries),
    "b/Note.md",
  );
});
test("saving uses expected revisions and retains the previous version", async (t) => {
  const v = await fixture(t, { "A.md": "original" });
  const d = await v.read("A.md");
  const result = await v.save({
    path: "A.md",
    content: "edited",
    expectedHash: d.hash,
  });
  assert.equal(result.hash, hash("edited"));
  assert.equal((await v.history("A.md"))[0].content, "original");
  assert.equal((await v.read("A.md")).content, "edited");
  assert.equal(v.state.notes[0].hash, hash("edited"));
  assert.equal(Object.hasOwn(v.state.notes[0], "content"), false);
});
test("external modifications are preserved when an outdated editor saves", async (t) => {
  const v = await fixture(t, { "A.md": "original" });
  const d = await v.read("A.md");
  await fs.writeFile(path.join(v.root, "A.md"), "external");
  const r = await v.save({
    path: "A.md",
    content: "local",
    expectedHash: d.hash,
  });
  assert.equal(r.conflict, true);
  assert.equal(r.current, "external");
  assert.equal((await v.read("A.md")).content, "external");
});
test("concurrent stale saves cannot overwrite one another", async (t) => {
  const v = await fixture(t, { "A.md": "original" });
  const d = await v.read("A.md");
  const r = await Promise.all([
    v.save({ path: "A.md", content: "one", expectedHash: d.hash }),
    v.save({ path: "A.md", content: "two", expectedHash: d.hash }),
  ]);
  assert.equal(r.filter((v) => v.conflict).length, 1);
  assert.equal((await v.read("A.md")).content, "one");
});
test("deleted files produce a conflict, then can explicitly be recreated", async (t) => {
  const v = await fixture(t, { "A.md": "original" });
  const d = await v.read("A.md");
  await fs.rm(path.join(v.root, "A.md"));
  assert.equal(
    (await v.save({ path: "A.md", content: "local", expectedHash: d.hash }))
      .conflict,
    true,
  );
  assert.equal(
    (await v.save({ path: "A.md", content: "local", expectedHash: null })).hash,
    hash("local"),
  );
});
test("rename preserves wiki aliases, embeds and relative Markdown destinations", async (t) => {
  const v = await fixture(t, {
    "A.md": "[[B|friend]] ![[B]] [read](B.md#section)",
    "B.md": "# B",
  });
  const r = await v.rename("B.md", "Moved/C.md", true);
  assert.equal(r.updated, 1);
  assert.equal(
    (await v.read("A.md")).content,
    "[[Moved/C|friend]] ![[Moved/C]] [read](Moved/C.md#section)",
  );
  assert.equal(
    v.state.notes.find((n) => n.path === "A.md").links[0].target,
    "Moved/C.md",
  );
});
test("moving a folder updates references from and into the folder", async (t) => {
  const v = await fixture(t, {
    "Folder/A.md": "[outside](../B.md) [[B]]",
    "B.md": "[[Folder/A]]",
  });
  await v.rename("Folder", "New/Folder", true);
  assert.equal(
    (await v.read("New/Folder/A.md")).content,
    "[outside](../../B.md) [[B]]",
  );
  assert.equal((await v.read("B.md")).content, "[[New/Folder/A]]");
});
test("rename with updates disabled leaves references byte-identical", async (t) => {
  const v = await fixture(t, { "A.md": "[[B]]", "B.md": "B" });
  await v.rename("B.md", "C.md", false);
  assert.equal((await v.read("A.md")).content, "[[B]]");
});
test("path traversal, absolute and protected paths are rejected", async (t) => {
  const v = await fixture(t);
  for (const p of [
    "../outside.md",
    ".iridium/settings.json",
    path.join(v.root, "absolute.md"),
    "nested/../../bad.md",
  ])
    await assert.rejects(() => v.create(p, "bad"));
});
test("junctions cannot redirect filesystem writes outside the vault", async (t) => {
  const v = await fixture(t);
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "iridium-outside-"));
  t.after(() => fs.rm(outside, { recursive: true, force: true }));
  try {
    await fs.symlink(
      outside,
      path.join(v.root, "linked"),
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch (e) {
    if (e.code === "EPERM") {
      t.skip("Symlink permission unavailable");
      return;
    }
    throw e;
  }
  await assert.rejects(() => v.create("linked/escape.md", "bad"));
});
test("trash supports restoring files and refuses overwriting a new file", async (t) => {
  const v = await fixture(t, { "A.md": "old" });
  const id = await v.remove("A.md");
  assert.equal((await v.trash()).length, 1);
  await v.create("A.md", "new");
  await assert.rejects(() => v.restoreTrash(id));
  assert.equal((await v.read("A.md")).content, "new");
  await fs.rm(path.join(v.root, "A.md"));
  await v.restoreTrash(id);
  assert.equal((await v.read("A.md")).content, "old");
});
test("failed replacement preserves original content and removes temporary files", async (t) => {
  const v = await fixture(t, { "A.md": "old" });
  const original = v.atomic.bind(v);
  v.atomic = async (p, s) => {
    if (p.endsWith("A.md")) throw new Error("Injected disk failure");
    return original(p, s);
  };
  await assert.rejects(() =>
    v.save({ path: "A.md", content: "new", expectedHash: hash("old") }),
  );
  assert.equal((await v.read("A.md")).content, "old");
  assert.equal(
    (await fs.readdir(v.root)).some((n) => n.startsWith(".iridium-write")),
    false,
  );
});
test("revision history retains the newest sixty snapshots", async (t) => {
  const v = await fixture(t, { "A.md": "0" });
  for (let i = 0; i < 63; i++) await v.historyRecord("A.md", String(i));
  assert.equal((await v.history("A.md")).length, 60);
});

test("Windows alternate streams and reserved device names are rejected", async (t) => {
  const v = await fixture(t);
  for (const p of [
    "A.md:payload",
    "CON.md",
    "folder/NUL",
    "trailing.",
    "trailing ",
  ])
    await assert.rejects(() => v.create(p, "bad"));
});
test("rename rolls back both paths and content on a write failure", async (t) => {
  const v = await fixture(t, { "A.md": "[[B]]", "B.md": "B" });
  const atomic = v.atomic.bind(v);
  let failed = false;
  v.atomic = async (p, text) => {
    if (p.endsWith("A.md") && !failed) {
      failed = true;
      throw new Error("Injected rename error");
    }
    return atomic(p, text);
  };
  await assert.rejects(() => v.rename("B.md", "C.md", true));
  assert.equal((await v.read("B.md")).content, "B");
  assert.equal((await v.read("A.md")).content, "[[B]]");
});
test("an interrupted rename journal restores the original tree on reopen", async (t) => {
  const v = await fixture(t, { "A.md": "[[B]]", "B.md": "B" });
  await v.close();
  await fs.rename(path.join(v.root, "B.md"), path.join(v.root, "C.md"));
  await fs.writeFile(path.join(v.root, "A.md"), "[[C]]");
  await fs.mkdir(path.join(v.root, ".iridium/transactions"), {
    recursive: true,
  });
  await fs.writeFile(
    path.join(v.root, ".iridium/transactions/test.json"),
    JSON.stringify({
      from: "B.md",
      to: "C.md",
      changes: [{ path: "A.md", previous: "[[B]]", content: "[[C]]" }],
    }),
  );
  const restored = new VaultService(v.root);
  await restored.init();
  t.after(() => restored.close());
  assert.equal((await restored.read("A.md")).content, "[[B]]");
  assert.equal((await restored.read("B.md")).content, "B");
  await restored.close();
});

test("a move preserves relative Markdown links even when a vault-wide fallback still matches", async (t) => {
  const v = await fixture(t, {
    "Home.md": "[[B]] [Read B](B.md#part) [Here](#section) [[#more]]",
    "B.md": "B",
  });
  await v.rename("Home.md", "Deep/Folder/Home.md");
  assert.equal(
    (await v.read("Deep/Folder/Home.md")).content,
    "[[B]] [Read B](../../B.md#part) [Here](#section) [[#more]]",
  );
});

test("renaming a folder keeps already valid links and their source formatting intact", async (t) => {
  const original =
    '[[B|short]] [[B.md#Heading|full]] ![caption](<./B.md> "title")\r\n';
  const v = await fixture(t, {
    "Old/A.md": original,
    "Old/B.md": "B",
  });
  const result = await v.rename("Old", "New");
  assert.equal(result.updated, 0);
  assert.equal((await v.read("New/A.md")).content, original);
});

test("a rename cannot silently redirect an existing link to a new local duplicate", async (t) => {
  const v = await fixture(t, {
    "A/Home.md": "[[B]] [Read](B.md) [[C]]",
    "A/C.md": "C",
    "B.md": "B",
  });
  await v.rename("A/C.md", "A/B.md");
  assert.equal(
    (await v.read("A/Home.md")).content,
    "[[../B]] [Read](../B.md) [[A/B]]",
  );
  assert.deepEqual(
    v.state.notes
      .find((n) => n.path === "A/Home.md")
      .links.map((l) => l.target),
    ["B.md", "B.md", "A/B.md"],
  );
});

test("rename rewrites only the destination and safely escapes special filename characters", async (t) => {
  const v = await fixture(t, {
    "A.md":
      '[[B.md#part|a|b]] ![caption](<B.md#section> "title")\r\n' +
      "[inline `code`](B.md) `[[B]]`\r\n",
    "B.md": "B",
  });
  const dest = "Folder/C #1 (50%).md";
  await v.rename("B.md", dest);
  const note = v.state.notes.find((n) => n.path === "A.md");
  assert.equal(
    (await v.read(note.path)).content,
    '[[Folder/C %231 (50%25).md#part|a|b]] ![caption](<Folder/C%20%231%20%2850%25%29.md#section> "title")\r\n' +
      "[inline `code`](Folder/C%20%231%20%2850%25%29.md) `[[B]]`\r\n",
  );
  assert.deepEqual(
    note.links.map((l) => l.target),
    [dest, dest, dest],
  );
});

test("rename and trash keep bookmarks, tabs, workspaces and configured folders in sync", async (t) => {
  const v = await fixture(t, {
    "Plans/A.md": "A",
    "Plans/Daily/B.md": "B",
    "Plans2/C.md": "C",
  });
  const layout = {
    tabs: ["Plans/A.md", "@local/Plans/Daily/B.md", "Plans2/C.md", "@graph"],
    active: "@local/Plans/Daily/B.md",
  };
  await v.setSettings({
    ...layout,
    workspaces: [{ name: "Writing", ...layout }],
    dailyFolder: "Plans/Daily",
    bookmarks: ["Plans", "Plans/A.md", "Plans2/C.md"],
  });
  const moved = await v.rename("Plans", "Next\\Plans");
  assert.equal(moved.path, "Next/Plans");
  const saved = async () =>
    JSON.parse(
      await fs.readFile(path.join(v.root, ".iridium/settings.json"), "utf8"),
    );
  const afterMove = await saved();
  assert.equal(afterMove.dailyFolder, "Next/Plans/Daily");
  assert.deepEqual(afterMove.bookmarks, [
    "Next/Plans",
    "Next/Plans/A.md",
    "Plans2/C.md",
  ]);
  assert.deepEqual(afterMove.tabs, [
    "Next/Plans/A.md",
    "@local/Next/Plans/Daily/B.md",
    "Plans2/C.md",
    "@graph",
  ]);
  assert.equal(afterMove.active, "@local/Next/Plans/Daily/B.md");
  assert.deepEqual(afterMove.workspaces[0], {
    name: "Writing",
    tabs: afterMove.tabs,
    active: afterMove.active,
  });
  await v.remove("Next/Plans");
  const afterTrash = await saved();
  assert.deepEqual(afterTrash.bookmarks, ["Plans2/C.md"]);
  assert.deepEqual(afterTrash.tabs, ["Plans2/C.md", "@graph"]);
  assert.equal(afterTrash.active, "Plans2/C.md");
  assert.deepEqual(afterTrash.workspaces[0], {
    name: "Writing",
    tabs: afterTrash.tabs,
    active: afterTrash.active,
  });
});

test("rename only reads bodies for notes that need link edits", async (t) => {
  const v = await fixture(t, {
    "A.md": "[[B]]",
    "B.md": "B",
    "Other.md": "[[A]]",
    "Extra.md": "No links",
  });
  const read = v.read.bind(v);
  const opened = [];
  v.read = async (file) => {
    opened.push(file);
    return read(file);
  };
  await v.rename("B.md", "C.md");
  assert.deepEqual(opened, ["A.md"]);
  assert.equal((await read("A.md")).content, "[[C]]");
});

test("a note changed before lazy link planning aborts the move before the journal is staged", async (t) => {
  const v = await fixture(t, { "A.md": "[[B]]", "B.md": "B" });
  const read = v.read.bind(v);
  v.read = async (file) => {
    if (file === "A.md") await fs.writeFile(path.join(v.root, file), "[[D]]");
    return read(file);
  };
  await assert.rejects(v.rename("B.md", "C.md"), /changed before the move/i);
  assert.equal((await read("A.md")).content, "[[D]]");
  assert.equal((await read("B.md")).content, "B");
  assert.deepEqual(
    await fs.readdir(path.join(v.root, ".iridium", "transactions")),
    [],
  );
});

test("rename aborts if a linked note has changed since indexing and preserves the external edit", async (t) => {
  const v = await fixture(t, { "A.md": "[[B]]", "B.md": "B" });
  const history = v.historyRecord.bind(v);
  v.historyRecord = async (...args) => {
    await history(...args);
    await fs.writeFile(path.join(v.root, "A.md"), "External change");
  };
  await assert.rejects(() => v.rename("B.md", "C.md"), /changed/i);
  assert.equal((await v.read("A.md")).content, "External change");
  assert.equal((await v.read("B.md")).content, "B");
  assert.deepEqual(
    await fs.readdir(path.join(v.root, ".iridium/transactions")),
    [],
  );
});

test("rename rolls back links and paths if the new bookmarks cannot be saved", async (t) => {
  const v = await fixture(t, { "A.md": "[[B]]", "B.md": "B" });
  await v.setSettings({ bookmarks: ["B.md"] });
  v.persistSettings = async () => {
    throw new Error("Disk full");
  };
  await assert.rejects(() => v.rename("B.md", "C.md"), /Disk full/);
  assert.deepEqual(v.settings.bookmarks, ["B.md"]);
  assert.equal((await v.read("A.md")).content, "[[B]]");
  assert.equal((await v.read("B.md")).content, "B");
  assert.deepEqual(
    await fs.readdir(path.join(v.root, ".iridium/transactions")),
    [],
  );
});

test("interrupted rename recovery leaves unrelated edits and deletions untouched", async (t) => {
  const v = await fixture(t, { "A.md": "External edit", "C.md": "C" });
  const previousSettings = { ...v.settings, bookmarks: ["B.md"] };
  await v.setSettings({ bookmarks: ["C.md"] });
  await fs.writeFile(
    path.join(v.root, ".iridium/transactions/interrupted.json"),
    JSON.stringify({
      from: "B.md",
      to: "C.md",
      previousSettings,
      settingsHash: hash(JSON.stringify(v.settings)),
      changes: [
        { path: "A.md", previous: "[[B]]", content: "[[C]]" },
        { path: "Missing.md", previous: "[[B]]", content: "[[C]]" },
      ],
    }),
  );
  await v.recoverTransactions();
  assert.equal((await v.read("A.md")).content, "External edit");
  await assert.rejects(() => v.read("Missing.md"), { code: "ENOENT" });
  assert.equal((await v.read("B.md")).content, "C");
  assert.deepEqual(v.settings.bookmarks, ["B.md"]);
});

test("renames preserve vault-rooted destinations despite a shadowing sibling folder", async (t) => {
  const v = await fixture(t, {
    "A/Home.md": "[[/B#section|root]] [read](/B.md) [[B]]",
    "A/B.md": "sibling",
    "A/New/B.md": "shadow",
    "B.md": "root",
  });
  await v.rename("B.md", "New/B.md");
  const note = v.state.notes.find((n) => n.path === "A/Home.md");
  assert.equal(
    (await v.read(note.path)).content,
    "[[/New/B#section|root]] [read](/New/B.md) [[B]]",
  );
  assert.deepEqual(
    note.links.map((l) => l.target),
    ["New/B.md", "New/B.md", "A/B.md"],
  );
});

test("failed trash operations leave the file and settings unchanged and no empty trash entries", async (t) => {
  const v = await fixture(t, { "A.md": "A" });
  await v.setSettings({ bookmarks: ["A.md"] });
  v.persistSettings = async () => {
    throw new Error("Disk full");
  };
  await assert.rejects(() => v.remove("A.md"), /Disk full/);
  await assert.rejects(() => v.remove("Missing.md"), { code: "ENOENT" });
  assert.deepEqual(v.settings.bookmarks, ["A.md"]);
  assert.equal((await v.read("A.md")).content, "A");
  assert.deepEqual(await v.trash(), []);
  assert.deepEqual(await fs.readdir(path.join(v.root, ".iridium/trash")), []);
});

test("saving checks for edits and deletions made while writing the previous revision", async (t) => {
  const v = await fixture(t, { "A.md": "initial" });
  const history = v.historyRecord.bind(v);
  const p = path.join(v.root, "A.md");
  for (const current of ["another editor", "", null]) {
    const expectedHash = (await v.read("A.md")).hash;
    v.historyRecord = async (...args) => {
      await history(...args);
      if (current === null) await fs.rm(p);
      else await fs.writeFile(p, current);
    };
    const result = await v.save({
      path: "A.md",
      content: "local",
      expectedHash,
    });
    assert.deepEqual(result, {
      conflict: true,
      current: current ?? "",
      hash: current === null ? null : hash(current),
    });
    if (current === null)
      await assert.rejects(() => v.read("A.md"), { code: "ENOENT" });
    else assert.equal((await v.read("A.md")).content, current);
  }
});

test("save enforces the editor size limit in UTF-8 bytes", async (t) => {
  const v = await fixture(t, { "A.md": "original" });
  await assert.rejects(
    () => v.save({ path: "A.md", content: "◆".repeat(4 * 1024 * 1024) }),
    /oversized/,
  );
  assert.equal((await v.read("A.md")).content, "original");
});

test("a single-note update sends only that note, with resolved links and a current save hash", async (t) => {
  const v = await fixture(t, { "A.md": "- [ ] Item", "B.md": "Other" });
  const original = v.snapshot();
  const a = original.notes.find((n) => n.path === "A.md");
  const b = original.notes.find((n) => n.path === "B.md");
  const events = [];
  v.on("changed", (snapshot, update) => events.push({ snapshot, update }));
  const content = "- [x] Item\n[[B]]";
  const result = await v.save({ path: a.path, content, expectedHash: a.hash });
  assert.equal(result.hash, hash(content));
  const { snapshot, update } = events[0];
  assert.equal(update.partial, true);
  assert.deepEqual(
    update.entries.map((e) => e.path),
    ["A.md"],
  );
  assert.equal(update.notes.length, 1);
  assert.equal(update.notes[0].links[0].target, "B.md");
  assert.equal(update.notes[0].hash, result.hash);
  assert.equal(
    snapshot.notes.find((n) => n.path === "B.md"),
    b,
  );
  assert.equal(a.hash, hash("- [ ] Item"));
  const stale = await v.save({
    path: a.path,
    content: "- [x] Item",
    expectedHash: a.hash,
  });
  assert.equal(stale.conflict, true);
  assert.equal((await v.read(a.path)).content, content);
});

test("additions, deletions and index size changes rebuild the full note set", async (t) => {
  const v = await fixture(t, { "A.md": "[[B]]" });
  const target = () =>
    v.state.notes.find((n) => n.path === "A.md").links[0].target;
  assert.equal(target(), null);
  const b = path.join(v.root, "B.md");
  const refresh = (event) => v.refresh([{ event, path: "B.md" }]);
  await fs.writeFile(b, "B");
  await refresh("add");
  assert.equal(target(), "B.md");
  await fs.truncate(b, 5 * 1024 * 1024);
  await refresh("change");
  assert.equal(v.state.notes.length, 1);
  await fs.writeFile(b, "B again");
  await refresh("change");
  assert.equal(v.state.notes.length, 2);
  await fs.unlink(b);
  await refresh("unlink");
  assert.equal(target(), null);
});

test("watcher sees external edits and folder moves, and ignores hidden files", async (t) => {
  const v = await fixture(t, {
    "Here.md": "[[Next]]",
    "Old/Next.md": "Old text",
  });
  if (!v.nativeWatcher) await require("node:events").once(v.watcher, "ready");
  const waitFor = async (check) => {
    const until = Date.now() + 10000;
    while (Date.now() < until) {
      if (check(v.state.notes)) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.fail("Watcher did not update the index");
  };
  await fs.writeFile(path.join(v.root, ".ignore.md"), "Hidden");
  await fs.writeFile(path.join(v.root, "Old/Next.md"), "New text");
  await waitFor((notes) =>
    notes.some((n) => n.path === "Old/Next.md" && n.hash === hash("New text")),
  );
  await fs.rename(path.join(v.root, "Old"), path.join(v.root, "Moved"));
  const target = (notes) =>
    notes.find((n) => n.path === "Here.md").links[0].target;
  await waitFor((notes) => target(notes) === "Moved/Next.md");
  await fs.unlink(path.join(v.root, "Moved/Next.md"));
  await waitFor((notes) => !target(notes));
  assert.deepEqual(
    v.state.notes.map((n) => n.path),
    ["Here.md"],
  );
});
