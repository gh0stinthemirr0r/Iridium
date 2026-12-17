const fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path");
const { performance } = require("node:perf_hooks");
const { once } = require("node:events");
const { VaultService } = require("../electron/vault.cjs");
(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "iridium-bench-"));
  const count = 10000;
  let v;
  try {
    for (let i = 0; i < count; i += 100) {
      await Promise.all(
        Array.from({ length: 100 }, (_, j) => {
          const n = i + j;
          return fs.writeFile(
            path.join(root, "Note " + n + ".md"),
            "---\ntags: [benchmark]\n---\n# Note " +
              n +
              "\n\nThis is a benchmark document with [[Note " +
              ((n + 1) % count) +
              "]] and some ordinary prose.\n- [ ] A task\n",
          );
        }),
      );
    }
    let t = performance.now();
    v = new VaultService(root);
    const { indexCache: coldCache } = await v.init();
    const cold = performance.now() - t;
    const ready = v.nativeWatcher
      ? Promise.resolve()
      : once(v.watcher, "ready", {
          signal: AbortSignal.timeout(60000),
        });
    const d = await v.read("Note 0.md");
    t = performance.now();
    await v.save({
      path: d.path,
      content: d.content + "\nAn edit.",
      expectedHash: d.hash,
    });
    const save = performance.now() - t;
    await ready;
    const samples = [];
    for (let i = 1; i <= 5; i++) {
      const doc = await v.read("Note " + i + ".md");
      const start = performance.now();
      const result = await v.save({
        path: doc.path,
        content: doc.content + "\nAnother edit.",
        expectedHash: doc.hash,
      });
      if (result.conflict) throw new Error("Unexpected benchmark conflict");
      samples.push(Math.round(performance.now() - start));
    }
    await v.close();
    t = performance.now();
    v = new VaultService(root);
    const reopened = await v.init();
    const reopen = performance.now() - t;
    if (
      reopened.indexCache?.diskHits !== count ||
      reopened.notes.length !== count ||
      reopened.notes.some((n) => Object.hasOwn(n, "content")) ||
      !(await v.read("Note 0.md")).content.endsWith("An edit.")
    )
      throw new Error("Warm index did not reuse all current records");
    const searches = {};
    for (const [name, query, expected] of [
      ["metadata", 'file:"Note 9999"', "Note 9999.md"],
      ["singleBodyMatch", 'content:"An edit."', "Note 0.md"],
      ["manyBodyMatches", 'content:"ordinary prose"', null],
    ]) {
      const start = performance.now();
      const { items, more } = await v.search(query);
      const ms = Math.round(performance.now() - start);
      if (
        expected
          ? more || items.length !== 1 || items[0].path !== expected
          : !more || items.length !== 200
      )
        throw new Error("Unexpected search results for " + query);
      searches[name] = { query, ms, returned: items.length, more };
    }
    const result = {
      notes: count,
      coldOpenMs: Math.round(cold),
      reopenMs: Math.round(reopen),
      coldCache,
      reopenedCache: reopened.indexCache,
      searches,
      saveAndReindexMs: Math.round(save),
      warmSaveSamplesMs: samples,
      warmSaveMedianMs: [...samples].sort((a, b) => a - b)[2],
      indexedNotes: v.state.notes.length,
      resolvedLinks: v.state.notes.reduce(
        (n, v) => n + v.links.filter((l) => l.target).length,
        0,
      ),
      platform: process.platform,
      node: process.version,
      date: new Date().toISOString(),
    };
    console.log(JSON.stringify(result, null, 2));
    await fs.mkdir("test-results", { recursive: true });
    await fs.writeFile(
      "test-results/benchmark.json",
      JSON.stringify(result, null, 2),
    );
  } finally {
    if (v) await v.close();
    if (root.startsWith(os.tmpdir() + path.sep))
      await fs.rm(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
