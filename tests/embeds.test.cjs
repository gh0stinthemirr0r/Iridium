const test = require("node:test");
const assert = require("node:assert/strict");
const { planEmbeds, embeddedLink } = require("../src/embeds.ts");
const { resolveLink } = require("../electron/resolve.mjs");

const inventory = (paths) => ({
  notes: paths.map((path) => ({ path, title: path, hash: path })),
  entries: paths.map((path) => ({ path, type: "file", size: 24 })),
});
const read = async (path) => ({ path, hash: path, content: "body of " + path });

test("links in embeds preserve the resolved folder, special characters and heading", () => {
  const target = "Elsewhere/50% #1.md";
  const { entries } = inventory([target, "Host/50% #1.md"]);
  const href = embeddedLink("50%25%20%231#Title", target);
  assert.equal(resolveLink(href, "Host/A.md", entries), target);
  assert.equal(href.split("#")[1], "Title");
  assert.equal(embeddedLink("Unknown", null), "Unknown");
});

test("embed bodies are read once per requested path and pruned with the host", async () => {
  const { notes, entries } = inventory(["A.md", "B.md", "C.md"]);
  const empty = planEmbeds(notes, entries);
  assert.equal(empty.pending(), false);
  empty.resolve("B.md", ["A.md"]);
  empty.resolve("B.md", ["A.md"]);
  const calls = [];
  const cache = await empty.load((path) => {
    calls.push(path);
    return read(path);
  });
  assert.deepEqual(calls, ["B.md"]);
  const next = planEmbeds(notes, entries, undefined, cache);
  assert.equal(next.resolve("B.md", ["A.md"]).content, "body of B.md");
  assert.equal(next.pending(), false);
  assert.equal(next.resolve("C.md", ["A.md", "B.md"]), undefined);
  const nested = await next.load(read);
  assert.equal(nested.size, 2);
  const changed = planEmbeds(notes, entries, undefined, nested);
  assert.equal(changed.resolve("C.md", ["A.md"]).content, "body of C.md");
  assert.deepEqual([...(await changed.load(read)).keys()], ["C.md"]);
});

test("live drafts override saved text and stale clean documents are ignored", async () => {
  const { notes, entries } = inventory(["A.md", "B.md", "C.md"]);
  const drafts = {
    "A.md": { hash: "older", content: "unpublished", dirty: true },
    "B.md": { hash: "B.md", content: "", dirty: false },
    "C.md": { hash: "older", content: "stale", dirty: false },
  };
  const plan = planEmbeds(notes, entries, drafts);
  assert.equal(plan.resolve("A.md", ["host.md"]).content, "unpublished");
  assert.equal(plan.resolve("B.md", ["host.md"]).content, "");
  assert.equal(plan.resolve("C.md", ["host.md"]), undefined);
  assert.deepEqual([...(await plan.load(read)).keys()], ["C.md"]);
});

test("cycles, deeper nesting, missing targets and non-indexed files don't trigger reads", () => {
  const { notes, entries } = inventory(["A.md", "B.md", "C.md", "D.md"]);
  entries.push({ type: "file", path: "image.png", size: 5 });
  const plan = planEmbeds(notes, entries);
  plan.resolve("A.md", ["A.md"]);
  plan.resolve("A.md", ["A.md", "B.md"]);
  plan.resolve("D.md", ["A.md", "B.md", "C.md"]);
  plan.resolve("image.png", ["A.md"]);
  plan.resolve("gone.md", ["A.md"]);
  assert.equal(plan.required.size, 0);
});

test("source budget counts repeated expansions, including UTF-8 drafts", () => {
  const { notes, entries } = inventory(["big.md", "draft.md", "last.md"]);
  entries[0].size = 4 * 1024 * 1024 - 2;
  entries[2].size = 1;
  const plan = planEmbeds(notes, entries, {
    "draft.md": { hash: "draft.md", content: "🪻", dirty: true },
  });
  plan.resolve("big.md", ["A.md"]);
  plan.resolve("big.md", ["A.md"]);
  assert.equal(plan.resolve("draft.md", ["A.md"]).content, "🪻");
  plan.resolve("last.md", ["A.md"]);
  assert.deepEqual([...plan.required.keys()], ["big.md"]);
});

test("changed or unavailable targets stay links until their indexed hash changes", async () => {
  const { notes, entries } = inventory(["A.md", "B.md", "C.md"]);
  const first = planEmbeds(notes, entries);
  for (const note of notes) first.resolve(note.path, ["host.md"]);
  const cache = await first.load(async (path) => {
    if (path === "A.md") throw new Error("file removed");
    if (path === "B.md") return read("another.md");
    return { path, content: "unexpected", hash: "newer" };
  });
  const same = planEmbeds(notes, entries, undefined, cache);
  for (const note of notes)
    assert.equal(same.resolve(note.path, ["host.md"]), undefined);
  assert.equal(same.pending(), false);
  const updated = planEmbeds(
    [{ ...notes[2], hash: "newer" }],
    entries,
    undefined,
    cache,
  );
  updated.resolve("C.md", ["host.md"]);
  assert.equal(updated.pending(), true);
});

test("embed count and reader concurrency are bounded and cancellation drops late replies", async () => {
  const { notes, entries } = inventory(
    Array.from({ length: 80 }, (_, i) => i + ".md"),
  );
  const plan = planEmbeds(notes, entries);
  for (const note of notes) plan.resolve(note.path, ["host.md"]);
  assert.equal(plan.required.size, 32);
  const controller = new AbortController();
  let started = 0;
  const pending = plan.load(async (path) => {
    started++;
    return read(path);
  }, controller.signal);
  controller.abort();
  assert.equal((await pending).size, 0);
  assert.equal(started, 4);
});
