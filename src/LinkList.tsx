import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, FileText, Link2 } from "lucide-react";
import type { Link, Note } from "./types";
import { title } from "./utils";

function Page<T>({
  items,
  render,
}: {
  items: T[];
  render: (item: T, index: number) => ReactNode;
}) {
  const [limit, setLimit] = useState(24);
  return (
    <>
      {items.slice(0, limit).map(render)}
      {items.length > limit && (
        <button
          className="local-graph-button"
          onClick={() => setLimit((n) => n + 24)}
        >
          Show more ({items.length - limit})
        </button>
      )}
    </>
  );
}

function Backlink({
  note,
  active,
  open,
}: {
  note: Note;
  active: string;
  open: (path: string) => void;
}) {
  const [requested, setRequested] = useState(false);
  const [excerpt, setExcerpt] = useState("");
  const link = note.links.find((l) => l.target === active)!;
  useEffect(() => {
    if (!requested || excerpt) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      window.iridium
        .read(note.path)
        .then((file) => {
          if (cancelled || file.hash !== note.hash) return;
          const from = Math.max(
            file.content.lastIndexOf("\n", link.start) + 1,
            link.start - 60,
          );
          setExcerpt(
            file.content
              .slice(from, from + 160)
              .split(/\r?\n/, 1)[0]
              .replace(/\[\[|\]\]/g, ""),
          );
        })
        .catch(() => {
          /* Keep the path visible if the file has moved. */
        });
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [requested, excerpt, note.path, note.hash, link.start]);
  return (
    <button
      className="backlink-card"
      title={note.path}
      onFocus={() => setRequested(true)}
      onBlur={() => setRequested(false)}
      onMouseEnter={() => setRequested(true)}
      onMouseLeave={() => setRequested(false)}
      onClick={() => open(note.path)}
    >
      <span>
        <FileText size={14} />
        {note.title}
      </span>
      <small>{excerpt || link.alias || note.path}</small>
    </button>
  );
}

export function LinkList({
  active,
  incoming,
  outgoing,
  open,
  follow,
}: {
  active: string;
  incoming: Note[];
  outgoing: Link[];
  open: (path: string) => void;
  follow: (raw: string) => void;
}) {
  return (
    <>
      <div className="context-heading">
        BACKLINKS <span>{incoming.length}</span>
      </div>
      <p className="context-description">Notes that connect to this one.</p>
      <Page
        items={incoming}
        render={(note) => (
          <Backlink
            key={note.path + ":" + note.hash}
            note={note}
            active={active}
            open={open}
          />
        )}
      />
      {!incoming.length && (
        <div className="context-empty">
          <Link2 size={23} />
          <p>No incoming links yet.</p>
          <small>
            Connect another note with
            <br />
            [[{title(active) || "a note"}]].
          </small>
        </div>
      )}
      <div className="context-heading outgoing-heading">
        OUTGOING LINKS <span>{outgoing.length}</span>
      </div>
      <Page
        items={outgoing}
        render={(link, i) => (
          <button
            className={"outgoing-link " + (!link.target ? "unresolved" : "")}
            key={i}
            onClick={() => follow(link.raw)}
          >
            <ArrowRight size={13} />
            {link.alias || title(link.raw)}
          </button>
        )}
      />
    </>
  );
}
