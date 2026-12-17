import { useEffect, useRef, useState, type Dispatch, type Ref } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bookmark,
  ChevronRight,
  Code2,
  Columns2,
  Edit3,
  File,
  GitBranch,
  ListChecks,
  Menu,
  MoreHorizontal,
  PanelRightClose,
  Plus,
  Rows2,
  Search,
  X,
  PanelTopClose,
} from "lucide-react";
import { Editor, type EditorHandle } from "./Editor";
import { Preview } from "./Preview";
import { Graph, Canvas, BaseView } from "./Views";
import { TaskView } from "./TaskView";
import { FileIcon, Logo } from "./WorkspaceIcons";
import { base, folder, title } from "./utils";
import { isView, isGraphPath, type PaneAction } from "./panes";
import type { Pane, Snapshot, ViewMode } from "./types";
import type { useDocuments } from "./useDocuments";
import { paneLimit } from "../electron/layout.mjs";

const tabType = "application/x-iridium-tab";

type Props = Pick<
  ReturnType<typeof useDocuments>,
  "docs" | "edit" | "pendingTasks" | "toggleTask"
> & {
  pane: Pane;
  focused: boolean;
  count: number;
  dispatch: Dispatch<PaneAction>;
  vault: Snapshot;
  notePaths: string[];
  editor: Ref<EditorHandle>;
  showSidebar?: () => void;
  toggleContext: () => void;
  showSwitcher: () => void;
  create: () => void;
  closeTab: (p: string) => void;
  open: (p: string) => void;
  openLine: (p: string, line: number) => void;
  link: (raw: string) => void;
  rename: (p: string) => void;
  toggleBookmark: (p: string) => void;
  fileMenu: (e: React.MouseEvent, path: string) => void;
  ask: (label: string, value?: string) => Promise<string | null>;
};

export function WorkspacePane({
  pane,
  focused,
  count,
  dispatch,
  vault,
  docs,
  notePaths,
  editor,
  showSidebar,
  toggleContext,
  showSwitcher,
  create,
  closeTab,
  open,
  openLine,
  link,
  rename,
  toggleBookmark,
  fileMenu,
  ask,
  edit,
  pendingTasks,
  toggleTask,
}: Props) {
  const { id, tabs, active, mode } = pane;
  const current = active ? docs[active] : null;
  const isTasks = active === "@tasks",
    isGraph = active && isGraphPath(active),
    isCanvas = active?.toLowerCase().endsWith(".canvas"),
    isBase = active?.toLowerCase().endsWith(".base"),
    isImage = active && /\.(png|jpg|jpeg|gif|webp|svg)$/i.test(active),
    isPdf = active?.toLowerCase().endsWith(".pdf");
  const [dropTarget, setDropTarget] = useState(false);
  const host = useRef<HTMLElement>(null);
  const focus = () => {
    if (!focused) dispatch({ type: "focus", id });
  };
  const setMode = (mode: ViewMode) => dispatch({ type: "mode", id, mode });
  useEffect(() => {
    if (focused)
      (
        host.current?.querySelector(".tab.active") ?? host.current
      )?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, focused]);
  useEffect(() => {
    if (!focused || !host.current) return;
    const owner = document.activeElement?.closest(".main-pane");
    if (owner && owner !== host.current) {
      (
        host.current.querySelector<HTMLElement>(".cm-content") ?? host.current
      ).focus();
    }
  }, [focused]);

  return (
    <section
      className={[
        "main-pane",
        focused ? "pane-focused" : "",
        dropTarget ? "pane-target" : "",
      ].join(" ")}
      aria-label={active ? "Pane · " + active : "Empty pane"}
      data-pane={id}
      ref={host}
      tabIndex={-1}
      onPointerDownCapture={focus}
      onFocusCapture={focus}
      onDragOverCapture={(event) => {
        if (!event.dataTransfer.types.includes(tabType)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        setDropTarget(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setDropTarget(false);
      }}
      onDragEnd={() => setDropTarget(false)}
      onDropCapture={(event) => {
        setDropTarget(false);
        const data = event.dataTransfer.getData(tabType);
        if (!data) return;
        event.preventDefault();
        event.stopPropagation();
        const [from, path] = data.split("\n");
        if (path && from !== id) dispatch({ type: "moveTab", id, from, path });
      }}
    >
      <div className="tab-bar">
        {showSidebar && (
          <button title="Show sidebar" onClick={showSidebar}>
            <Menu size={17} />
          </button>
        )}
        <div className="tabs" role="tablist" aria-label="Open tabs">
          {tabs.map((p) => {
            const name =
              p === "@tasks"
                ? "Tasks"
                : p === "@graph"
                  ? "Graph view"
                  : isGraphPath(p)
                    ? "Local graph"
                    : title(p);
            return (
              <div
                key={p}
                className={"tab " + (active === p ? "active" : "")}
                role="tab"
                aria-selected={active === p}
                tabIndex={active === p ? 0 : -1}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData(tabType, id + "\n" + p);
                  event.dataTransfer.effectAllowed = "move";
                }}
                onClick={() => open(p)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                    event.preventDefault();
                    const next =
                      (tabs.indexOf(p) +
                        (event.key === "ArrowRight" ? 1 : -1) +
                        tabs.length) %
                      tabs.length;
                    (
                      event.currentTarget.parentElement?.children[
                        next
                      ] as HTMLElement
                    )?.focus();
                    open(tabs[next]);
                  } else if (event.key === "Delete") closeTab(p);
                }}
                title={p}
              >
                {p === "@tasks" ? (
                  <ListChecks size={14} />
                ) : isGraphPath(p) ? (
                  <GitBranch size={14} />
                ) : (
                  <FileIcon path={p} size={14} />
                )}
                <span>{name}</span>
                <button
                  title={"Close " + name}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(p);
                  }}
                >
                  {docs[p]?.dirty ? (
                    <i className="dirty-dot" />
                  ) : (
                    <X size={13} />
                  )}
                </button>
              </div>
            );
          })}
        </div>
        <button title="New note" onClick={create}>
          <Plus size={17} />
        </button>
        <button
          title="Split right"
          aria-label="Split right"
          disabled={count >= paneLimit}
          onClick={() => dispatch({ type: "split", direction: "right", id })}
        >
          <Columns2 size={15} />
        </button>
        <button
          title="Split down"
          aria-label="Split down"
          disabled={count >= paneLimit}
          onClick={() => dispatch({ type: "split", direction: "down", id })}
        >
          <Rows2 size={15} />
        </button>
        {count > 1 && (
          <button
            title="Close pane"
            aria-label="Close pane"
            onClick={() => dispatch({ type: "closePane", id })}
          >
            <PanelTopClose size={15} />
          </button>
        )}
        {(!isTasks || count > 1) && (
          <button title="Toggle context panel" onClick={toggleContext}>
            <PanelRightClose size={16} />
          </button>
        )}
      </div>
      {active ? (
        <>
          <div className="note-toolbar">
            <div className="breadcrumbs">
              <button
                title="Go back"
                disabled={!pane.back.length}
                onClick={() => dispatch({ type: "back", id })}
              >
                <ArrowLeft size={15} />
              </button>
              <button
                title="Go forward"
                disabled={!pane.forward.length}
                onClick={() => dispatch({ type: "forward", id })}
              >
                <ArrowRight size={15} />
              </button>
              <span className="breadcrumb-folder">
                {isView(active) ? "Workspace" : folder(active) || vault.name}
              </span>
              <ChevronRight size={12} />
              {isView(active) ? (
                <span>{isTasks ? "Tasks" : "Connections"}</span>
              ) : (
                <button
                  className="breadcrumb-title"
                  onClick={() => rename(active)}
                >
                  {title(active)}
                </button>
              )}
            </div>
            {!isView(active) && (
              <div className="note-tools">
                <div className="mode-switch">
                  <button
                    title="Live preview"
                    aria-label="Live preview"
                    className={mode === "live" ? "active" : ""}
                    onClick={() => setMode("live")}
                  >
                    <Edit3 size={15} />
                  </button>
                  <button
                    title="Source view"
                    aria-label="Source view"
                    className={mode === "source" ? "active" : ""}
                    onClick={() => setMode("source")}
                  >
                    <Code2 size={15} />
                  </button>
                  <button
                    title="Split view"
                    aria-label="Split view"
                    className={mode === "split" ? "active" : ""}
                    onClick={() => setMode("split")}
                  >
                    <Columns2 size={15} />
                  </button>
                  <button
                    title="Reading view"
                    aria-label="Reading view"
                    className={mode === "read" ? "active" : ""}
                    onClick={() => setMode("read")}
                  >
                    <BookOpen size={15} />
                  </button>
                </div>
                <button
                  title="Bookmark note"
                  aria-label="Bookmark note"
                  className={
                    vault.settings.bookmarks.includes(active) ? "accent" : ""
                  }
                  onClick={() => toggleBookmark(active)}
                >
                  <Bookmark
                    size={16}
                    fill={
                      vault.settings.bookmarks.includes(active)
                        ? "currentColor"
                        : "none"
                    }
                  />
                </button>
                <button
                  title="Note actions"
                  aria-label="Note actions"
                  onClick={(e) => fileMenu(e, active)}
                >
                  <MoreHorizontal size={18} />
                </button>
              </div>
            )}
          </div>
          <div className="document-area">
            {isTasks ? (
              <TaskView
                notes={vault.notes}
                onOpen={openLine}
                onToggle={toggleTask}
                isPending={(p) => !!docs[p]?.dirty || pendingTasks.has(p)}
              />
            ) : isGraph ? (
              <Graph
                key={active}
                notes={vault.notes}
                onOpen={open}
                local={
                  active.startsWith("@local/") ? active.slice(7) : undefined
                }
              />
            ) : isImage ? (
              <div className="attachment-view">
                <img
                  src={"iridium://vault/" + encodeURIComponent(active)}
                  alt={title(active)}
                />
                <span>{active}</span>
              </div>
            ) : active && /\.(webm|mp3|wav|ogg|m4a)$/i.test(active) ? (
              <div className="attachment-view">
                <h2>{title(active)}</h2>
                <audio
                  controls
                  src={"iridium://vault/" + encodeURIComponent(active)}
                />
              </div>
            ) : active && /\.(mp4|mov)$/i.test(active) ? (
              <div className="attachment-view">
                <video
                  controls
                  src={"iridium://vault/" + encodeURIComponent(active)}
                  style={{ maxWidth: "100%", maxHeight: "90%" }}
                />
              </div>
            ) : isPdf ? (
              <iframe
                className="pdf-view"
                title={active}
                src={"iridium://vault/" + encodeURIComponent(active)}
              />
            ) : current ? (
              isCanvas && mode !== "source" ? (
                <Canvas
                  key={active}
                  value={current.content}
                  onChange={(s) => edit(active, s)}
                  onOpen={open}
                  entries={vault.entries}
                  ask={ask}
                />
              ) : isBase && mode !== "source" ? (
                <BaseView
                  key={active}
                  value={current.content}
                  notes={vault.notes}
                  onOpen={open}
                />
              ) : current.hash ? (
                <div className={"document-columns mode-" + mode}>
                  {mode !== "read" && (
                    <div className="source-pane">
                      <Editor
                        key={active}
                        ref={focused ? editor : undefined}
                        value={current.content}
                        change={current.change}
                        onChange={(s, change) => edit(active, s, change)}
                        onLink={link}
                        fontSize={vault.settings.fontSize}
                        lineNumbers={vault.settings.lineNumbers}
                        theme={vault.settings.theme}
                        spellcheck={vault.settings.spellcheck}
                        live={mode === "live"}
                        notePaths={notePaths}
                      />
                    </div>
                  )}
                  {(mode === "read" || mode === "split") && (
                    <div
                      className="reading-pane"
                      style={{ fontSize: vault.settings.fontSize }}
                    >
                      <Preview
                        drafts={docs}
                        notes={vault.notes}
                        text={current.content}
                        file={active}
                        entries={vault.entries}
                        onLink={link}
                        onChange={(s) => edit(active, s)}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="empty-state">
                  <File size={40} />
                  <h2>{base(active)}</h2>
                  <p>This attachment opens in your system application.</p>
                  <button
                    className="primary"
                    onClick={() => window.iridium.reveal(active)}
                  >
                    Show in folder
                  </button>
                </div>
              )
            ) : (
              <div className="empty-state">Opening note…</div>
            )}
          </div>
        </>
      ) : (
        <div className="empty-workspace">
          <Logo large />
          <h1>A new connection starts here.</h1>
          <p>Open a note, capture a thought, or explore your graph.</p>
          <div>
            <button className="primary" onClick={() => create()}>
              <Plus size={16} />
              Create a note
            </button>
            <button onClick={showSwitcher}>
              <Search size={16} />
              Find a note
            </button>
          </div>
          <small>
            Ctrl N to create · Ctrl O to switch · Ctrl P for commands
          </small>
        </div>
      )}
    </section>
  );
}
