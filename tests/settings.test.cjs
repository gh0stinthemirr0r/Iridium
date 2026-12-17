const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { settingsFrom } = require("../electron/settings.cjs");
const { VaultService, hash } = require("../electron/vault.cjs");

test("invalid settings and patches preserve defaults and existing preferences", () => {
  const defaults = settingsFrom();
  const current = settingsFrom({
    theme: "light",
    accent: "#123abc",
    fontSize: 19,
    spellcheck: false,
    autoUpdateLinks: false,
    lineNumbers: true,
    sidebarWidth: 315,
    dailyFolder: "",
    attachmentFolder: "Media",
    templateFolder: "Notes/Templates",
    bookmarks: ["A.md"],
    tabs: ["A.md", "@tasks"],
    active: "A.md",
    workspaces: [{ name: "Today", tabs: ["@tasks"], active: "@tasks" }],
    future: { version: 3 },
  });
  for (const value of [null, 42, [], "invalid", false]) {
    assert.deepEqual(settingsFrom(value), defaults);
    assert.deepEqual(settingsFrom(value, current), current);
  }
  assert.deepEqual(
    settingsFrom(
      {
        theme: "bright",
        accent: "url(unwanted)",
        fontSize: 800,
        spellcheck: 0,
        autoUpdateLinks: "false",
        lineNumbers: null,
        sidebarWidth: -1,
        dailyFolder: "../outside",
        attachmentFolder: ".iridium",
        templateFolder: 2,
        bookmarks: [3],
        tabs: null,
        active: {},
        workspaces: [null],
        plugins: "yes",
        future: "unrecognized patch",
      },
      current,
    ),
    current,
  );
  const cleared = settingsFrom({ bookmarks: [], active: null }, current);
  assert.deepEqual(cleared.bookmarks, []);
  assert.equal(cleared.active, null);
  assert.deepEqual(cleared.future, { version: 3 });
});

test("malformed settings entries cannot break opening, moving and saving a note", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "iridium-settings-"));
  const vault = new VaultService(root);
  t.after(async () => {
    await vault.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  const file = path.join(root, ".iridium/settings.json");
  await fs.mkdir(path.dirname(file));
  await fs.writeFile(path.join(root, "A.md"), "body");
  const command = { name: "Add date", insert: "{{date}}" };
  const plugin = {
    id: "writer",
    name: "Writer",
    enabled: true,
    commands: [command],
  };
  await fs.writeFile(
    file,
    JSON.stringify({
      theme: "light",
      tabs: null,
      active: [],
      bookmarks: [null, {}, "A.md", "A.md"],
      plugins: [
        null,
        {},
        { ...plugin, commands: null },
        {
          ...plugin,
          commands: [null, { name: "bad", insert: 5 }, command],
        },
      ],
      workspaces: [
        null,
        { name: "broken", tabs: null },
        {
          name: "Valid",
          tabs: ["A.md", "@local/A.md", null, "@graph"],
          active: 3,
          extra: true,
        },
      ],
      future: { feature: true },
      ["__proto__"]: { polluted: true },
    }),
  );
  const { settings } = await vault.init();
  assert.deepEqual(settings.tabs, []);
  assert.equal(settings.active, null);
  assert.deepEqual(settings.bookmarks, ["A.md"]);
  assert.deepEqual(settings.plugins, [plugin]);
  assert.equal(Object.hasOwn(settings, "__proto__"), false);
  assert.equal(settings.polluted, undefined);
  await vault.rename("A.md", "B.md");
  await vault.setSettings({
    theme: 2,
    bookmarks: null,
    plugins: [null],
    fontSize: 18,
  });
  const saved = await vault.save({
    path: "B.md",
    content: "edited",
    expectedHash: hash("body"),
  });
  assert.equal(saved.hash, hash("edited"));
  const onDisk = JSON.parse(await fs.readFile(file, "utf8"));
  assert.equal(onDisk.theme, "light");
  assert.equal(onDisk.fontSize, 18);
  assert.deepEqual(onDisk.plugins, [plugin]);
  assert.deepEqual(onDisk.bookmarks, ["B.md"]);
  assert.deepEqual(onDisk.future, { feature: true });
  assert.deepEqual(onDisk.workspaces, [
    {
      name: "Valid",
      tabs: ["B.md", "@local/B.md", "@graph"],
      active: null,
      extra: true,
    },
  ]);
});
