import {
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from "react";
import type { Branch, Pane, PaneNode } from "./types";
import type { PaneAction } from "./panes";

type Props = {
  node: PaneNode;
  dispatch: Dispatch<PaneAction>;
  renderPane: (pane: Pane) => ReactNode;
};

const gutter = 6;
function minimum(node: PaneNode, axis: Branch["direction"]): number {
  if (node.kind === "pane") return axis === "right" ? 310 : 245;
  const a = minimum(node.first, axis),
    b = minimum(node.second, axis);
  return node.direction === axis ? a + b + gutter : Math.max(a, b);
}

type Bounds = { left: number; top: number; width: number; height: number };

export function PaneTree({ node, dispatch, renderPane }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = host.current!;
    const measure = () =>
      setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Render the leaves as stable siblings. Wrapping a mounted editor in a
  // new parent on every split would destroy its selection and undo stack.
  const cells: ReactNode[] = [];
  function place(n: PaneNode, bounds: Bounds) {
    if (n.kind === "pane") {
      cells.push(
        <div key={n.id} className="pane-frame" style={bounds}>
          {renderPane(n)}
        </div>,
      );
      return;
    }
    const { direction, ratio, first, second } = n;
    const horizontal = direction === "right";
    const length = horizontal ? "width" : "height";
    const start = horizontal ? "left" : "top";
    const available = bounds[length] - gutter;
    const limit = available - minimum(second, direction);
    const offset = Math.max(
      minimum(first, direction),
      Math.min(limit, Math.round(available * ratio)),
    );
    const resize = (value: number) =>
      dispatch({ type: "resize", id: n.id, ratio: value });
    const cut = bounds[start] + offset;
    place(first, { ...bounds, [length]: offset });
    cells.push(
      <div
        key={n.id}
        role="separator"
        className={"pane-divider pane-" + direction}
        tabIndex={0}
        style={{ ...bounds, [start]: cut, [length]: gutter }}
        aria-orientation={horizontal ? "vertical" : "horizontal"}
        aria-label={horizontal ? "Resize columns" : "Resize rows"}
        aria-valuemin={10}
        aria-valuemax={90}
        aria-valuenow={Math.round(ratio * 100)}
        title="Drag to resize · Double-click to balance"
        onDoubleClick={() => resize(0.5)}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const rect = host.current!.getBoundingClientRect();
          const pointer = horizontal ? event.clientX : event.clientY;
          resize(
            (pointer - rect[start] - bounds[start] - gutter / 2) / available,
          );
        }}
        onKeyDown={(event) => {
          const { key } = event;
          if (key === "Enter") resize(0.5);
          else if (key === (horizontal ? "ArrowLeft" : "ArrowUp"))
            resize(ratio - 0.05);
          else if (key === (horizontal ? "ArrowRight" : "ArrowDown"))
            resize(ratio + 0.05);
          else return;
          event.preventDefault();
        }}
      />,
    );
    place(second, {
      ...bounds,
      [start]: cut + gutter,
      [length]: available - offset,
    });
  }

  const minWidth = minimum(node, "right"),
    minHeight = minimum(node, "down");
  place(node, {
    left: 0,
    top: 0,
    width: Math.max(minWidth, size.width),
    height: Math.max(minHeight, size.height),
  });
  return (
    <div
      ref={host}
      className={node.kind === "branch" ? "pane-grid pane-branch" : "pane-grid"}
      style={{ minWidth, minHeight }}
    >
      {cells}
    </div>
  );
}
