import { useMemo, useState } from "react";
import { ArrowUpRight, FileText, ListChecks, Search } from "lucide-react";
import { taskGroups, type Task, type TaskFilter } from "./tasks";
import type { Note } from "./types";
import { folder } from "./utils";
import "./tasks.css";

const pageSize = 100;

// A row is a button that opens the source line. Keep formatting inline,
// with no nested interactive links or embedded media.
function TaskLabel({ text }: { text: string }) {
  return text
    .split(/(\[\[[^\]\n]+\]\]|\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/g)
    .map((part, i) => {
      if (i % 2 === 0) return part;
      if (part.startsWith("**"))
        return <strong key={i}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("[[")) {
        const [target, alias] = part.slice(2, -2).split("|");
        return (
          <span className="task-reference" key={i}>
            {alias || target.split("/").pop()}
          </span>
        );
      }
      return <code key={i}>{part.slice(1, -1)}</code>;
    });
}

export function TaskView({
  notes,
  onToggle,
  onOpen,
  isPending,
}: {
  notes: Note[];
  onToggle: (note: Note, task: Task) => void;
  onOpen: (path: string, line: number) => void;
  isPending: (path: string) => boolean;
}) {
  const [filter, setFilter] = useState<TaskFilter>("Open");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const { groups, counts } = useMemo(
    () => taskGroups(notes, query),
    [notes, query],
  );
  const visible = useMemo(() => {
    let left = limit;
    const rows = [];
    for (const { note, tasks } of groups) {
      const items = tasks
        .filter(
          (task) => filter === "All" || task.done === (filter === "Completed"),
        )
        .slice(0, left);
      if (items.length) rows.push({ note, items });
      left -= items.length;
      if (left === 0) break;
    }
    return rows;
  }, [groups, filter, limit]);

  return (
    <section className="task-view" aria-label="Tasks">
      <div className="task-content">
        <header>
          <div>
            <h1>Tasks</h1>
            <p aria-live="polite">
              {counts.Completed} of {counts.All} completed
              {query.trim() ? " in these results" : " across your notes"}
            </p>
          </div>
          <progress
            aria-label="Tasks completed"
            value={counts.Completed}
            max={counts.All || 1}
          />
        </header>
        <div className="task-controls">
          <div role="group" aria-label="Task status">
            {(["Open", "Completed", "All"] as const).map((key) => (
              <button
                key={key}
                aria-pressed={filter === key}
                onClick={() => {
                  setFilter(key);
                  setLimit(pageSize);
                }}
              >
                {key} <span>{counts[key]}</span>
              </button>
            ))}
          </div>
          <label className="search-field">
            <Search size={15} />
            <input
              type="search"
              aria-label="Filter tasks"
              placeholder="Search tasks, notes or #tags"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setLimit(pageSize);
              }}
            />
          </label>
        </div>
        {visible.map(({ note, items }) => (
          <section className="task-group" key={note.path}>
            <h2>
              <button title={note.path} onClick={() => onOpen(note.path, 1)}>
                <FileText size={15} />
                <span>{note.title}</span>
                {folder(note.path) && <small>{folder(note.path)}</small>}
              </button>
            </h2>
            {items.map((task) => (
              <div className="task-row" key={task.line}>
                <input
                  type="checkbox"
                  aria-label={task.text}
                  checked={task.done}
                  disabled={isPending(note.path)}
                  onChange={() => onToggle(note, task)}
                />
                <button
                  title={"Open " + note.path + " at line " + task.line}
                  onClick={() => onOpen(note.path, task.line)}
                >
                  <span>
                    <TaskLabel text={task.text} />
                  </span>
                  <small>Line {task.line}</small>
                  <ArrowUpRight size={14} />
                </button>
              </div>
            ))}
          </section>
        ))}
        {counts[filter] > limit && (
          <button
            className="task-more"
            onClick={() => setLimit(limit + pageSize)}
          >
            Show {Math.min(pageSize, counts[filter] - limit)} more
          </button>
        )}
        {!visible.length && (
          <div className="task-empty">
            <ListChecks size={30} />
            <h2>
              {query.trim()
                ? "No matching tasks"
                : !counts.All
                  ? "No tasks yet"
                  : filter === "Open"
                    ? "All tasks completed"
                    : "No completed tasks"}
            </h2>
            {query.trim() || counts.All ? (
              <button
                onClick={() => {
                  setFilter("All");
                  setQuery("");
                  setLimit(pageSize);
                }}
              >
                Show all tasks
              </button>
            ) : (
              <p>
                Add a line like <code>- [ ] Review notes</code> to a Markdown
                note.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
