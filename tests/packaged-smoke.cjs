const { _electron: electron } = require("playwright");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
(async () => {
  await fs.mkdir("test-results", { recursive: true });
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "iridium-release-vault-"),
  );
  const profile = await fs.mkdtemp(
    path.join(os.tmpdir(), "iridium-release-profile-"),
  );
  for (const [p, t] of Object.entries(require("../electron/welcome.cjs"))) {
    await fs.mkdir(path.dirname(path.join(root, p)), { recursive: true });
    await fs.writeFile(path.join(root, p), t);
  }
  const env = {
    ...process.env,
    IRIDIUM_VAULT: root,
    IRIDIUM_USER_DATA: profile,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    executablePath:
      process.env.IRIDIUM_TEST_EXE ||
      path.resolve("release/win-unpacked/Iridium.exe"),
    args: [],
    env,
    timeout: 30000,
  });
  const render = (expression) =>
    app.evaluate(
      ({ BrowserWindow }, expression) =>
        BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(
          expression,
        ),
      expression,
    );
  try {
    await app.evaluate(async ({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents;
      if (!wc.getURL() || wc.isLoading())
        await new Promise((r) => wc.once("did-finish-load", r));
    });
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (await render('!!document.querySelector(".markdown-preview h1")'))
        break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.match(
      await render(
        'document.querySelector(".markdown-preview h1").textContent',
      ),
      /connected thinking/,
    );
    assert.equal(await render("typeof require"), "undefined");
    const snapshot = await render("window.iridium.init()");
    assert.equal(snapshot.version, require("../package.json").version);
    assert.equal(snapshot.vault.notes.length, 7);
    assert.ok(
      snapshot.vault.notes.every((note) => !Object.hasOwn(note, "content")),
    );
    console.log(
      "PASS packaged startup, renderer isolation and ASAR worker indexing",
    );
    const countPanes = async (expected) => {
      const limit = Date.now() + 5000;
      while (Date.now() < limit) {
        if (
          (await render('document.querySelectorAll(".main-pane").length')) ===
          expected
        )
          return;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error("Expected " + expected + " workspace panes");
    };
    await render(
      'document.querySelector("button[aria-label=\\"Split right\\"]").click()',
    );
    await countPanes(2);
    await render(
      'document.querySelector(".pane-focused button[aria-label=\\"Close pane\\"]").click()',
    );
    await countPanes(1);
    console.log("PASS packaged workspace split and merge");
    await render(
      'document.querySelector("button[aria-label=\\"Tasks\\"]").click()',
    );
    const waitForRows = async (expected) => {
      const limit = Date.now() + 10000;
      while (Date.now() < limit) {
        if (
          (await render('document.querySelectorAll(".task-row").length')) ===
          expected
        )
          return;
        await new Promise((r) => setTimeout(r, 75));
      }
      throw new Error("Expected " + expected + " open tasks");
    };
    await waitForRows(8);
    await render('document.querySelector(".task-row input").click()');
    await waitForRows(7);
    assert.match(
      await fs.readFile(
        path.join(root, "Projects/A better workspace.md"),
        "utf8",
      ),
      /- \[x\] Sketch the first-run experience/,
    );
    console.log("PASS packaged task completion and incremental index update");
    await render(
      'window.iridium.create("Release test.md", "# Release test\\n[[Welcome]]", false)',
    );
    const saved = await render(
      '(async()=>{const f=await window.iridium.read("Release test.md");return await window.iridium.save({path:f.path,content:f.content+"\\nSaved from packaged app",expectedHash:f.hash});})()',
    );
    assert.ok(saved.hash);
    const found = await render(
      "window.iridium.search('content:\"Saved from packaged app\"')",
    );
    assert.deepEqual(
      found.items.map((item) => item.path),
      ["Release test.md"],
    );
    console.log("PASS packaged metadata snapshots and on-demand body search");
    assert.match(
      await fs.readFile(path.join(root, "Release test.md"), "utf8"),
      /Saved from packaged app/,
    );
    await render('window.iridium.rename("Release test.md","Renamed.md",true)');
    const history = () => render('window.iridium.history("Renamed.md")');
    const original = await history();
    assert.ok(
      original.some((entry) => entry.content === "# Release test\n[[Welcome]]"),
    );
    assert.match(
      await fs.readFile(path.join(root, "Renamed.md"), "utf8"),
      /Release test/,
    );
    await render('window.iridium.remove("Renamed.md")');
    const trash = await render("window.iridium.trash()");
    assert.ok(trash.length);
    await render(
      "window.iridium.restoreTrash(" + JSON.stringify(trash[0].id) + ")",
    );
    assert.ok(await fs.stat(path.join(root, "Renamed.md")));
    assert.deepEqual(await history(), original);
    console.log(
      "PASS packaged create, save, rename, trash and restore with revisions",
    );
    assert.deepEqual(await render("window.iridium.rebuildIndex()"), {
      notes: 8,
      available: true,
    });
    const rebuilt = (await render("window.iridium.init()")).vault.indexCache;
    assert.equal(rebuilt.parsed, 8);
    assert.equal(rebuilt.diskHits, 0);
    console.log("PASS packaged index rebuild");
    await render(
      'document.querySelector("button[aria-label=\\"Graph view\\"]").click()',
    );
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(
      await render('document.querySelectorAll(".graph-node").length>=7'),
    );
    assert.ok(
      await render(
        '!!document.querySelector(".graph-view canvas[data-ready=true]")',
      ),
    );
    const png = await app.evaluate(async ({ BrowserWindow }) => {
      const image =
        await BrowserWindow.getAllWindows()[0].webContents.capturePage();
      return image.toPNG().toString("base64");
    });
    await fs.writeFile(
      "test-results/packaged-graph.png",
      Buffer.from(png, "base64"),
    );
    console.log("PASS packaged graph rendering and screenshot capture");
    for (const ext of ["html", "pdf", "zip"]) {
      const dest = path.join(profile, "release-export." + ext);
      await app.evaluate(({ dialog }, dest) => {
        dialog.showSaveDialog = async () => ({
          canceled: false,
          filePath: dest,
        });
      }, dest);
      const fn =
        ext === "zip"
          ? "exportVault()"
          : (ext === "pdf" ? "exportPdf" : "exportNote") +
            '({title:"Release",html:"<h1>Release export</h1><p>Verified.</p>"})';
      await render("window.iridium." + fn);
      const b = await fs.readFile(dest);
      assert.ok(b.length > 100);
      if (ext === "pdf") assert.equal(b.subarray(0, 4).toString(), "%PDF");
      if (ext === "zip") assert.equal(b.subarray(0, 2).toString(), "PK");
      console.log("PASS packaged " + ext.toUpperCase() + " export");
    }
  } finally {
    await app
      .evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
      )
      .catch(() => {});
    await app.close().catch(() => {});
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(profile, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
