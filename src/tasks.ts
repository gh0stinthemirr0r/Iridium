import type { Note } from "./types";

export type Task = Note["tasks"][number];
export type TaskFilter = "Open" | "Completed" | "All";

// The index and Markdown renderer supply one-based source lines. Replace only
// the marker, leaving original newlines, whitespace and Markdown untouched.
export function setTaskDone(content: string, line: number, done: boolean) {
  if (!Number.isInteger(line) || line < 1) return null;
  let start = 0;
  for (let i = 1; i < line; i++) {
    start = content.indexOf("\n", start) + 1;
    if (!start) return null;
  }
  const end = content.indexOf("\n", start);
  const source = content
    .slice(start, end < 0 ? undefined : end)
    .replace(/\r$/, "");
  const match = /^([ \t]*[-*+][ \t]+\[)([ xX])\](?=[ \t]|$)/.exec(source);
  if (!match) return null;
  if ((match[2] !== " ") === done) return content;
  const pos = start + match[1].length;
  return content.slice(0, pos) + (done ? "x" : " ") + content.slice(pos + 1);
}

export function taskGroups(notes: Note[], query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let total = 0,
    completed = 0;
  const groups = [];
  for (const note of notes) {
    if (!note.tasks.length) continue;
    const context = [note.title, note.path, ...note.tags.map((t) => "#" + t)]
      .join(" ")
      .toLowerCase();
    const tasks = note.tasks.filter((task) => {
      if (!task.text.trim()) return false;
      return terms.every(
        (term) =>
          context.includes(term) || task.text.toLowerCase().includes(term),
      );
    });
    if (!tasks.length) continue;
    total += tasks.length;
    completed += tasks.filter((task) => task.done).length;
    groups.push({ note, tasks });
  }
  groups.sort((a, b) => a.note.path.localeCompare(b.note.path));
  return {
    groups,
    counts: { Open: total - completed, Completed: completed, All: total },
  };
}
