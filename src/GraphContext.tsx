import { useMemo, useState } from "react";
import { FileText, GitBranch } from "lucide-react";
import type { Note } from "./types";

export function GraphContext({
  notes,
  open,
}: {
  notes: Note[];
  open: (path: string) => void;
}) {
  const [isolated, setIsolated] = useState(false);
  const [limit, setLimit] = useState(12);
  const { linked, alone } = useMemo(() => {
    const counts = new Map(notes.map((n) => [n.path, 0]));
    const outgoing = new Set<string>();
    for (const note of notes) {
      const targets = new Set(note.links.map((l) => l.target));
      for (const path of targets) {
        if (!path || path === note.path || !counts.has(path)) continue;
        counts.set(path, counts.get(path)! + 1);
        outgoing.add(note.path);
      }
    }
    const linked = notes
      .filter((n) => counts.get(n.path))
      .map((n) => ({ note: n, count: counts.get(n.path)! }))
      .sort(
        (a, b) => b.count - a.count || a.note.title.localeCompare(b.note.title),
      );
    const alone = notes
      .filter((n) => !counts.get(n.path) && !outgoing.has(n.path))
      .map((note) => ({ note, count: 0 }))
      .sort((a, b) => a.note.title.localeCompare(b.note.title));
    return { linked, alone };
  }, [notes]);
  const rows = isolated ? alone : linked;
  return (
    <aside className="context-panel">
      <div className="context-tabs">
        {["Most linked", "Isolated"].map((name, i) => (
          <button
            key={name}
            aria-pressed={isolated === !!i}
            className={isolated === !!i ? "active" : ""}
            onClick={() => {
              setIsolated(!!i);
              setLimit(12);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="context-heading">
        ACROSS YOUR VAULT <span>{rows.length}</span>
      </div>
      <p className="context-description">
        {isolated
          ? "Notes with no connections to other notes. Open one to add a link."
          : "Explore a local graph by choosing a note below."}
      </p>
      {rows.slice(0, limit).map(({ note, count }) => (
        <button
          className="backlink-card"
          key={note.path}
          title={note.path}
          onClick={() => open(isolated ? note.path : "@local/" + note.path)}
        >
          <span>
            {isolated ? <FileText size={14} /> : <GitBranch size={14} />}
            {note.title}
          </span>
          <small>
            {isolated
              ? note.path
              : "Linked from " + count + (count === 1 ? " note" : " notes")}
          </small>
        </button>
      ))}
      {!rows.length && (
        <p className="context-empty">
          {isolated ? "No isolated notes." : "No linked notes yet."}
        </p>
      )}
      {limit < rows.length && (
        <button
          className="local-graph-button"
          onClick={() => setLimit((n) => n + 12)}
        >
          Show more
        </button>
      )}
    </aside>
  );
}
