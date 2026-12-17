import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  Minus,
  Maximize2,
  Search,
  Link2,
  Trash2,
  FileText,
  StickyNote,
  Network,
  ArrowUpDown,
} from "lucide-react";
import type { Note, Entry } from "./types";
import { title } from "./utils";
import {
  collectionCell,
  compareRows,
  editCard,
  parseCanvas,
  parseCollection,
  removeCard,
  type CanvasData,
  type Card,
} from "./viewData";
export { Graph } from "./Graph";

export function Canvas({
  value,
  onChange,
  onOpen,
  entries,
  ask,
}: {
  value: string;
  onChange: (s: string) => void;
  onOpen: (p: string) => void;
  entries: Entry[];
  ask: (t: string, v?: string) => Promise<string | null>;
}) {
  const [zoom, setZoom] = useState(0.85),
    [selected, setSelected] = useState<string | null>(null),
    [connecting, setConnecting] = useState<string | null>(null);
  const drag = useRef<{
    id: string;
    startX: number;
    startY: number;
    x: number;
    y: number;
  } | null>(null);
  const result = useMemo(() => parseCanvas(value), [value]);
  // A file watcher can refresh the canvas while the file picker is open.
  const latest = useRef<{ data: CanvasData; entries: Entry[] } | null>(null);
  useLayoutEffect(() => {
    latest.current = "data" in result ? { data: result.data, entries } : null;
    return () => {
      latest.current = null;
    };
  }, [result, entries]);
  if ("error" in result) {
    return (
      <div className="empty-state">
        <h2>Invalid canvas</h2>
        <p>{result.error} Open this file in source mode to repair it.</p>
      </div>
    );
  }
  const { data } = result;
  const byId = new Map(data.nodes.map((node) => [node.id, node]));
  const hasSelection = selected !== null && byId.has(selected);
  const source = connecting && byId.has(connecting) ? connecting : null;
  const update = (d: CanvasData) => onChange(JSON.stringify(d, null, 2));
  const add = async (type: "text" | "file") => {
    const file =
      type === "file"
        ? await ask(
            "File to add",
            entries.find((e) => e.type === "file" && /\.md$/i.test(e.path))
              ?.path || "",
          )
        : "";
    if (!latest.current || file === null) return;
    const { entries: files, data: current } = latest.current;
    if (
      type === "file" &&
      !files.some((e) => e.type === "file" && e.path === file)
    )
      return;
    const node: Card = {
      id: crypto.randomUUID(),
      type,
      x: 100 + (current.nodes.length % 3) * 340,
      y: 360 + Math.floor(current.nodes.length / 3) * 220,
      width: 280,
      height: 180,
      ...(type === "file" ? { file } : { text: "A new thought…" }),
    };
    update({ ...current, nodes: [...current.nodes, node] });
    setConnecting(null);
    setSelected(node.id);
  };
  return (
    <div className="canvas-view">
      <div className="canvas-top">
        <span>
          <Network size={15} />
          An open space for your ideas
        </span>
        <div>
          <button onClick={() => add("text")}>
            <StickyNote size={15} />
            Add card
          </button>
          <button onClick={() => add("file")}>
            <FileText size={15} />
            Add note
          </button>
          <button
            disabled={!hasSelection}
            className={source ? "active" : ""}
            onClick={() => setConnecting(source ? null : selected)}
          >
            <Link2 size={15} />
            {source ? "Choose a target" : "Connect"}
          </button>
          <button
            title="Delete selected card"
            disabled={!hasSelection}
            onClick={() => {
              if (hasSelection) update(removeCard(data, selected));
              setConnecting(null);
              setSelected(null);
            }}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>
      <div className="canvas-scroll">
        <div
          className="canvas-world"
          style={{ width: 2400 * zoom, height: 1800 * zoom }}
        >
          <div
            style={{
              width: 2400,
              height: 1800,
              transform: `scale(${zoom})`,
              transformOrigin: "0 0",
              position: "relative",
            }}
          >
            <svg className="canvas-edges" width="2400" height="1800">
              <defs>
                <marker
                  id="arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--accent)" />
                </marker>
              </defs>
              {data.edges.map((e) => {
                const a = byId.get(e.fromNode),
                  b = byId.get(e.toNode);
                if (!a || !b) return null;
                const x1 = a.x + a.width,
                  y1 = a.y + a.height / 2,
                  x2 = b.x,
                  y2 = b.y + b.height / 2;
                return (
                  <g
                    key={e.id}
                    onDoubleClick={() =>
                      update({
                        ...data,
                        edges: data.edges.filter((v) => v.id !== e.id),
                      })
                    }
                  >
                    <path
                      d={`M${x1},${y1} C${x1 + 90},${y1} ${x2 - 90},${y2} ${x2},${y2}`}
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="2"
                      markerEnd="url(#arrow)"
                    />
                    {e.label && (
                      <text
                        x={(x1 + x2) / 2}
                        y={(y1 + y2) / 2 - 12}
                        fill="var(--muted)"
                        textAnchor="middle"
                      >
                        {e.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
            {data.nodes.map((n) => (
              <div
                key={n.id}
                className={`canvas-card ${n.id === selected ? "selected" : ""}`}
                style={{
                  left: n.x,
                  top: n.y,
                  width: n.width,
                  minHeight: n.height,
                  borderColor: n.color?.startsWith("#") ? n.color : undefined,
                }}
                onClick={() => {
                  if (source && source !== n.id) {
                    update({
                      ...data,
                      edges: [
                        ...data.edges,
                        {
                          id: crypto.randomUUID(),
                          fromNode: source,
                          toNode: n.id,
                        },
                      ],
                    });
                    setConnecting(null);
                  }
                  setSelected(n.id);
                }}
              >
                <div
                  className="canvas-card-handle"
                  onPointerDown={(e) => {
                    drag.current = {
                      id: n.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      x: n.x,
                      y: n.y,
                    };
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setSelected(n.id);
                  }}
                  onPointerMove={(e) => {
                    if (drag.current?.id === n.id) {
                      const d = drag.current;
                      update({
                        ...data,
                        nodes: data.nodes.map((v) =>
                          v.id === n.id
                            ? {
                                ...v,
                                x: Math.max(
                                  0,
                                  d.x + (e.clientX - d.startX) / zoom,
                                ),
                                y: Math.max(
                                  0,
                                  d.y + (e.clientY - d.startY) / zoom,
                                ),
                              }
                            : v,
                        ),
                      });
                    }
                  }}
                  onPointerUp={() => (drag.current = null)}
                  onLostPointerCapture={() => (drag.current = null)}
                >
                  <span>
                    {n.type === "file" ? (
                      <FileText size={14} />
                    ) : (
                      <StickyNote size={14} />
                    )}
                  </span>
                  <span>•••</span>
                </div>
                {n.type === "file" ? (
                  <button
                    className="canvas-file"
                    onDoubleClick={() => n.file && onOpen(n.file)}
                  >
                    <FileText size={30} />
                    <strong>{title(n.file || "Note")}</strong>
                    <small>Double-click to open</small>
                  </button>
                ) : (
                  <textarea
                    aria-label={
                      n.type === "group"
                        ? "Group label"
                        : n.type === "link"
                          ? "Link URL"
                          : "Canvas card text"
                    }
                    value={
                      n.type === "group"
                        ? (n.label ?? "")
                        : n.type === "link"
                          ? n.url
                          : n.text
                    }
                    onChange={(e) =>
                      update(editCard(data, n.id, e.target.value))
                    }
                    style={{ minHeight: n.height - 44 }}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="floating-tools">
        <button
          title="Zoom out"
          onClick={() => setZoom((z) => Math.max(0.25, z - 0.1))}
        >
          <Minus size={16} />
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button
          title="Zoom in"
          onClick={() => setZoom((z) => Math.min(1.5, z + 0.1))}
        >
          <Plus size={16} />
        </button>
        <button title="Reset canvas zoom" onClick={() => setZoom(0.85)}>
          <Maximize2 size={16} />
        </button>
      </div>
    </div>
  );
}
export function BaseView({
  value,
  notes,
  onOpen,
}: {
  value: string;
  notes: Note[];
  onOpen: (p: string) => void;
}) {
  const [sort, setSort] = useState("title"),
    [reverse, setReverse] = useState(false),
    [query, setQuery] = useState("");
  const result = useMemo(() => parseCollection(value), [value]);
  if ("error" in result) {
    return (
      <div className="empty-state">
        <h2>Invalid collection</h2>
        <p>{result.error} Open this file in source mode to repair it.</p>
      </div>
    );
  }
  const { data: config } = result;
  const columns = config.columns || ["title", "tags", "modified"];
  const rows = notes
    .filter(
      (n) =>
        (!config.filters?.folder ||
          n.path.startsWith(config.filters.folder + "/")) &&
        (!config.filters?.tag || n.tags.includes(config.filters.tag)) &&
        n.title.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) => compareRows(a, b, sort) * (reverse ? -1 : 1));
  return (
    <div className="base-view">
      <div className="view-heading">
        <div>
          <span className="eyebrow">COLLECTION</span>
          <h1>{config.name || "All notes"}</h1>
          <p>A structured view of your Markdown properties.</p>
        </div>
        <div className="search-field">
          <Search size={15} />
          <input
            placeholder="Filter rows…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th
                  key={c}
                  aria-sort={
                    c === sort
                      ? reverse
                        ? "descending"
                        : "ascending"
                      : undefined
                  }
                  onClick={() => {
                    if (c === sort) setReverse(!reverse);
                    else {
                      setSort(c);
                      setReverse(false);
                    }
                  }}
                >
                  {c}
                  <ArrowUpDown size={12} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((n) => (
              <tr key={n.path} onClick={() => onOpen(n.path)}>
                {columns.map((c) => (
                  <td key={c}>
                    {c === "title" ? (
                      <>
                        <FileText size={14} />
                        {collectionCell(n, c)}
                      </>
                    ) : c === "tags" ? (
                      n.tags.map((t) => (
                        <span className="tag" key={t}>
                          {t}
                        </span>
                      ))
                    ) : (
                      collectionCell(n, c)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <div className="empty-state">No notes match this collection.</div>
        )}
      </div>
      <small className="collection-count">
        {rows.length} notes · Changes follow your files automatically
      </small>
    </div>
  );
}
