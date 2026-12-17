const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { VaultService, hash } = require("../electron/vault.cjs");

async function fixture(t, files) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "iridium-history-"));
  let vault;
  t.after(async () => {
    if (vault) await vault.close();
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
  });
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text);
  }
  const open = async () => {
    if (vault) await vault.close();
    vault = new VaultService(root);
    await vault.init();
    return vault;
  };
  return { v: await open(), open, root };
}

async function versions(vault, rel) {
  const snapshots = await vault.history(rel);
  for (const r of snapshots) assert.equal(r.path, rel.replaceAll("\\", "/"));
  return snapshots.map((r) => r.content);
}

test("legacy history follows a rename chain, survives restart and stays separate on path reuse", async (t) => {
  const key = hash("A.md").slice(0, 24);
  const legacy = { id: "123-abcd", path: "A.md", time: 123, content: "v0" };
  const { v, open } = await fixture(t, {
    "A.md": "v1",
    [".iridium/history/" + key + "/123-abcd.json"]: JSON.stringify(legacy),
  });
  await v.save({ path: "A.md", content: "v2" });
  await v.rename("A.md", "Drafts\\B.md", false);
  await v.rename("Drafts/B.md", "C.md", false);
  await v.create("A.md", "unrelated");
  await v.create("Drafts/B.md", "other");
  assert.deepEqual(await versions(v, "A.md"), []);
  assert.deepEqual(await versions(v, "Drafts/B.md"), []);
  await v.save({ path: "A.md", content: "new" });
  await v.save({ path: "C.md", content: "v3" });
  const after = await open();
  assert.deepEqual(await versions(after, "A.md"), ["unrelated"]);
  assert.deepEqual(await versions(after, "C.md"), ["v2", "v1", "v0"]);
  assert.equal((await after.history("C.md")).at(-1).id, legacy.id);
});

test("moving a folder preserves nested revisions and snapshots created by rewriting links", async (t) => {
  const { v } = await fixture(t, {
    "F/A.md": "initial",
    "F/sub/Canvas.canvas": "old",
    "Other.md": "[[F/A]]",
    "Foo/A.md": "unrelated",
  });
  await v.save({ path: "F/A.md", content: "[Out](../Other.md)" });
  await v.save({ path: "F/sub/Canvas.canvas", content: "current" });
  await v.save({ path: "Foo/A.md", content: "other" });
  await v.rename("F", "Archive/New");
  assert.deepEqual(await versions(v, "F/A.md"), []);
  assert.deepEqual(await versions(v, "Archive\\New\\A.md"), [
    "[Out](../Other.md)",
    "initial",
  ]);
  assert.deepEqual(await versions(v, "Archive/New/sub/Canvas.canvas"), ["old"]);
  assert.deepEqual(await versions(v, "Other.md"), ["[[F/A]]"]);
  assert.deepEqual(await versions(v, "Foo/A.md"), ["unrelated"]);
  assert.equal(
    (await v.read("Archive/New/A.md")).content,
    "[Out](../../Other.md)",
  );
});

test("moving onto a path with stale history keeps the old occupant's revisions separate", async (t) => {
  const { v, root } = await fixture(t, { "A.md": "A1", "B.md": "B1" });
  await v.save({ path: "B.md", content: "B2" });
  await v.save({ path: "A.md", content: "A2" });
  await fs.unlink(path.join(root, "B.md"));
  await v.rename("A.md", "B.md");
  assert.deepEqual(await versions(v, "B.md"), ["A1"]);
  const folders = await fs.readdir(path.join(root, ".iridium/history"));
  const retired = folders.find((s) => s.startsWith("retired-"));
  assert.ok(retired);
  const dir = path.join(root, ".iridium/history", retired);
  const files = await fs.readdir(dir);
  assert.equal(
    JSON.parse(await fs.readFile(path.join(dir, files[0]), "utf8")).content,
    "B1",
  );
});

test("trash keeps independent histories for files and folders sharing reused paths", async (t) => {
  const { v, open } = await fixture(t, { "F/Note.md": "one" });
  await v.save({ path: "F/Note.md", content: "one edited" });
  const id1 = await v.remove("F");
  await v.create("F/Note.md", "two");
  assert.deepEqual(await versions(v, "F/Note.md"), []);
  await v.save({ path: "F/Note.md", content: "two edited" });
  await assert.rejects(v.restoreTrash(id1), /already exists/);
  assert.deepEqual(await versions(v, "F/Note.md"), ["two"]);
  const id2 = await v.remove("F/Note.md");
  await v.remove("F");
  const after = await open();
  await after.restoreTrash(id1);
  assert.deepEqual(await versions(after, "F/Note.md"), ["one"]);
  await after.rename("F/Note.md", "First.md");
  await after.restoreTrash(id2);
  assert.deepEqual(await versions(after, "F/Note.md"), ["two"]);
  assert.deepEqual(await versions(after, "First.md"), ["one"]);
});

test("partial history movement rolls back files, rewritten links and pending revisions", async (t) => {
  const { v, root } = await fixture(t, {
    "F/A.md": "A1",
    "F/B.md": "B1",
    "Other.md": "[[F/A]]",
  });
  await v.save({ path: "F/A.md", content: "[Out](../Other.md)" });
  await v.save({ path: "F/B.md", content: "B2" });
  const move = v.movePath.bind(v);
  let moved = 0;
  v.movePath = async (a, b) => {
    if (a.includes("history") && ++moved === 2)
      throw new Error("Injected failure");
    return move(a, b);
  };
  await assert.rejects(v.rename("F", "Deep/New"), /Injected failure/);
  assert.equal((await v.read("F/A.md")).content, "[Out](../Other.md)");
  assert.equal((await v.read("Other.md")).content, "[[F/A]]");
  assert.deepEqual(await versions(v, "F/A.md"), ["A1"]);
  assert.deepEqual(await versions(v, "F/B.md"), ["B1"]);
  assert.deepEqual(await versions(v, "Other.md"), []);
  assert.deepEqual(await versions(v, "Deep/New/A.md"), []);
  assert.deepEqual(
    await fs.readdir(path.join(root, ".iridium/transactions")),
    [],
  );
});

test("reopening after an interrupted rename restores both revision buckets and bookmarks", async (t) => {
  const { v, root, open } = await fixture(t, { "A.md": "A1", "B.md": "B1" });
  await v.save({ path: "A.md", content: "A2" });
  await v.save({ path: "B.md", content: "B2" });
  await fs.unlink(path.join(root, "B.md"));
  await v.setSettings({ bookmarks: ["A.md"] });
  const persist = v.persistSettings.bind(v);
  v.persistSettings = async (next) => {
    await persist(next);
    throw new Error("Unexpected shutdown");
  };
  v.rollbackMove = async () => {
    throw new Error("Rollback interrupted");
  };
  await assert.rejects(v.rename("A.md", "B.md"), /retained for recovery/);
  const after = await open();
  assert.equal((await after.read("A.md")).content, "A2");
  assert.deepEqual(after.settings.bookmarks, ["A.md"]);
  assert.deepEqual(await versions(after, "A.md"), ["A1"]);
  assert.deepEqual(await versions(after, "B.md"), ["B1"]);
  assert.deepEqual(
    await fs.readdir(path.join(root, ".iridium/transactions")),
    [],
  );
});

test("restoring a trashed file after an interrupted history transfer remains retryable", async (t) => {
  const { v, open } = await fixture(t, { "Note.md": "initial" });
  await v.save({ path: "Note.md", content: "saved" });
  const id = await v.remove("Note.md");
  const transfer = v.revisions.transfer.bind(v.revisions);
  v.revisions.transfer = async (tx) => {
    await transfer(tx);
    throw new Error("Interrupted transfer");
  };
  v.rollbackMove = async () => {
    throw new Error("Rollback interrupted");
  };
  await assert.rejects(v.restoreTrash(id), /retained for recovery/);
  const after = await open();
  assert.deepEqual(await versions(after, "Note.md"), []);
  assert.equal((await after.trash())[0].id, id);
  await after.restoreTrash(id);
  assert.equal((await after.read("Note.md")).content, "saved");
  assert.deepEqual(await versions(after, "Note.md"), ["initial"]);
});

test("interrupted folder trash restores content and history and removes staging metadata", async (t) => {
  const { v, root, open } = await fixture(t, { "F/Note.md": "initial" });
  await v.save({ path: "F/Note.md", content: "saved" });
  await v.setSettings({ bookmarks: ["F/Note.md"] });
  v.persistSettings = async () => {
    throw new Error("Interrupted");
  };
  v.rollbackMove = async () => {
    throw new Error("Rollback interrupted");
  };
  await assert.rejects(v.remove("F"), /retained for recovery/);
  const after = await open();
  assert.equal((await after.read("F/Note.md")).content, "saved");
  assert.deepEqual(await versions(after, "F/Note.md"), ["initial"]);
  assert.deepEqual(await fs.readdir(path.join(root, ".iridium/trash")), []);
});

test("journals predating pane layouts still roll back settings", async (t) => {
  const { v, root, open } = await fixture(t, { "B.md": "content" });
  const { paneLayout, ...oldSettings } = v.settings;
  assert.equal(paneLayout, null);
  await v.setSettings({ bookmarks: ["B.md"] });
  const transaction = {
    from: "A.md",
    to: "B.md",
    previousSettings: { ...oldSettings, bookmarks: ["A.md"] },
    settingsHash: hash(JSON.stringify({ ...oldSettings, bookmarks: ["B.md"] })),
    changes: [],
  };
  await fs.writeFile(
    path.join(root, ".iridium/transactions/legacy.json"),
    JSON.stringify(transaction),
  );
  const after = await open();
  assert.deepEqual(after.settings.bookmarks, ["A.md"]);
  assert.equal((await after.read("A.md")).content, "content");
});

test("a linked history directory aborts a rename before any file moves", async (t) => {
  const { v, root } = await fixture(t, {
    "A.md": "content",
    "Other/test.md": "untouched",
  });
  const history = path.join(root, ".iridium/history");
  await fs.mkdir(history, { recursive: true });
  try {
    await fs.symlink(
      path.join(root, "Other"),
      path.join(history, hash("A.md").slice(0, 24)),
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch (error) {
    if (error.code === "EPERM")
      return t.skip("Creating directory links requires additional privileges");
    throw error;
  }
  await assert.rejects(v.rename("A.md", "B.md"), /Invalid revision directory/);
  assert.equal((await v.read("A.md")).content, "content");
  assert.equal((await v.read("Other/test.md")).content, "untouched");
  assert.deepEqual(
    await fs.readdir(path.join(root, ".iridium/transactions")),
    [],
  );
});
