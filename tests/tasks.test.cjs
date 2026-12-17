const test = require("node:test");
const assert = require("node:assert/strict");
const { setTaskDone, taskGroups } = require("../src/tasks.ts");
const { parseNote } = require("../electron/index-utils.cjs");

test("checking one task changes one character, even with duplicate text and mixed newlines", () => {
  const prefix = "# ☕️\r\n\r\n- [ ] identical\n";
  const body = prefix + "  *\t[ ] identical  \r\n+ [X] ready";
  const result = setTaskDone(body, 4, true);
  assert.equal(result, prefix + "  *\t[x] identical  \r\n+ [X] ready");
  assert.equal(setTaskDone(result, 4, false), body);
  assert.equal(setTaskDone(body, 5, true), body);
  assert.equal(setTaskDone(body, 5, false), body.replace("[X]", "[ ]"));
});

test("invalid lines and non-task text are never modified", () => {
  for (const n of [0, -1, 1.5, NaN, Infinity, 2, 3, 4, 5]) {
    assert.equal(
      setTaskDone("- [ ] Task\n[ ]\n- [ ]oops\n- [?] invalid", n, true),
      null,
    );
  }
});

test("tasks are grouped by source, exclude empty placeholders and match combined tag, path, and text terms", () => {
  const notes = [
    parseNote("Z.md", "- [ ]\n- [ ] Review notes\n- [x] Done", {}),
    parseNote("Projects/A.md", "#idea\n- [ ] Review notes\n- [ ] Second", {}),
  ];
  const { groups, counts } = taskGroups(notes, "");
  assert.deepEqual(counts, { Open: 3, Completed: 1, All: 4 });
  assert.deepEqual(
    groups.map((g) => g.note.path),
    ["Projects/A.md", "Z.md"],
  );
  const result = taskGroups(notes, "review  PROJECTS #idea");
  assert.deepEqual(result.counts, { Open: 1, Completed: 0, All: 1 });
  assert.equal(result.groups[0].tasks[0].line, 2);
});
