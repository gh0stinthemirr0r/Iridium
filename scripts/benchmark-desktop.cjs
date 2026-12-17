// Run after npm run build. Pass --packaged for release/win-unpacked.
const { _electron: electron } = require("playwright");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");

const project = path.resolve(__dirname, "..");
const count = 4000;
const title = (i) =>
  i === 0 ? "Welcome" : "Journal " + String(i).padStart(4, "0");
const packaged = process.argv.includes("--packaged");

// Deterministic, distinct 8 KiB bodies prevent V8 deduplication. A ring of
// links gives an exact expected count independent of indexing order.
function note(i) {
  let body =
    "# " +
    title(i) +
    "\n\nSee [[" +
    title((i + 1) % count) +
    "]]\n\n- [ ] Inspect station " +
    i +
    "\n\n";
  let seed = i + 1;
  function next(limit) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * limit);
  }
  const birds = [
    "osprey",
    "robin",
    "heron",
    "hawk",
    "swift",
    "raven",
    "kingfisher",
  ];
  const places = [
    "marsh",
    "lagoon",
    "meadow",
    "lake",
    "pines",
    "bay",
    "ridge",
    "dunes",
  ];
  while (body.length < 8192) {
    body +=
      "At station " +
      i +
      ", the " +
      birds[next(birds.length)] +
      " crossed the " +
      places[next(places.length)] +
      " at a distance of " +
      next(1000) +
      " metres. Observation " +
      next(1e6) +
      ".\n\n";
  }
  return body;
}

async function createFixture(vault) {
  let bytes = 0;
  for (let batch = 0; batch < count; batch += 50) {
    await Promise.all(
      Array.from({ length: Math.min(50, count - batch) }, (_, j) => {
        const i = batch + j,
          text = note(i);
        bytes += Buffer.byteLength(text);
        return fs.writeFile(path.join(vault, title(i) + ".md"), text);
      }),
    );
  }
  return bytes;
}

async function heap(app) {
  return app.evaluate(async ({ BrowserWindow }) => {
    const client = BrowserWindow.getAllWindows()[0].webContents.debugger;
    client.attach("1.3");
    try {
      await client.sendCommand("HeapProfiler.collectGarbage");
      const result = await client.sendCommand("Runtime.getHeapUsage");
      return result.usedSize;
    } finally {
      client.detach();
    }
  });
}

async function benchmark(app, started) {
  const render = (fn, arg = null) =>
    app.evaluate(
      ({ BrowserWindow }, source) =>
        BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(source),
      "(" + fn.toString() + ")(" + JSON.stringify(arg) + ")",
    );
  const deadline = performance.now() + 60000;
  while (true) {
    if (performance.now() > deadline)
      throw new Error("Timed out waiting for the initial note");
    const ready = await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0]?.webContents;
      return wc?.getURL().startsWith("file:") && !wc.isLoading();
    });
    if (
      ready &&
      (await render(
        () =>
          document.querySelector(".markdown-preview h1")?.textContent ===
          "Welcome",
      ))
    )
      break;
    await delay(50);
  }
  const startupMs = Math.round(performance.now() - started);
  // Sample retained heap before asking for a second snapshot for byte counts.
  const noteHeapBytes = await heap(app);
  const graph = await render(async (total) => {
    const start = performance.now();
    document.querySelector('button[aria-label="Graph view"]').click();
    const frame = () =>
      new Promise((resolve) => requestAnimationFrame(resolve));
    // Wait for either the original SVG or a completed canvas redraw, then
    // two frames. This is a UI readiness proxy, not a display latency trace.
    while (true) {
      await frame();
      const root = document.querySelector(".graph-view");
      if (
        root?.querySelector("canvas[data-ready=true]") &&
        Number(root.dataset.count) === total
      )
        break;
      if (
        root?.querySelector("svg.graph-svg") &&
        root.querySelectorAll(".graph-node").length === total
      )
        break;
      if (performance.now() - start > 30000)
        throw new Error("Graph did not finish");
    }
    await frame();
    await frame();
    const root = document.querySelector(".graph-view");
    return {
      openMs: Math.round(performance.now() - start),
      descendants: root.querySelectorAll("*").length,
      renderer: root.querySelector("canvas") ? "canvas" : "svg",
      viewport: [innerWidth, innerHeight],
      devicePixelRatio,
    };
  }, count);
  graph.heapBytes = await heap(app);
  const info = await render(async () => {
    const { version, vault } = await window.iridium.init();
    const encoder = new TextEncoder();
    return {
      version,
      notes: vault.notes.length,
      links: vault.notes.reduce(
        (num, n) => num + n.links.filter((l) => l.target).length,
        0,
      ),
      tasks: vault.notes.reduce((num, n) => num + n.tasks.length, 0),
      snapshotJsonBytes: encoder.encode(JSON.stringify(vault)).length,
      noteTextBytes: vault.notes.reduce(
        (num, n) => num + encoder.encode(n.content ?? "").length,
        0,
      ),
    };
  });
  assert.equal(info.notes, count);
  assert.equal(info.links, count);
  assert.equal(info.tasks, count);
  const dir = path.join(project, "test-results");
  await fs.mkdir(dir, { recursive: true });
  const prefix = path.join(
    dir,
    "desktop-" + info.version.replaceAll(".", "") + (packaged ? "" : "-dev"),
  );
  const screenshot = await app.evaluate(async ({ BrowserWindow }) =>
    (await BrowserWindow.getAllWindows()[0].webContents.capturePage())
      .toPNG()
      .toString("base64"),
  );
  await fs.writeFile(prefix + ".png", Buffer.from(screenshot, "base64"));
  graph.filterMs = await render(
    async (query) => {
      const input = document.querySelector('input[aria-label="Filter graph"]');
      const frame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      const start = performance.now();
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(input, query);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      while (true) {
        await frame();
        const root = document.querySelector(".graph-view");
        if (
          root.dataset.count === "1" ||
          root.querySelectorAll(".graph-node").length === 1
        )
          break;
        if (performance.now() - start > 15000)
          throw new Error("Filter did not return one result");
      }
      await frame();
      await frame();
      return Math.round(performance.now() - start);
    },
    title(count - 1),
  );
  return { prefix, result: { ...info, startupMs, noteHeapBytes, graph } };
}

async function main() {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "iridium-desktop-bench-"),
  );
  const profile = path.join(root, "profile"),
    vault = path.join(root, "journal");
  let app;
  try {
    await fs.mkdir(profile);
    await fs.mkdir(vault);
    const sourceBytes = await createFixture(vault);
    const env = {
      ...process.env,
      IRIDIUM_USER_DATA: profile,
      IRIDIUM_VAULT: vault,
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const started = performance.now();
    app = await electron.launch({
      ...(packaged
        ? {
            executablePath: path.join(
              project,
              "release/win-unpacked/Iridium.exe",
            ),
            args: [],
          }
        : { args: [project] }),
      env,
      timeout: 60000,
    });
    const { prefix, result } = await benchmark(app, started);
    const output = JSON.stringify(
      {
        ...result,
        sourceBytes,
        packaged,
        platform: process.platform,
        node: process.version,
        date: new Date().toISOString(),
      },
      null,
      2,
    );
    await fs.writeFile(prefix + ".json", output + "\n");
    console.log(output);
  } finally {
    if (app) {
      await app
        .evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
        )
        .catch(() => {});
      await app.close().catch(() => {});
    }
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("iridium-desktop-bench-"));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
