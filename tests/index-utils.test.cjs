const test = require("node:test");
const assert = require("node:assert/strict");
const { parseNote } = require("../electron/index-utils.cjs");

function parse(text) {
  return parseNote("Folder/Example.MD", text, {
    mtimeMs: 1,
    size: Buffer.byteLength(text),
  });
}

test("task and outline lines count blank lines, CRLF and frontmatter exactly once", () => {
  const note = parse(
    [
      "\uFEFF---",
      "tags: [project, '#home']",
      "# Not a heading",
      "sample: |",
      "  - [ ] YAML example [[Ignored]]",
      "---",
      "",
      "  ## Real heading ###",
      "",
      "  + [X] With **markup**",
      "",
      "* [ ] Next #idea",
      "- [ ]",
      "- [x]missing separator",
    ].join("\r\n"),
  );
  assert.equal(note.name, "Example");
  assert.deepEqual(note.headings, [
    { level: 2, text: "Real heading", line: 8 },
  ]);
  assert.deepEqual(note.tasks, [
    { done: true, text: "With **markup**", line: 10 },
    { done: false, text: "Next #idea", line: 12 },
    { done: false, text: "", line: 13 },
  ]);
  assert.deepEqual(note.tags, ["idea", "project", "home"]);
  assert.deepEqual(note.links, []);
});

test("long, tilde, and unclosed fences and display math hide example content", () => {
  const example = "# Heading\n- [ ] Sample [[Link]] #tag";
  const note = parse(
    [
      "````markdown",
      "```",
      example,
      "````",
      "  ~~~js",
      example,
      "  ~~~~",
      "$$",
      example,
      "$$",
      "# Visible",
      "- [x] Actual",
      "```",
      example,
    ].join("\n"),
  );
  assert.deepEqual(note.headings, [{ level: 1, text: "Visible", line: 14 }]);
  assert.deepEqual(note.tasks, [{ done: true, text: "Actual", line: 15 }]);
  assert.deepEqual(note.links, []);
  assert.deepEqual(note.tags, []);
});

test("destination offsets preserve Unicode, CRLF, code, aliases, titles and brackets", () => {
  const sources = [
    "![[ Note#Heading |show|more]]",
    '[`title`](<A B.md> "caption")',
    "![pic](img(1).jpg)",
  ];
  const text = [
    "`` [[Example]] ` #hidden `` \\[[Escaped]] [web](https://example.org)",
    "📚 " + sources.join(" "),
  ].join("\r\n");
  const note = parse(text);
  assert.deepEqual(
    note.links.map((link) => link.raw),
    ["Note#Heading", "A B.md", "img(1).jpg"],
  );
  assert.deepEqual(
    note.links.map((link) => link.alias),
    ["show|more", "`title`", "pic"],
  );
  assert.deepEqual(note.tags, []);
  for (const [index, link] of note.links.entries()) {
    assert.equal(text.slice(link.start, link.end), sources[index]);
    assert.equal(text.slice(link.destStart, link.destEnd), link.raw);
  }
});

test("empty and invalid YAML do not swallow later headings or add phantom tasks", () => {
  for (const header of ["", "bad: [\n- [ ] YAML\n"]) {
    const note = parse("---\n" + header + "---\n# Visible\n---\n- [ ] Actual");
    assert.deepEqual(note.properties, {});
    assert.equal(note.headings[0].text, "Visible");
    assert.equal(note.tasks.length, 1);
    assert.equal(note.tasks[0].text, "Actual");
  }
});
