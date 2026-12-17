import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Maximize2, Minus, Plus, Search } from "lucide-react";
import type { Note } from "./types";
import {
  buildGraph,
  buttonLimit,
  hitTest,
  initialCamera,
  neighbors,
  projection,
  toGraph,
  toScreen,
  zoomAt,
  type GraphNode,
  type Point,
} from "./graphModel";
import { drawGraph } from "./graphPaint";
import "./graph.css";

type Props = {
  notes: Note[];
  onOpen: (p: string) => void;
  local?: string;
};

export function Graph({ notes, onOpen, local }: Props) {
  const [filter, setFilter] = useState("");
  const [camera, setCamera] = useState(initialCamera);
  const [selection, select] = useState<string | undefined>(local);
  const [hover, setHover] = useState<string | undefined>();
  const [moved, setMoved] = useState(new Map<string, Point>());
  const [size, setSize] = useState({ width: 0, height: 0 });
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{
    pointer: number;
    start: Point;
    origin: Point;
    node?: GraphNode;
  } | null>(null);
  const help = useId();
  const model = useMemo(
    () => buildGraph(notes, local, filter),
    [notes, local, filter],
  );
  const selected = selection ? model.byPath.get(selection) : undefined;
  const hovered = hover ? model.byPath.get(hover) : undefined;
  const adjacent = useMemo(() => neighbors(model, selected), [model, selected]);
  const view = useMemo(() => projection(size, camera), [size, camera]);
  const radius = Math.max(
    1.35,
    Math.min(
      8,
      Math.sqrt(
        (size.width * size.height * camera.zoom) /
          Math.max(1, model.nodes.length),
      ) * 0.105,
    ),
  );
  const large = model.nodes.length > buttonLimit;
  useLayoutEffect(() => {
    const element = canvas.current!;
    const measure = () => ({
      width: element.clientWidth,
      height: element.clientHeight,
    });
    const resize = () => setSize(measure());
    const observer = new ResizeObserver(() => {
      const next = measure();
      setSize((previous) =>
        previous.width === next.width && previous.height === next.height
          ? previous
          : next,
      );
    });
    observer.observe(element);
    resize();
    window.addEventListener("resize", resize);
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const x = event.clientX - rect.left - rect.width / 2;
      const y = event.clientY - rect.top - rect.height / 2;
      const delta = Math.max(
        -300,
        Math.min(300, event.deltaY * (event.deltaMode === 1 ? 16 : 1)),
      );
      setCamera((previous) =>
        zoomAt(previous, Math.exp(-delta / 550), { x, y }),
      );
    };
    const stage = element.parentElement!;
    stage.addEventListener("wheel", wheel, { passive: false });
    const theme = new MutationObserver(resize);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style", "data-theme"],
    });
    return () => {
      observer.disconnect();
      theme.disconnect();
      window.removeEventListener("resize", resize);
      stage.removeEventListener("wheel", wheel);
    };
  }, []);
  useLayoutEffect(() => {
    drawGraph(canvas.current!, {
      model,
      view,
      moved,
      size,
      selected,
      hovered,
      adjacent,
      radius,
    });
  }, [model, view, moved, size, selected, hovered, adjacent, radius]);

  const position = (node: GraphNode) => moved.get(node.note.path) ?? node;
  const pointer = (e: React.PointerEvent | React.MouseEvent) => {
    const rect = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const nodeAt = (p: Point) =>
    hitTest(model, p, view, moved, Math.max(8, radius * 1.75));
  const reset = () => {
    setCamera(initialCamera);
    select(local);
    setHover(undefined);
    setMoved(new Map());
  };
  const reveal = (node: GraphNode) => {
    select(node.note.path);
    const p = toScreen(position(node), view);
    if (p.x < 15 || p.x > size.width - 15 || p.y < 15 || p.y > size.height - 15)
      setCamera({
        ...camera,
        x: camera.x + size.width / 2 - p.x,
        y: camera.y + size.height / 2 - p.y,
      });
  };
  const zoom = (factor: number) =>
    setCamera((previous) => zoomAt(previous, factor));
  const navigate = (event: React.KeyboardEvent) => {
    const nodes = model.nodes;
    if (!nodes.length) return;
    if (event.key === "Enter") {
      event.preventDefault();
      onOpen((selected || nodes[0]).note.path);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const down = event.key === "ArrowDown";
      const index = selected ? nodes.indexOf(selected) : down ? -1 : 0;
      reveal(nodes[(index + nodes.length + (down ? 1 : -1)) % nodes.length]);
    }
  };
  const sampled = model.linkCount > model.edges.length;
  return (
    <div className="graph-view" data-count={model.nodes.length}>
      <div className="view-heading graph-header">
        <div className="graph-heading">
          <span className="eyebrow">CONNECTIONS</span>
          <h1>{local ? "Local graph" : "Your constellation"}</h1>
          <p>
            {model.nodes.length.toLocaleString()} notes ·{" "}
            {model.linkCount.toLocaleString()} links
            {sampled && (
              <span title="The overview draws a sample of links. Select a note to highlight its neighbors.">
                {" "}
                · sampled view
              </span>
            )}
          </p>
        </div>
        <div className="search-field">
          <Search size={15} />
          <input
            aria-label="Filter graph"
            aria-describedby={help}
            placeholder="Title, path or #tag"
            type="search"
            value={filter}
            onKeyDown={navigate}
            onChange={(event) => {
              setFilter(event.target.value);
              select(undefined);
              setHover(undefined);
              setCamera(initialCamera);
              setMoved(new Map());
            }}
          />
          <span id={help} className="graph-help">
            Use the up and down arrows to select a note, then press Enter to
            open it.
          </span>
        </div>
      </div>
      <div
        className="graph-stage"
        onPointerDown={(e) => {
          if (e.button !== 0 || drag.current) return;
          // The center of a dense graph may have no empty pixels to grab.
          const start = pointer(e),
            node = e.shiftKey ? undefined : nodeAt(start);
          drag.current = {
            pointer: e.pointerId,
            start: node ? toGraph(start, view) : start,
            origin: node ? position(node) : camera,
            node,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          select(node?.note.path);
          setHover(undefined);
        }}
        onPointerMove={(e) => {
          const p = pointer(e);
          const moving = drag.current;
          if (!moving) {
            setHover(nodeAt(p)?.note.path);
            return;
          }
          if (moving.pointer !== e.pointerId) return;
          const { origin, node } = moving;
          const next = node ? toGraph(p, view) : p;
          const point = {
            x: origin.x + next.x - moving.start.x,
            y: origin.y + next.y - moving.start.y,
          };
          if (node) {
            setMoved((old) => new Map(old).set(node.note.path, point));
          } else setCamera((old) => ({ ...old, ...point }));
        }}
        onPointerLeave={() => setHover(undefined)}
        onLostPointerCapture={(e) => {
          if (drag.current?.pointer === e.pointerId) drag.current = null;
        }}
        onDoubleClick={(e) => {
          if (e.shiftKey) return;
          const node = nodeAt(pointer(e));
          if (node) onOpen(node.note.path);
        }}
      >
        <canvas
          ref={canvas}
          aria-label="Note connections"
          tabIndex={large ? 0 : -1}
          aria-describedby={help}
          onKeyDown={(e) => {
            if (e.key === "+" || e.key === "=") zoom(1.25);
            else if (e.key === "-") zoom(0.8);
            else if (e.key === "Home") reset();
            else navigate(e);
          }}
        />
        {!large &&
          model.nodes.map((node) => {
            const p = toScreen(position(node), view);
            return (
              <button
                key={node.note.path}
                className="graph-node"
                aria-label={"Open " + node.note.title}
                title={node.note.path}
                style={{ left: p.x, top: p.y }}
                onFocus={(e) => {
                  if (e.currentTarget.matches(":focus-visible")) reveal(node);
                }}
                onClick={(e) => {
                  if (e.detail === 0) onOpen(node.note.path);
                }}
              />
            );
          })}
        {!model.nodes.length && (
          <span className="graph-empty">
            {filter ? "No matching notes" : "No indexed notes"}
          </span>
        )}
      </div>
      <div className="graph-footer">
        <div className="graph-inspect" aria-live="polite">
          {selected ? (
            <button
              className="graph-selected"
              title={selected.note.path}
              aria-label={"Open selected note " + selected.note.path}
              onClick={() => onOpen(selected.note.path)}
            >
              <strong>{selected.note.title}</strong>
              <small>{adjacent.size} linked</small>
              <ArrowUpRight size={15} />
            </button>
          ) : (
            <span>
              {hovered?.note.path ??
                (filter
                  ? "↑ ↓ to select · Enter to open"
                  : "Shift + drag to pan · Scroll to zoom · Double-click a note to open")}
            </span>
          )}
        </div>
        <div className="floating-tools">
          <button
            title="Zoom out"
            disabled={camera.zoom <= 0.4}
            onClick={() => zoom(0.8)}
          >
            <Minus size={16} />
          </button>
          <span>{Math.round(camera.zoom * 100)}%</span>
          <button
            title="Zoom in"
            disabled={camera.zoom >= 32}
            onClick={() => zoom(1.25)}
          >
            <Plus size={16} />
          </button>
          <button title="Reset graph" onClick={reset}>
            <Maximize2 size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
