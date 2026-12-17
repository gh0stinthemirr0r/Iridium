const { _electron: electron } = require("playwright");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");

async function main() {
  const temp = path.resolve(os.tmpdir());
  const root = await fs.mkdtemp(path.join(temp, "iridium-graph-"));
  const vault = path.join(root, "Observatory"),
    profile = path.join(root, "profile");
  let app;
  try {
    await fs.mkdir(vault);
    await fs.mkdir(profile);
    const name = (index) => "Station " + String(index % 420).padStart(3, "0");
    for (let i = 0; i < 420; i += 30) {
      await Promise.all(
        Array.from({ length: 30 }, (_, j) => {
          const index = i + j;
          const links = Array.from(
            { length: 8 },
            (_, k) => "[[" + name(index + k + 1) + "]]",
          ).join(" ");
          const body =
            "# " +
            name(index) +
            "\n\n" +
            links +
            "\n\n" +
            (index === 419
              ? "Twilight observations #dusk"
              : "Notes from the field");
          return fs.writeFile(path.join(vault, name(index) + ".md"), body);
        }),
      );
    }
    await fs.writeFile(
      path.join(vault, "Welcome.md"),
      "# Orientation\n\nNo connections",
    );
    const env = {
      ...process.env,
      IRIDIUM_VAULT: vault,
      IRIDIUM_USER_DATA: profile,
    };
    delete env.ELECTRON_RUN_AS_NODE;
    app = await electron.launch({
      args: [path.resolve(__dirname, "..")],
      env,
      timeout: 45000,
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const button = (name) => page.getByRole("button", { name, exact: true });
    const heading = page.locator(".markdown-preview h1");
    await heading.waitFor();
    await button("Graph view").click();
    const graph = page.locator(".graph-view");
    const canvas = graph.locator("canvas[data-ready=true]");
    await canvas.waitFor();
    assert.equal(await graph.getAttribute("data-count"), "421");
    assert.ok((await graph.locator("*").count()) < 80);
    assert.match(await graph.innerText(), /sampled view/);
    const rect = await canvas.boundingBox();
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
    const selected = graph.locator(".graph-selected");
    await selected.waitFor();
    assert.match(await selected.innerText(), /16 linked/);
    const zoom = graph.locator(".floating-tools span");
    await page.mouse.wheel(0, -140);
    await page.waitForFunction(
      () =>
        document.querySelector(".graph-view .floating-tools span")
          .textContent !== "100%",
    );
    await graph.locator('[title="Reset graph"]').click();
    assert.equal(await zoom.textContent(), "100%");
    console.log(
      "PASS dense graph uses bounded elements, exact selection and pointer zoom",
    );

    const input = page.getByRole("searchbox", { name: "Filter graph" });
    await input.fill("#dusk");
    await graph.locator(".graph-node").waitFor();
    assert.equal(await graph.getAttribute("data-count"), "1");
    await input.press("ArrowDown");
    await selected.waitFor();
    await input.press("Enter");
    await heading.waitFor();
    assert.equal(await heading.textContent(), "Station 419");
    await button("Go back").click();
    await canvas.waitFor();
    await button("Isolated").click();
    await page.locator(".context-panel .backlink-card").click();
    await heading.waitFor();
    assert.equal(await heading.textContent(), "Orientation");
    console.log(
      "PASS tag filter, keyboard opening, navigation and isolated-note discovery",
    );

    await button("Search notes").click();
    const query = page.getByRole("textbox", { name: "Search notes input" });
    await query.fill("content:field");
    await page.getByText("200+ NOTES", { exact: true }).waitFor();
    await query.fill('content:"Twilight observations"');
    const match = page.locator(".search-result");
    await match.filter({ hasText: "Twilight observations" }).waitFor();
    assert.equal(await match.count(), 1);
    await match.click();
    await page
      .locator(".markdown-preview")
      .getByText(/Twilight observations/)
      .waitFor();
    const file = path.join(vault, "Station 419.md");
    await fs.writeFile(file, "# After sunset\n\nMoonlight observations");
    await page.getByText("0 NOTES", { exact: true }).waitFor();
    await page.locator(".markdown-preview").getByText("After sunset").waitFor();
    await query.fill("content:moonlight");
    await match.filter({ hasText: "Moonlight observations" }).waitFor();
    console.log(
      "PASS search truncation, exact snippets and live external edit refresh",
    );
    await page.evaluate(() =>
      window.iridium.create(
        "Fieldbook.md",
        "# Fieldbook\n\nSunset entry ![[Station 419]]",
      ),
    );
    const card = page.locator('.backlink-card[title="Fieldbook.md"]');
    await card.hover();
    await card.locator("small").filter({ hasText: "Sunset entry" }).waitFor();
    await button("Split right").click();
    await card.click();
    const left = page.locator(".main-pane").nth(0),
      right = page.locator(".main-pane").nth(1);
    await right
      .locator(".note-embed")
      .getByText("Moonlight observations")
      .waitFor();
    await left
      .getByRole("button", { name: "Source view", exact: true })
      .click();
    await left.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("\n\nAn owl at midnight.");
    await right
      .locator(".note-embed")
      .getByText("An owl at midnight.")
      .waitFor();
    await page.keyboard.press("Control+s");
    await page.locator(".save-status.saved").waitFor();
    assert.equal(
      await fs.readFile(file, "utf8"),
      "# After sunset\n\nMoonlight observations\n\nAn owl at midnight.",
    );
    await left.getByRole("button", { name: "Close pane", exact: true }).click();
    await page
      .locator(".note-embed")
      .getByText("An owl at midnight.")
      .waitFor();
    console.log(
      "PASS focused backlink excerpts and shared embeds survive closing the source pane",
    );
    assert.deepEqual(errors, []);
  } finally {
    if (app) {
      await app
        .evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
        )
        .catch(() => {});
      await app.close().catch(() => {});
    }
    assert.equal(path.dirname(root), temp);
    assert.ok(path.basename(root).startsWith("iridium-graph-"));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
