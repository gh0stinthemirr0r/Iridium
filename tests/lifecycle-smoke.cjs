const { _electron: electron } = require("playwright");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const button = (page, name) => page.getByRole("button", { name, exact: true });
const heading = (page, name) =>
  page.getByRole("heading", { name, exact: true }).waitFor();
const tabs = (page) =>
  page.locator(".tab").evaluateAll((items) => items.map((item) => item.title));

async function openFile(page, name) {
  await page.locator(`.tree-row[title="${name}"]`).click();
  await page.locator(`.tab.active[title="${name}"]`).waitFor();
}

async function append(page, text) {
  await button(page, "Source view").click();
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText(text);
  await page.locator(".save-status.dirty").waitFor();
}

async function withApp(profile, vault, check) {
  const env = { ...process.env, IRIDIUM_USER_DATA: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  // The second launch must use the test profile's recent vault registry.
  if (vault) env.IRIDIUM_VAULT = vault;
  else delete env.IRIDIUM_VAULT;
  const app = await electron.launch({
    args: [path.resolve(__dirname, "..")],
    env,
    timeout: 30000,
  });
  const child = app.process();
  const errors = [];
  let page;
  try {
    page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("crash", () => errors.push("Renderer crashed"));
    await check(page, app);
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

async function main() {
  const temp = path.resolve(os.tmpdir());
  const root = await fs.mkdtemp(path.join(temp, "iridium-lifecycle-"));
  const first = path.join(root, "First");
  const second = path.join(root, "Second");
  const profile = path.join(root, "Profile");
  const originals = {
    "Welcome.md": "# First vault",
    "Revision.md": "Original draft",
    "Discard.md": "Discard this",
    "Recreate.md": "Recover this",
    "Broken.base": "columns: title",
    "Broken.canvas": '{"nodes":[null],"edges":[]}',
  };
  const read = (name) => fs.readFile(path.join(first, name), "utf8");
  try {
    for (const dir of [first, second, profile]) await fs.mkdir(dir);
    for (const [name, text] of Object.entries(originals))
      await fs.writeFile(path.join(first, name), text);
    await fs.writeFile(path.join(second, "Welcome.md"), "# Second vault");
    await fs.writeFile(path.join(second, "Active.md"), "# Restore this tab");

    await withApp(profile, first, async (page, app) => {
      await heading(page, "First vault");
      for (const [name, message] of [
        ["Broken.base", "Invalid collection"],
        ["Broken.canvas", "Invalid canvas"],
      ]) {
        await openFile(page, name);
        await heading(page, message);
        await button(page, "Source view").click();
        assert.equal(
          await page.locator(".cm-content").textContent(),
          originals[name],
        );
        await button(page, "Reading view").click();
        await heading(page, message);
        await page.keyboard.press("Control+w");
        await heading(page, "First vault");
        assert.equal(await read(name), originals[name]);
      }
      console.log("PASS malformed collections and canvases stay repairable");

      await openFile(page, "Revision.md");
      await append(page, " with changes");
      await page.keyboard.press("Control+s");
      await page.locator(".save-status.saved").waitFor();
      assert.equal(await read("Revision.md"), "Original draft with changes");
      await button(page, "Note actions").click();
      await button(page, "Revision history").click();
      await page.locator(".history-body button").first().click();
      assert.equal(
        await page.locator(".history-body pre").textContent(),
        "Original draft",
      );
      await page.keyboard.press("Control+w");
      await button(page, "Restore revision").click();
      await page.locator(".history-dialog").waitFor({ state: "hidden" });
      assert.deepEqual(await tabs(page), ["Welcome.md", "Revision.md"]);
      assert.equal(
        await page.locator(".tab.active").getAttribute("title"),
        "Revision.md",
      );
      await page.keyboard.press("Control+s");
      await page.locator(".save-status.saved").waitFor();
      assert.equal(await read("Revision.md"), originals["Revision.md"]);
      assert.equal(await read("Welcome.md"), originals["Welcome.md"]);
      console.log("PASS revision dialog blocks closing its target tab");

      await append(page, " unsaved");
      await fs.writeFile(
        path.join(first, "Revision.md"),
        "First external change",
      );
      await page.keyboard.press("Control+s");
      await page
        .locator(".conflict-columns")
        .getByText("First external change")
        .waitFor();
      await fs.writeFile(
        path.join(first, "Revision.md"),
        "Newer external change",
      );
      await button(page, "Use disk version").click();
      await page
        .locator(".conflict-columns")
        .getByText("Newer external change")
        .waitFor();
      await button(page, "Use disk version").click();
      await page.locator(".save-status.saved").waitFor();
      assert.equal(
        await page.locator(".cm-content").textContent(),
        "Newer external change",
      );
      assert.equal(await read("Revision.md"), "Newer external change");
      console.log(
        "PASS a second external edit requires review before discarding local edits",
      );

      await button(page, "Note actions").click();
      await button(page, "Rename or move").click();
      const prompt = page.getByRole("textbox", { name: "Rename or move" });
      await prompt.fill("Moved\\Revision.md");
      await button(page, "Continue").click();
      await page.locator('.tab.active[title="Moved/Revision.md"]').waitFor();
      await page
        .locator(".cm-content")
        .getByText("Newer external change")
        .waitFor();
      assert.deepEqual(await tabs(page), ["Welcome.md", "Moved/Revision.md"]);
      await button(page, "Go back").click();
      await page.locator('.tab.active[title="Welcome.md"]').waitFor();
      await button(page, "Go forward").click();
      await page.locator('.tab.active[title="Moved/Revision.md"]').waitFor();
      assert.equal(await read("Moved/Revision.md"), "Newer external change");
      console.log(
        "PASS moved tabs and navigation use the canonical Windows path",
      );

      for (const [name, choice] of [
        ["Discard.md", "Discard edits and close"],
        ["Recreate.md", "Recreate file"],
      ]) {
        await openFile(page, name);
        await append(page, " local edit");
        await fs.unlink(path.join(first, name));
        await page.keyboard.press("Control+s");
        await page.locator(".conflict-dialog").waitFor();
        assert.match(
          await page.locator(".conflict-dialog").innerText(),
          /local edit/,
        );
        await button(page, choice).click();
        await page.locator(".conflict-dialog").waitFor({ state: "hidden" });
        if (name === "Discard.md") {
          await page
            .locator('.tab[title="Discard.md"]')
            .waitFor({ state: "detached" });
          await assert.rejects(read(name), { code: "ENOENT" });
        } else {
          await page.locator(".save-status.saved").waitFor();
          assert.equal(await read(name), originals[name] + " local edit");
        }
      }
      console.log(
        "PASS external deletion supports explicit discard and recreation",
      );

      await openFile(page, "Welcome.md");
      await button(page, "Reading view").click();
      await heading(page, "First vault");
      assert.ok(await button(page, "Go back").isEnabled());
      await app.evaluate(({ dialog }, dir) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [dir],
        });
      }, second);
      await page.locator(".vault-picker").click();
      await heading(page, "Second vault");
      assert.deepEqual(await tabs(page), ["Welcome.md"]);
      assert.ok(await button(page, "Go back").isDisabled());
      assert.ok(await button(page, "Go forward").isDisabled());
      console.log(
        "PASS switching vaults resets navigation and same-path documents",
      );

      // Close immediately, within the normal session persistence debounce.
      await openFile(page, "Active.md");
      await heading(page, "Restore this tab");
    });

    await withApp(profile, null, async (page) => {
      await heading(page, "Restore this tab");
      assert.deepEqual(await tabs(page), ["Welcome.md", "Active.md"]);
      await page.keyboard.press("Control+w");
      await heading(page, "Second vault");
      assert.deepEqual(await tabs(page), ["Welcome.md"]);
    });
    console.log("PASS closing a restored tab loads the previous session tab");
  } finally {
    assert.equal(path.dirname(root), temp);
    assert.ok(path.basename(root).startsWith("iridium-lifecycle-"));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
