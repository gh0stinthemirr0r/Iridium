const { _electron: electron } = require("playwright");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const project = path.resolve(__dirname, "..");
const button = (scope, name) =>
  scope.getByRole("button", { name, exact: true });
const panes = (page) => page.locator(".main-pane");
const explorer = (page, file) => page.locator(`.tree-row[title="${file}"]`);
const active = (pane, file) =>
  pane.locator(`.tab.active[title="${file}"]`).waitFor();
const focused = (page, file) =>
  active(page.locator(".main-pane.pane-focused"), file);
const paneCount = (page, count) =>
  page.waitForFunction(
    (n) => document.querySelectorAll(".main-pane").length === n,
    count,
  );

async function launch(profile, vault, check) {
  const env = { ...process.env, IRIDIUM_USER_DATA: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  if (vault) env.IRIDIUM_VAULT = vault;
  else delete env.IRIDIUM_VAULT;
  const app = await electron.launch({ args: [project], env, timeout: 30000 });
  const child = app.process();
  const errors = [];
  let page;
  try {
    page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("crash", () => errors.push("Renderer crashed"));
    await check(page);
    const [[code]] = await Promise.all([
      once(child, "exit", { signal: AbortSignal.timeout(20000) }),
      page.evaluate(() => window.iridium.close()),
    ]);
    assert.equal(code, 0);
    assert.deepEqual(errors, []);
  } catch (error) {
    if (page && !page.isClosed())
      console.error(
        await page
          .locator("body")
          .innerText()
          .catch(() => ""),
      );
    console.error("Renderer errors", errors);
    throw error;
  } finally {
    if (child.exitCode === null && child.signalCode === null)
      await app
        .evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
        )
        .catch(() => {});
    await app.close().catch(() => {});
  }
}

async function append(page, pane, text) {
  await button(pane, "Source view").click();
  await pane.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText(text);
  await pane
    .locator(".cm-content")
    .getByText(text.trim(), { exact: true })
    .waitFor();
}

async function command(page, name) {
  await page.keyboard.press("Control+p");
  const input = page.getByRole("textbox", { name: "Search commands" });
  await input.fill(name);
  await input.press("Enter");
}

async function confirm(page, title, value) {
  const input = page.getByRole("textbox", { name: title, exact: true });
  if (value !== undefined) await input.fill(value);
  await input.press("Enter");
  await page.waitForFunction(() => !document.querySelector(".modal-backdrop"));
}

// Compare the rendered workspace, independently of how it is serialized.
function layout(page) {
  return page.evaluate(() => ({
    leaves: [...document.querySelectorAll(".main-pane")].map((pane) => ({
      tabs: [...pane.querySelectorAll(".tab")].map((tab) => tab.title),
      active: pane.querySelector(".tab.active")?.title,
      focused: pane.classList.contains("pane-focused"),
      mode: pane.querySelector(".mode-switch .active")?.title,
    })),
    ratios: [...document.querySelectorAll('[role="separator"]')].map((bar) =>
      bar.getAttribute("aria-valuenow"),
    ),
  }));
}

async function main() {
  const temp = path.resolve(os.tmpdir());
  const root = await fs.mkdtemp(path.join(temp, "iridium-panes-"));
  const vault = path.join(root, "Field journal");
  const profile = path.join(root, "Profile");
  const read = (file) => fs.readFile(path.join(vault, file), "utf8");
  const welcome =
    "# At the water’s edge\n\nWe reached the marsh just before sunrise. A ribbon of fog stretched from the bridge to the far bank.\n\n## First light\n\nThe tide was low enough to see tiny tracks in the mud.\n\n> Listen for the first call before looking for the bird.\n\n## On the trail\n\nWe followed the boardwalk past the willows.";
  const notes =
    "# Bird sightings\n\n- Great blue heron at the bend\n- Kingfisher above the footbridge\n- Two mallards in the reeds";
  const checklist =
    "# Next visit\n\n- [x] Check the tide tables\n- [ ] Bring a longer lens\n- [ ] Sketch the nesting sites";
  const shared = "\n\nA heron lifted off from the far bank.";
  const firstEdit = "\n\nWe left at noon.";
  const secondEdit = "\n\nOne osprey above the willows.";
  const moved = "Marsh/Daybreak.md";
  let session;
  try {
    for (const dir of [vault, profile, path.join(project, "test-results")])
      await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(vault, "Welcome.md"), welcome);
    await fs.writeFile(path.join(vault, "Sightings.md"), notes);
    await fs.writeFile(path.join(vault, "Checklist.md"), checklist);

    await launch(profile, vault, async (page) => {
      const left = panes(page).nth(0),
        top = panes(page).nth(1),
        bottom = panes(page).nth(2);
      await left.locator(".markdown-preview h1").waitFor();
      await button(left, "Split right").click();
      await paneCount(page, 2);
      await focused(page, "Welcome.md");
      await active(top, "Welcome.md");
      assert.ok(
        await top.evaluate((e) => e.classList.contains("pane-focused")),
      );
      await append(page, top, shared);
      await left
        .locator(".markdown-preview")
        .getByText(shared.trim())
        .waitFor();
      await page.keyboard.press("Control+s");
      await page.locator(".save-status.saved").waitFor();
      assert.equal(await read("Welcome.md"), welcome + shared);
      console.log("PASS independent view modes share edits and save one file");

      // Delete near the beginning, then append from the other editor.
      // Undoing the first edit must restore it at the original offset.
      await button(left, "Source view").click();
      await left.locator(".cm-content").click();
      await page.keyboard.press("Control+Home");
      await page.keyboard.press("Delete");
      await page.keyboard.press("F6");
      await top.locator(".cm-content:focus").waitFor();
      await page.keyboard.press("Control+End");
      await page.keyboard.insertText("!");
      await page.keyboard.press("Shift+F6");
      await left.locator(".cm-content:focus").waitFor();
      await page.keyboard.press("Control+z");
      const lines = (pane) =>
        pane
          .locator(".cm-line")
          .evaluateAll((rows) => rows.map((row) => row.textContent).join("\n"));
      assert.equal(await lines(left), welcome + shared + "!");
      assert.equal(await lines(top), welcome + shared + "!");
      await page.keyboard.press("F6");
      await page.keyboard.press("Control+z");
      assert.equal(await lines(top), welcome + shared);
      await button(left, "Reading view").click();
      await page.keyboard.press("Control+s");
      await page.locator(".save-status.saved").waitFor();
      console.log("PASS independent undo, caret mapping and F6 pane focus");

      const divider = page.getByRole("separator");
      const width = (await left.boundingBox()).width;
      const before = Number(await divider.getAttribute("aria-valuenow"));
      await divider.press("ArrowLeft");
      await page.waitForFunction(
        (w) =>
          document.querySelector(".main-pane").getBoundingClientRect().width <
          w,
        width,
      );
      const after = Number(await divider.getAttribute("aria-valuenow"));
      assert.ok(after > 0 && after < before);
      await top.locator(".cm-content").click();
      await explorer(page, "Sightings.md").click();
      await focused(page, "Sightings.md");
      await active(left, "Welcome.md");
      await button(top, "Go back").click();
      await active(top, "Welcome.md");
      await button(top, "Go forward").click();
      await active(top, "Sightings.md");
      await button(top, "Source view").click();
      await button(top, "Split down").click();
      await paneCount(page, 3);
      await active(bottom, "Sightings.md");
      await explorer(page, "Checklist.md").click();
      await active(bottom, "Checklist.md");
      await button(bottom, "Reading view").click();
      await bottom.locator(".markdown-preview h1").waitFor();
      await top
        .locator(".cm-content")
        .getByText("Great blue heron", { exact: false })
        .waitFor();
      const [a, b, c] = await Promise.all([
        left.boundingBox(),
        top.boundingBox(),
        bottom.boundingBox(),
      ]);
      assert.ok(a.x < b.x && b.x === c.x && b.y < c.y);
      await page.mouse.move(20, 20);
      await page.screenshot({
        path: path.join(project, "test-results/panes.png"),
      });
      console.log(
        "PASS keyboard resizing, independent navigation and nested splits",
      );

      const saved = await layout(page);
      assert.deepEqual(
        saved.leaves.map((leaf) => leaf.focused),
        [false, false, true],
      );
      assert.equal(saved.ratios.length, 2);
      await command(page, "Save workspace layout");
      await confirm(page, "Workspace layout name", "Fieldwork");
      await page.waitForFunction(async () =>
        (await window.iridium.init()).vault.settings.workspaces.some(
          (w) => w.name === "Fieldwork",
        ),
      );
      await button(bottom, "Close pane").click();
      await paneCount(page, 2);
      const merged = (await layout(page)).leaves[1].tabs;
      assert.deepEqual(merged.slice().sort(), [
        "Checklist.md",
        "Sightings.md",
        "Welcome.md",
      ]);
      await command(page, "Restore workspace layout");
      await confirm(page, "Restore workspace layout", "Fieldwork");
      await paneCount(page, 3);
      assert.deepEqual(await layout(page), saved);
      console.log(
        "PASS pane merge keeps tabs and named restore reinstates the layout",
      );

      await explorer(page, "Welcome.md").click({ button: "right" });
      await button(page, "Rename or move").click();
      await confirm(page, "Rename or move", "Marsh\\Daybreak.md");
      await active(left, moved);
      assert.equal(await page.locator('.tab[title="Welcome.md"]').count(), 0);
      await top.locator(`.tab[title="${moved}"]`).waitFor();
      assert.equal(await read(moved), welcome + shared);
      const revisions = await page.evaluate(
        (file) => window.iridium.history(file),
        moved,
      );
      assert.ok(revisions.some((r) => r.content === welcome));
      await command(page, "Restore workspace layout");
      await confirm(page, "Restore workspace layout", "Fieldwork");
      await active(left, moved);
      await top.locator(`.tab[title="${moved}"]`).waitFor();
      console.log(
        "PASS renamed tabs follow the note in live and saved layouts with history intact",
      );

      // Close without waiting for either debounce to save or persist the new focus.
      await append(page, left, firstEdit);
      await append(page, top, secondEdit);
      session = await layout(page);
    });
    assert.equal(await read(moved), welcome + shared + firstEdit);
    assert.equal(await read("Sightings.md"), notes + secondEdit);

    await launch(profile, null, async (page) => {
      await paneCount(page, 3);
      await focused(page, "Sightings.md");
      assert.deepEqual(await layout(page), session);
      await panes(page)
        .nth(0)
        .locator(".cm-content")
        .getByText(firstEdit.trim())
        .waitFor();
      await panes(page)
        .nth(1)
        .locator(".cm-content")
        .getByText(secondEdit.trim())
        .waitFor();
      assert.equal(await page.locator('.tab[title="Sightings.md"]').count(), 2);
      console.log(
        "PASS app restart preserves pane geometry, focus, modes and both edits",
      );

      await explorer(page, "Sightings.md").click({ button: "right" });
      await button(page, "Move to trash").click();
      await confirm(page, "Move to trash");
      assert.equal(await page.locator('.tab[title="Sightings.md"]').count(), 0);
      await assert.rejects(read("Sightings.md"), { code: "ENOENT" });
      await active(panes(page).nth(0), moved);
      await active(panes(page).nth(2), "Checklist.md");
      await command(page, "Open recoverable trash");
      await button(page.locator(".trash-list"), "Restore").click();
      await explorer(page, "Sightings.md").waitFor();
      await page.getByText("Your trash is empty.").waitFor();
      await page.keyboard.press("Escape");
      assert.equal(await read("Sightings.md"), notes + secondEdit);
      assert.equal(await read("Checklist.md"), checklist);
      assert.equal(await read(moved), welcome + shared + firstEdit);
      console.log(
        "PASS trash removes all affected tabs and restores the exact file",
      );
      const left = panes(page).nth(0),
        top = panes(page).nth(1),
        bottom = panes(page).nth(2);
      await bottom
        .locator('.tab[title="Checklist.md"]')
        .dragTo(left.locator(".cm-content"));
      await active(left, "Checklist.md");
      assert.equal(await bottom.locator(".tab").count(), 0);
      assert.equal(await read(moved), welcome + shared + firstEdit);
      await command(page, "Rebuild vault index");
      await page.getByText("Rebuilt the index for 3 notes").waitFor();
      const { vault: state } = await page.evaluate(() => window.iridium.init());
      assert.equal(state.indexCache.parsed, 3);
      assert.equal(state.indexCache.diskHits, 0);
      console.log("PASS tab drag onto an editor and forced index rebuild");

      // Both edits must still be pending when the files change on disk.
      await append(page, left, "\n\nLocal checklist");
      await append(page, top, "\n\nLocal journal");
      await Promise.all([
        fs.writeFile(path.join(vault, "Checklist.md"), "External checklist"),
        fs.writeFile(path.join(vault, moved), "External journal"),
      ]);
      const dialog = page.locator(".conflict-dialog");
      await dialog.getByText("External checklist", { exact: true }).waitFor();
      await dialog.getByText("Local checklist", { exact: false }).waitFor();
      // Wait for the second autosave before resolving the first conflict.
      await page.locator(".save-status.error").waitFor();
      await button(dialog, "Use disk version").click();
      await dialog.getByText("External journal", { exact: true }).waitFor();
      await button(dialog, "Save my version").click();
      await page.locator(".save-status.saved").waitFor();
      assert.equal(await read("Checklist.md"), "External checklist");
      assert.equal(
        await read(moved),
        welcome + shared + firstEdit + "\n\nLocal journal",
      );
      console.log("PASS two pending conflicts can be resolved separately");

      const scratch = "\n\nTemporary line";
      await append(page, top, scratch);
      await page.keyboard.press("Control+Shift+Backslash");
      await paneCount(page, 4);
      await active(panes(page).nth(2), moved);
      await button(panes(page).nth(2), "Close pane").click();
      await paneCount(page, 3);
      await top.locator(".cm-content").focus();
      await page.keyboard.press("Control+z");
      await top
        .locator(".cm-content")
        .getByText(scratch.trim())
        .waitFor({ state: "hidden" });
      await page.keyboard.press("Control+s");
      await page.locator(".save-status.saved").waitFor();
      assert.equal(
        await read(moved),
        welcome + shared + firstEdit + "\n\nLocal journal",
      );
      console.log(
        "PASS splitting and merging preserve the original editor undo stack",
      );
    });
  } finally {
    assert.equal(path.dirname(root), temp);
    assert.ok(path.basename(root).startsWith("iridium-panes-"));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
