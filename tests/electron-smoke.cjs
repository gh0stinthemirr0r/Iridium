const { _electron: electron } = require("playwright");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "iridium-ui-"));
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "iridium-profile-"));
  for (const [p, c] of Object.entries(require("../electron/welcome.cjs"))) {
    await fs.mkdir(path.dirname(path.join(root, p)), { recursive: true });
    await fs.writeFile(path.join(root, p), c);
  }
  await fs.mkdir(path.join(__dirname, "../test-results"), { recursive: true });
  const env = {
    ...process.env,
    IRIDIUM_VAULT: root,
    IRIDIUM_USER_DATA: profile,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    args: [path.join(__dirname, "..")],
    env,
    timeout: 30000,
  });
  app.process().stderr.on("data", (chunk) => process.stderr.write(chunk));
  let page;
  const errors = [];
  try {
    page = await app.firstWindow();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.waitForSelector(".markdown-preview h1", { timeout: 30000 });
    assert.match(
      await page.locator(".markdown-preview h1").textContent(),
      /connected thinking/,
    );
    assert.equal(await page.evaluate(() => typeof require), "undefined");
    console.log("PASS startup and isolated renderer");
    await page.screenshot({ path: "test-results/workspace.png" });
    await page.getByRole("button", { name: "Tasks", exact: true }).click();
    await page.locator(".task-group").first().waitFor();
    assert.equal(await page.locator(".task-row").count(), 8);
    await page.screenshot({ path: "test-results/tasks.png" });
    await page.getByRole("button", { name: "Go back", exact: true }).click();
    await page.waitForSelector(".markdown-preview h1");
    console.log("PASS tasks across the sample vault");
    await page.keyboard.press("Control+n");
    await page
      .getByRole("textbox", { name: "New note", exact: true })
      .fill("UI test");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.locator(".cm-content").waitFor();
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText(
      "An original thought linked to [[Welcome]].\n",
    );
    await page.waitForFunction(() =>
      document
        .querySelector(".save-status")
        ?.textContent?.includes("Saved locally"),
    );
    assert.match(
      await fs.readFile(path.join(root, "UI test.md"), "utf8"),
      /original thought/,
    );
    console.log("PASS create, edit and autosave");
    await page
      .getByRole("button", { name: "Reading view", exact: true })
      .click();
    await page.locator('.markdown-preview a[data-link="Welcome"]').click();
    await page.waitForSelector(".backlink-card");
    assert.match(
      await page
        .locator(".backlink-card")
        .allTextContents()
        .then((x) => x.join(" ")),
      /UI test/,
    );
    console.log("PASS link navigation and backlinks");
    await page
      .getByRole("button", { name: "Search notes", exact: true })
      .click();
    await page
      .getByRole("textbox", { name: "Search notes input" })
      .fill("original thought");
    await page.waitForFunction(
      () => document.querySelectorAll(".search-result").length === 1,
    );
    assert.match(await page.locator(".search-result").textContent(), /UI test/);
    console.log("PASS vault search");
    await page.getByRole("button", { name: "Graph view", exact: true }).click();
    await page.locator(".graph-node").first().waitFor();
    assert.ok((await page.locator(".graph-node").count()) >= 7);
    await page.screenshot({ path: "test-results/graph.png" });
    console.log("PASS graph");
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await page.locator('.tree-row[title="Ideas.canvas"]').click();
    await page
      .getByRole("button", { name: "Reading view", exact: true })
      .click();
    await page.locator(".canvas-card").first().waitFor();
    await page.getByRole("button", { name: "Add card", exact: true }).click();
    assert.equal(await page.locator(".canvas-card").count(), 3);
    await page.screenshot({ path: "test-results/canvas.png" });
    console.log("PASS canvas editing");
    await page.locator('.tree-row[title="Projects.base"]').click();
    await page.locator(".base-view tbody tr").first().waitFor();
    assert.equal(await page.locator(".base-view tbody tr").count(), 1);
    console.log("PASS collection view");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator(".settings-dialog select").selectOption("light");
    await page.waitForFunction(
      () => document.documentElement.dataset.theme === "light",
    );
    await page.screenshot({ path: "test-results/settings-light.png" });
    await page.locator(".settings-dialog select").selectOption("dark");
    await page
      .getByRole("button", { name: "Close settings", exact: true })
      .click();
    console.log("PASS settings and theme");
    await page.keyboard.press("Control+p");
    await page.getByRole("textbox", { name: "Search commands" }).fill("daily");
    await page.keyboard.press("Enter");
    await page.locator(".cm-content").waitFor();
    assert.ok(
      (await fs.readdir(path.join(root, "Daily"))).some((p) =>
        p.endsWith(".md"),
      ),
    );
    console.log("PASS command palette and daily notes");
    await page
      .getByRole("button", { name: "Live preview", exact: true })
      .click();
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText(
      "\n## Heading\n**Bold** [[Welcome]]\n\n> [!tip] Test callout\n> A helpful thought.\n\nMath $x^2$ and ==highlight==.\n\n```mermaid\ngraph LR\n A --> B\n```\n\n![[Welcome]]\n\n---\n\n# Second slide\n",
    );
    await page.waitForFunction(() =>
      document
        .querySelector(".save-status")
        ?.textContent?.includes("Saved locally"),
    );
    await page
      .getByRole("button", { name: "Reading view", exact: true })
      .click();
    await page.locator(".katex").first().waitFor();
    await page
      .locator(".markdown-preview pre svg")
      .first()
      .waitFor({ timeout: 20000 });
    await page.locator(".note-embed").first().waitFor();
    console.log("PASS live preview, math, Mermaid and note embeds");
    const command = async (name) => {
      await page.keyboard.press("Control+p");
      await page.getByRole("textbox", { name: "Search commands" }).fill(name);
      await page.keyboard.press("Enter");
    };
    await command("Present note as slides");
    await page.locator(".slides-overlay").waitFor();
    await page.getByRole("button", { name: "Next slide", exact: true }).click();
    assert.match(
      await page.locator(".slide-sheet").innerText(),
      /Second slide/,
    );
    await page.keyboard.press("Escape");
    await command("Save workspace layout");
    await page
      .getByRole("textbox", { name: "Workspace layout name", exact: true })
      .fill("Test layout");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForFunction(async () =>
      (await window.iridium.init()).vault.settings.workspaces?.some(
        (w) => w.name === "Test layout",
      ),
    );
    console.log("PASS slides and named workspace persistence");
    for (const [ext, label] of [
      ["html", "HTML"],
      ["pdf", "PDF"],
      ["zip", "ZIP"],
    ]) {
      const destination = path.join(profile, "test-export." + ext);
      await app.evaluate(({ dialog }, dest) => {
        dialog.showSaveDialog = async () => ({
          canceled: false,
          filePath: dest,
        });
      }, destination);
      await command(
        ext === "zip"
          ? "Export vault as ZIP"
          : "Export current note as " + label,
      );
      await page.waitForFunction(
        async () => !document.querySelector(".palette"),
      );
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        try {
          const b = await fs.readFile(destination);
          if (b.length > 100) break;
        } catch {}
        await new Promise((r) => setTimeout(r, 100));
      }
      const exported = await fs.readFile(destination);
      if (ext === "pdf")
        assert.equal(exported.subarray(0, 4).toString(), "%PDF");
      if (ext === "zip") assert.equal(exported.subarray(0, 2).toString(), "PK");
      if (ext === "html") assert.match(exported.toString(), /Second slide/);
      console.log("PASS " + label + " export");
    }
    const taskPath = "Follow up.md";
    const body = [
      "---",
      "tags: [planning]",
      "example: |",
      "  - [ ] In YAML",
      "---",
      "# Follow up",
      "",
      "~~~",
      "- [ ] In code",
      "~~~",
      "",
      "![[Reading list]]",
      "",
      "$$",
      "x^2",
      "$$",
      "",
      "- [ ] Actual item",
      "  - [ ] Nested item",
      "",
    ].join("\r\n");
    await page.evaluate(
      ([name, text]) => window.iridium.create(name, text),
      [taskPath, body],
    );
    await page.locator('.tree-row[title="Follow up.md"]').click();
    await page.locator(".note-embed input:disabled").first().waitFor();
    assert.equal(await page.locator(".note-embed input:disabled").count(), 3);
    const checkbox = page.getByRole("checkbox", {
      name: "Actual item",
      exact: true,
    });
    assert.equal(await checkbox.getAttribute("data-task-line"), "18");
    await checkbox.check();
    await page.keyboard.press("Control+s");
    const disk = () => fs.readFile(path.join(root, taskPath), "utf8");
    const edited = body.replace("[ ] Actual", "[x] Actual");
    await page.locator(".save-status.saved, .save-status.error").waitFor();
    if (await page.locator(".save-status.error").count()) {
      const message = await page.locator(".error-banner").allTextContents();
      console.error("Save failed", {
        message,
        wroteEdit: (await disk()) === edited,
        revisions: await page.evaluate(
          async (name) => (await window.iridium.history(name)).length,
          taskPath,
        ),
      });
      throw new Error("Reading view save failed");
    }
    assert.equal(await disk(), edited);
    console.log("PASS reading view edits only the checked source line");

    await command("Open tasks");
    await page
      .getByRole("searchbox", { name: "Filter tasks" })
      .fill("#planning");
    assert.equal(await page.locator(".task-row").count(), 1);
    const nested = page.getByRole("checkbox", {
      name: "Nested item",
      exact: true,
    });
    await nested.click();
    await page.locator(".task-empty").waitFor();
    assert.equal(await disk(), edited.replace("[ ] Nested", "[x] Nested"));
    await page
      .getByRole("button", { name: "Completed 2", exact: true })
      .click();
    assert.ok(await nested.isChecked());
    await nested.click();
    await nested.waitFor({ state: "detached" });
    assert.equal(await disk(), edited);
    await page.evaluate(() =>
      window.iridium.create(
        "Batches.md",
        Array.from({ length: 103 }, (_, i) => "- [ ] Batch item " + i).join(
          "\n",
        ),
      ),
    );
    const filter = page.getByRole("searchbox", { name: "Filter tasks" });
    await filter.fill("batch item");
    await page.getByRole("button", { name: "Open 103", exact: true }).click();
    assert.equal(await page.locator(".task-row").count(), 100);
    await page.getByRole("button", { name: "Show 3 more" }).click();
    assert.equal(await page.locator(".task-row").count(), 103);
    await filter.fill("#planning");
    await page
      .getByRole("button", { name: "Completed 1", exact: true })
      .click();
    await page.locator(".task-row button").click();
    await page
      .locator(".cm-activeLine")
      .filter({ hasText: "Actual item" })
      .waitFor();
    assert.equal(
      await page.locator(".tab.active").getAttribute("title"),
      taskPath,
    );
    assert.ok(
      (await page.evaluate((p) => window.iridium.history(p), taskPath))
        .length >= 3,
    );
    console.log(
      "PASS filtered tasks, complete, reopen, history and jump to source",
    );
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("One more line");
    await page.locator(".save-status.dirty").waitFor();
    assert.deepEqual(errors, []);
    const exited = new Promise((resolve) =>
      app.process().once("exit", resolve),
    );
    await page.evaluate(() => window.iridium.close());
    await exited;
    assert.equal(await disk(), edited + "One more line");
    console.log(
      "PASS close flushes the source edit and preserves Windows line endings",
    );
  } catch (e) {
    if (page) {
      await page
        .screenshot({ path: "test-results/failure.png" })
        .catch(() => {});
      console.error(
        (
          await page
            .locator("body")
            .innerText()
            .catch(() => "")
        ).slice(-4000),
      );
    }
    console.error("Renderer errors", errors);
    throw e;
  } finally {
    await app
      .evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
      )
      .catch(() => {});
    await app.close().catch(() => {});
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
    await fs.rm(profile, { recursive: true, force: true }).catch(() => {});
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
