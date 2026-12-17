// Run after npm run build. Every screenshot uses a disposable, fictional vault.
const { _electron: electron } = require("playwright");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");

const project = path.resolve(__dirname, "..");
const output = path.join(project, "docs", "screenshots");

const notes = {
  "Marsh survey": [
    "We reached the marsh just before sunrise. A ribbon of fog stretched from the footbridge to the far bank.",
    "## First light",
    "We paused at the [[Reed bed]] to record the [[Dawn chorus]]. A [[Great blue heron]] lifted off from the far bank.",
    "## On the trail",
    "A low tide exposed fresh tracks near the [[River bend]]. See the [[Tide log]] for the water level and [[Field sketches]] for our route.",
    "Before we return, review the [[Checklist]] and [[Bird sightings]].",
    "#wetlands #spring",
  ],
  "Bird sightings": [
    "Mornings along the [[River bend]] have been good for spotting kingfishers. The [[Great blue heron]] was back at its usual perch.",
    "## Follow up",
    "- [x] Add the two mallards from the north pool\n- [ ] Compare the heron’s markings with our [[Field sketches]]\n- [ ] Identify the call at the end of the [[Dawn chorus]] recording",
    "#birding",
  ],
  Checklist: [
    "Pack the evening before the next [[Marsh survey]].",
    "- [x] Check low water in the [[Tide log]]\n- [x] Charge the recorder and pack spare batteries\n- [ ] Bring the **long lens** for the far bank",
    "#fieldwork",
  ],
  "Dawn chorus": [
    "The wrens began before the mist had cleared. The first blackbird called from the [[Reed bed]] shortly after sunrise.",
    "Listen again with the [[Bird sightings]] notebook open.",
    "#recordings",
  ],
  "Field sketches": [
    "The willow branches form a dark frame around the pale mudflats. The drawing from our last [[Marsh survey]] needs a few details.",
    "- [ ] Draw the reflection of the willows at the [[River bend]]\n- [ ] Mark the high-water line in blue pencil",
    "#sketchbook",
  ],
  "Great blue heron": [
    "A slow sweep of the wings, then a brief glide above the water. The same bird appears in last week’s [[Bird sightings]].",
    "#birding",
  ],
  "Reed bed": [
    "A narrow channel cuts through the reeds. We counted five wrens here on the last [[Marsh survey]].",
    "#habitat",
  ],
  "River bend": [
    "Follow the boardwalk past the willows. From the last bench, the tracks of a [[Great blue heron]] are visible at low tide.",
    "#habitat",
  ],
  "Tide log": [
    "At first light, the water was a handspan below the footbridge. The mud at the [[River bend]] was still wet.",
    "#tides",
  ],
};

function board() {
  const nodes = [
    {
      id: "survey",
      type: "file",
      file: "Marsh survey.md",
      x: 65,
      y: 285,
      width: 280,
      height: 180,
      color: "#aa9cff",
    },
  ];
  const edges = [];
  const stops = [
    [
      "#70bfae",
      "First light  ·  05:40",
      "Place the recorder by the reeds. Listen for the first wren.",
      "Dawn chorus",
      "listen",
    ],
    [
      "#aa9cff",
      "Footbridge  ·  06:15",
      "Count the birds along the far bank before crossing the bridge.",
      "Bird sightings",
      "count",
    ],
    [
      "#d4ac75",
      "River bend  ·  07:00",
      "Sketch the curve of the channel while the mudflats are still exposed.",
      "Field sketches",
      "draw",
    ],
  ];
  stops.forEach(([color, heading, description, file, label], i) => {
    const y = 46 + i * 239;
    nodes.push(
      {
        id: "stop-" + i,
        type: "text",
        text: heading + "\n\n" + description,
        x: 504,
        y: y - 9,
        width: 332,
        height: 198,
        color,
      },
      {
        id: "note-" + i,
        type: "file",
        file: file + ".md",
        x: 986,
        y,
        width: 280,
        height: 180,
        color,
      },
    );
    edges.push(
      { id: "route-" + i, fromNode: "survey", toNode: "stop-" + i },
      { id: "record-" + i, fromNode: "stop-" + i, toNode: "note-" + i, label },
    );
  });
  return { nodes, edges };
}

async function main() {
  const temp = path.resolve(os.tmpdir());
  const root = await fs.mkdtemp(path.join(temp, "iridium-screenshots-"));
  const vault = path.join(root, "Field journal");
  const profile = path.join(root, "Profile");
  let app;
  try {
    for (const dir of [output, profile, path.join(vault, ".iridium")])
      await fs.mkdir(dir, { recursive: true });
    for (const [title, paragraphs] of Object.entries(notes)) {
      await fs.writeFile(
        path.join(vault, title + ".md"),
        ["# " + title, ...paragraphs].join("\n\n") + "\n",
      );
    }
    await fs.writeFile(
      path.join(vault, "Morning route.canvas"),
      JSON.stringify(board(), null, 2),
    );
    await fs.writeFile(
      path.join(vault, ".iridium", "settings.json"),
      JSON.stringify({ tabs: ["Marsh survey.md"], active: "Marsh survey.md" }),
    );
    const env = {
      ...process.env,
      IRIDIUM_VAULT: vault,
      IRIDIUM_USER_DATA: profile,
    };
    delete env.ELECTRON_RUN_AS_NODE;
    app = await electron.launch({
      args: [project, "--force-device-scale-factor=1"],
      env,
      timeout: 30000,
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const button = (name) => page.getByRole("button", { name, exact: true });
    const capture = async (name) => {
      await page.mouse.move(32, 20);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
      });
      assert.equal(
        await page.locator(".modal-backdrop, .error-banner, .toast").count(),
        0,
      );
      assert.deepEqual(errors, []);
      await page.screenshot({
        path: path.join(output, name + ".png"),
        animations: "disabled",
        caret: "hide",
      });
      console.log("Captured " + name);
    };
    await page.locator(".markdown-preview h1").waitFor();
    await button("Graph view").click();
    await page.locator('.graph-view canvas[data-ready="true"]').waitFor();
    await page.locator('.graph-node[title="Marsh survey.md"]').click();
    await page.locator(".graph-selected").waitFor();
    await capture("graph");

    await button("Tasks").click();
    await page.getByRole("button", { name: /^All 8$/ }).click();
    assert.equal(await page.locator(".task-row").count(), 8);
    await capture("tasks");

    await page.locator('.tree-row[title="Morning route.canvas"]').click();
    await page.locator(".canvas-card").first().waitFor();
    await page.locator('[title="Toggle context panel"]').click();
    await page.locator(".context-panel").waitFor({ state: "hidden" });
    await page.locator(".canvas-card-handle").first().click();
    assert.equal(await page.locator(".canvas-card").count(), 7);
    assert.ok(
      await page
        .locator(".canvas-card textarea")
        .evaluateAll((items) =>
          items.every((item) => item.scrollHeight <= item.clientHeight),
        ),
    );
    await capture("canvas");
  } finally {
    if (app) {
      await app
        .evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().forEach((win) => win.destroy()),
        )
        .catch(() => {});
      await app.close().catch(() => {});
    }
    assert.equal(path.dirname(root), temp);
    assert.ok(path.basename(root).startsWith("iridium-screenshots-"));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
