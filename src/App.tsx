import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Bookmark,
  Braces,
  Calendar,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Clock,
  Columns2,
  Command,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Hash,
  History,
  Info,
  Link2,
  List,
  ListChecks,
  Maximize2,
  Minus,
  Network,
  PanelLeftClose,
  PanelRightClose,
  PanelTopClose,
  Paperclip,
  Plus,
  RefreshCw,
  Rows2,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { Slides, AudioRecorder } from "./Extras";
import type { EditorHandle } from "./Editor";
import { renderMarkdown } from "./Preview";
import { WorkspacePane } from "./WorkspacePane";
import { FileIcon, Logo } from "./WorkspaceIcons";
import { PaneTree } from "./PaneTree";
import {
  changeLayout,
  singlePane,
  listPanes,
  restoreLayout,
  serializeLayout,
  isGraphPath,
  isView,
  under,
} from "./panes";
import { paneLimit } from "../electron/layout.mjs";
import { useDocuments } from "./useDocuments";
import { base, title, folder, resolve, dateString } from "./utils";
import { useVaultSearch } from "./useVaultSearch";
import { GraphContext } from "./GraphContext";
import { LinkList } from "./LinkList";
import type {
  IndexUpdate,
  Snapshot,
  Settings,
  Revision,
  ViewMode,
} from "./types";
import { applyIndexUpdate } from "../electron/index-update.mjs";
import "./styles.css";
import "./panes.css";
const api = window.iridium;
type Ask = {
  title: string;
  value: string;
  description?: string;
  resolve: (v: string | null) => void;
};
export default function App() {
  const [vault, setVault] = useState<Snapshot | null>(null),
    [recent, setRecent] = useState<string[]>([]),
    [ready, setReady] = useState(false),
    [sidebar, setSidebar] = useState("files"),
    [treeScroll, setTreeScroll] = useState(0),
    [sideOpen, setSideOpen] = useState(true),
    [contextOpen, setContextOpen] = useState(true),
    [contextTab, setContextTab] = useState("links"),
    [query, setQuery] = useState(""),
    [collapsed, setCollapsed] = useState<Set<string>>(new Set()),
    [palette, setPalette] = useState<"commands" | "switcher" | null>(null),
    [paletteQuery, setPaletteQuery] = useState(""),
    [paletteIndex, setPaletteIndex] = useState(0),
    [settingsOpen, setSettingsOpen] = useState(false),
    [settingsTab, setSettingsTab] = useState("appearance"),
    [askState, setAskState] = useState<Ask | null>(null),
    [toast, setToast] = useState(""),
    [error, setError] = useState(""),
    [menu, setMenu] = useState<{ x: number; y: number; path: string } | null>(
      null,
    ),
    [history, setHistory] = useState<{
      path: string;
      items: Revision[];
    } | null>(null),
    [historySelected, setHistorySelected] = useState<Revision | null>(null),
    [trash, setTrash] = useState<
      { id: string; path: string; time: number }[] | null
    >(null),
    [version, setVersion] = useState(""),
    [busy, setBusy] = useState(""),
    [editorAction, setEditorAction] = useState<{
      id: string;
      path: string;
      line?: number;
      insert?: string;
    } | null>(null),
    [showProperties, setShowProperties] = useState(false),
    [feature, setFeature] = useState<"slides" | "audio" | null>(null);
  const [layout, dispatch] = useReducer(changeLayout, null, () => singlePane());
  const panes = useMemo(() => listPanes(layout.tree), [layout.tree]);
  const focused = panes.find((pane) => pane.id === layout.focused)!;
  const { active, mode } = focused;
  const vaultRef = useRef(vault),
    activeRef = useRef(active),
    editor = useRef<EditorHandle>(null),
    locked = useRef(false),
    layoutTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  vaultRef.current = vault;
  activeRef.current = active;
  const inform = useCallback((s: string) => {
    setToast(s);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 4500);
  }, []);
  const fail = useCallback(
    (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    [],
  );
  const {
    docs,
    docsRef,
    edit,
    loadDoc,
    evict,
    saveDoc,
    flush,
    syncDocs,
    toggleTask,
    pendingTasks,
    conflict,
    setConflict,
    updateDoc,
  } = useDocuments(fail);

  async function exclusive(label: string, work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    clearTimeout(layoutTimer.current);
    setBusy(label);
    try {
      await flush();
      await work();
    } catch (e) {
      fail(e);
    } finally {
      locked.current = false;
      setBusy("");
    }
  }

  const persistLayout = async () => {
    if (vault) await api.settings(serializeLayout(layout));
  };
  // Keep clean files only while visible. Background drafts stay resident
  // until their writes finish, including drafts awaiting conflict review.
  const syncTabs = useEffectEvent(() => {
    const keep = new Set(panes.map((pane) => pane.active));
    evict((path) => !keep.has(path) && !docsRef.current[path]?.dirty);
    for (const pane of panes) {
      if (pane.active && !isView(pane.active)) loadDoc(pane.active);
    }
  });
  useEffect(() => {
    syncTabs();
  }, [panes, docs]);

  const setMode = (next: ViewMode, id = focused.id) =>
    dispatch({ type: "mode", id, mode: next });
  const open = (path: string, id = focused.id) => {
    dispatch({ type: "open", id, path: path.replaceAll("\\", "/") });
  };
  const openLine = (path: string, line: number, id = focused.id) => {
    setEditorAction({ path, line, id });
    setMode("source", id);
    open(path, id);
  };
  const split = (direction: "right" | "down", id = focused.id) => {
    if (panes.length >= paneLimit)
      return inform("Close a pane before splitting again.");
    dispatch({ type: "split", id, direction });
  };
  const cyclePane = (step: number) => {
    const next =
      panes[(panes.indexOf(focused) + step + panes.length) % panes.length];
    const element = document.querySelector<HTMLElement>(
      '[data-pane="' + next.id + '"]',
    );
    (element?.querySelector<HTMLElement>(".cm-content") ?? element)?.focus();
  };
  const applyVault = async (v: Snapshot | null) => {
    if (!v) return;
    evict(() => true);
    setEditorAction(null);
    setCollapsed(new Set());
    setTreeScroll(0);
    setSidebar("files");
    setQuery("");
    setError("");
    setToast("");
    vaultRef.current = v;
    setVault(v);
    setRecent((r) => [v.root, ...r.filter((p) => p !== v.root)]);
    dispatch({ type: "restore", layout: restoreLayout(v, v.settings, true) });
  };
  const ask = (t: string, v = "", description?: string) =>
    new Promise<string | null>((resolve) =>
      setAskState({ title: t, value: v, description, resolve }),
    );
  const setSettings = async (p: Partial<Settings>) => {
    try {
      const s = await api.settings(p);
      setVault((v) => (v ? { ...v, settings: s } : v));
    } catch (e) {
      fail(e);
    }
  };
  const switchVault = (pick: () => Promise<Snapshot | null>) =>
    exclusive("Opening workspace…", async () => {
      await persistLayout();
      await applyVault(await pick());
    });
  const choose = () => switchVault(api.chooseVault);
  const create = async (ext = "md", dir = "") => {
    if (!vaultRef.current) return;
    const name = await ask(
      ext === "folder"
        ? "New folder"
        : ext === "canvas"
          ? "New canvas"
          : ext === "base"
            ? "New collection"
            : "New note",
      dir ? dir + "/" : "",
    );
    if (!name?.trim()) return;
    const input = name.trim().replaceAll("\\", "/");
    const p =
      ext === "folder" || input.toLowerCase().endsWith("." + ext)
        ? input
        : input + "." + ext;
    const content =
      ext === "canvas"
        ? '{"nodes":[],"edges":[]}'
        : ext === "base"
          ? "name: " +
            JSON.stringify(title(p)) +
            "\ncolumns: [title, tags, modified]\n"
          : "# " + title(p) + "\n\n";
    try {
      const created = await api.create(p, content, ext === "folder");
      if (ext !== "folder") {
        open(created);
        setMode(ext === "md" ? "source" : "read");
      }
      inform("Created " + base(p));
    } catch (e) {
      fail(e);
    }
  };
  const daily = async () => {
    const v = vaultRef.current;
    if (!v) return;
    const p =
      (v.settings.dailyFolder ? v.settings.dailyFolder + "/" : "") +
      dateString() +
      ".md";
    try {
      if (!v.entries.some((e) => e.path === p)) {
        let text =
          "# " + dateString() + "\n\n## Today\n\n- [ ] \n\n## Notes\n\n";
        const template = v.notes.find(
          (n) => n.path === v.settings.templateFolder + "/Daily note.md",
        );
        if (template) {
          const source = await api.read(template.path);
          if (vaultRef.current?.root !== v.root) return;
          text = source.content
            .replaceAll("{{date}}", dateString())
            .replaceAll("{{title}}", dateString());
        }
        await api.create(p, text);
      }
      open(p);
      setMode("source");
    } catch (e) {
      fail(e);
    }
  };
  const link = async (raw: string, id = focused.id, from = active) => {
    const v = vaultRef.current;
    if (!v || !from) return;
    if (/^(https?:|mailto:)/.test(raw)) {
      await api.external(raw);
      return;
    }
    const p = resolve(raw, from, v.entries);
    if (p) {
      if (raw.includes("#")) {
        const h = v.notes
          .find((n) => n.path === p)
          ?.headings.find(
            (h) => h.text.toLowerCase() === raw.split("#")[1].toLowerCase(),
          );
        if (h) return openLine(p, h.line, id);
      }
      open(p, id);
    } else {
      const n = await ask(
        "Create linked note",
        raw.split("#")[0].replace(/^\//, ""),
        "This link does not have a destination yet.",
      );
      if (n)
        try {
          const p = n.endsWith(".md") ? n : n + ".md";
          await api.create(p, "# " + title(p) + "\n\n");
          open(p, id);
          setMode("source", id);
        } catch (e) {
          fail(e);
        }
    }
  };
  const rename = async (p: string) => {
    setMenu(null);
    const next = await ask(
      "Rename or move",
      p,
      "Use a folder path to move the file. Links can be updated automatically.",
    );
    if (!next || next === p) return;
    await exclusive("Updating links…", async () => {
      const r = await api.rename(
        p,
        next,
        vaultRef.current!.settings.autoUpdateLinks,
      );
      evict((path) => under(path, p) || under(path, r.path));
      dispatch({ type: "remap", from: p, to: r.path });
      inform("Renamed · " + r.updated + " linked notes updated");
    });
  };
  const forgetPath = (p: string) => {
    evict((path) => under(path, p));
    dispatch({ type: "remap", from: p, to: null });
  };
  const remove = async (p: string) => {
    setMenu(null);
    const ok = await ask(
      "Move to trash",
      p,
      "Confirm the path below. Files can be restored from the trash.",
    );
    if (ok !== p) return;
    await exclusive("Moving to trash…", async () => {
      await api.remove(p);
      forgetPath(p);
      inform("Moved to recoverable trash");
    });
  };
  const closeTab = async (p: string, id = focused.id) => {
    try {
      while (docsRef.current[p]?.dirty) await saveDoc(p);
      dispatch({ type: "closeTab", id, path: p });
    } catch (e) {
      fail(e);
    }
  };
  const insert = async (text: string) => {
    const p = activeRef.current;
    if (!p || !docsRef.current[p]?.hash) return;
    setMode("source");
    setEditorAction({ id: focused.id, path: p, insert: text });
  };
  const insertTemplate = async () => {
    const v = vaultRef.current;
    if (!v) return;
    const names = v.notes.filter((n) =>
      n.path.startsWith(v.settings.templateFolder + "/"),
    );
    const name = await ask(
      "Insert template",
      names[0]?.path || "",
      "Enter the path of a note in your template folder.",
    );
    if (name) {
      const t = v.notes.find((n) => n.path === name);
      if (t) {
        const source = await api.read(t.path);
        if (vaultRef.current?.root !== v.root || activeRef.current !== active)
          return;
        await insert(
          source.content
            .replaceAll("{{date}}", dateString())
            .replaceAll("{{title}}", title(activeRef.current || "")),
        );
      } else inform("Template not found");
    }
  };
  const importFiles = async () => {
    try {
      const files = await api.importFiles();
      if (files.length) {
        await insert(files.map((p) => "![[" + p + "]]").join("\n"));
        inform(files.length + " attachments added");
      }
    } catch (e) {
      fail(e);
    }
  };
  const toggleBookmark = (p: string) => {
    const b = vaultRef.current?.settings.bookmarks || [];
    setSettings({
      bookmarks: b.includes(p) ? b.filter((v) => v !== p) : [...b, p],
    });
  };
  const showHistory = async () => {
    const path = activeRef.current;
    const root = vaultRef.current?.root;
    if (!path || !docsRef.current[path]?.hash) return;
    try {
      const items = await api.history(path);
      if (path === activeRef.current && root === vaultRef.current?.root) {
        setHistory({ path, items });
        setHistorySelected(null);
      }
    } catch (e) {
      fail(e);
    }
  };
  const exportNote = async () => {
    const p = activeRef.current;
    if (!p || !docsRef.current[p]) return;
    try {
      await saveDoc(p);
      if (
        await api.exportNote({
          title: title(p),
          html: await renderMarkdown(
            docsRef.current[p].content,
            p,
            vaultRef.current!.entries,
            vaultRef.current!.notes,
            docsRef.current,
          ),
        })
      )
        inform("Note exported");
    } catch (e) {
      fail(e);
    }
  };
  const commands = [
    {
      name: "Create a new note",
      hint: "Ctrl N",
      icon: FilePlus,
      run: () => create(),
    },
    { name: "Open today's daily note", hint: "", icon: Calendar, run: daily },
    {
      name: "Open tasks",
      hint: "",
      icon: ListChecks,
      run: () => open("@tasks"),
    },
    {
      name: "Open graph view",
      hint: "",
      icon: GitBranch,
      run: () => open("@graph"),
    },
    {
      name: "Open a random note",
      hint: "",
      icon: Sparkles,
      run: () => {
        const n = vault?.notes;
        if (n?.length) open(n[Math.floor(Math.random() * n.length)].path);
      },
    },
    {
      name: "Create a unique note",
      hint: "",
      icon: FilePlus,
      run: async () => {
        const p = new Date().toISOString().replace(/[-:TZ.]/g, "") + ".md";
        await api.create(p, "# " + dateString() + "\n\n");
        open(p);
        setMode("source");
      },
    },
    { name: "Live preview", hint: "", icon: Edit3, run: () => setMode("live") },
    {
      name: "Create a canvas",
      hint: "",
      icon: Network,
      run: () => create("canvas"),
    },
    {
      name: "Create a collection",
      hint: "",
      icon: Table2,
      run: () => create("base"),
    },
    { name: "Insert a template", hint: "", icon: Copy, run: insertTemplate },
    { name: "Add attachments", hint: "", icon: Paperclip, run: importFiles },
    {
      name: "Toggle source and reading view",
      hint: "Ctrl E",
      icon: BookOpen,
      run: () => setMode(mode === "read" ? "source" : "read"),
    },
    {
      name: "Toggle split view",
      hint: "",
      icon: Columns2,
      run: () => setMode(mode === "split" ? "read" : "split"),
    },
    {
      name: "Split right",
      hint: "Ctrl \\",
      icon: Columns2,
      run: () => split("right"),
    },
    {
      name: "Split down",
      hint: "Ctrl Shift \\",
      icon: Rows2,
      run: () => split("down"),
    },
    ...(panes.length > 1
      ? [
          {
            name: "Focus next pane",
            hint: "F6",
            icon: ArrowRight,
            run: () => requestAnimationFrame(() => cyclePane(1)),
          },
          {
            name: "Close pane",
            hint: "Merge tabs",
            icon: PanelTopClose,
            run: () => dispatch({ type: "closePane", id: focused.id }),
          },
        ]
      : []),
    {
      name: "Rebuild vault index",
      hint: "",
      icon: RefreshCw,
      run: () =>
        exclusive("Rebuilding index…", async () => {
          const result = await api.rebuildIndex();
          inform(
            result.available
              ? "Rebuilt the index for " + result.notes + " notes"
              : "Rebuilt in memory. The disk cache is unavailable.",
          );
        }),
    },
    {
      name: "Open local graph",
      hint: "",
      icon: Link2,
      run: () => active && !isView(active) && open("@local/" + active),
    },
    {
      name: "Show revision history",
      hint: "",
      icon: History,
      run: showHistory,
    },
    {
      name: "Export current note as HTML",
      hint: "",
      icon: Download,
      run: exportNote,
    },
    {
      name: "Export vault as ZIP",
      hint: "",
      icon: Download,
      run: async () => {
        await flush();
        if (await api.exportVault()) inform("Vault exported");
      },
    },
    {
      name: "Open recoverable trash",
      hint: "",
      icon: Trash2,
      run: async () => setTrash(await api.trash()),
    },
    {
      name: "Open vault folder",
      hint: "",
      icon: FolderOpen,
      run: () => api.revealVault(),
    },
    {
      name: "Toggle left sidebar",
      hint: "",
      icon: PanelLeftClose,
      run: () => setSideOpen((v) => !v),
    },
    {
      name: "Toggle context panel",
      hint: "",
      icon: PanelRightClose,
      run: () => setContextOpen((v) => !v),
    },
    {
      name: "Present note as slides",
      hint: "",
      icon: BookOpen,
      run: () => setFeature("slides"),
    },
    {
      name: "Record a voice note",
      hint: "",
      icon: Activity,
      run: () => setFeature("audio"),
    },
    {
      name: "Export current note as PDF",
      hint: "",
      icon: Download,
      run: async () => {
        if (!active || !current) return;
        await flush();
        if (
          await api.exportPdf({
            title: title(active),
            html: await renderMarkdown(
              current.content,
              active,
              vault!.entries,
              vault!.notes,
              docsRef.current,
            ),
          })
        )
          inform("PDF exported");
      },
    },
    {
      name: "Save workspace layout",
      hint: "",
      icon: Columns2,
      run: async () => {
        const name = await ask("Workspace layout name", "Writing");
        if (name && vault)
          await setSettings({
            workspaces: [
              ...(vault.settings.workspaces || []).filter(
                (w) => w.name !== name,
              ),
              { name, ...serializeLayout(layout) },
            ],
          });
      },
    },
    {
      name: "Restore workspace layout",
      hint: "",
      icon: Columns2,
      run: async () => {
        const layouts = vault?.settings.workspaces || [];
        if (!layouts.length) {
          inform("Save a workspace layout first");
          return;
        }
        const name = await ask(
          "Restore workspace layout",
          layouts[0].name,
          layouts.map((w) => w.name).join(", "),
        );
        const w = layouts.find((w) => w.name === name);
        if (w && vault)
          await exclusive("Restoring workspace…", async () => {
            dispatch({
              type: "restore",
              layout: restoreLayout(vault, w, false),
            });
          });
      },
    },
    {
      name: "Settings",
      hint: "Ctrl ,",
      icon: SettingsIcon,
      run: () => setSettingsOpen(true),
    },
    ...(vault?.settings.plugins || [])
      .filter((p) => p.enabled)
      .flatMap((p) =>
        p.commands.map((c) => ({
          name: p.name + ": " + c.name,
          hint: "Extension",
          icon: Braces,
          run: () => insert(c.insert.replaceAll("{{date}}", dateString())),
        })),
      ),
  ];
  const modalOpen = !!(
    busy ||
    askState ||
    palette ||
    settingsOpen ||
    conflict ||
    history ||
    trash ||
    showProperties ||
    feature
  );
  const onBeforeClose = useEffectEvent(() =>
    exclusive("Saving workspace…", async () => {
      // A preferences failure must not trap the user after their notes are safe.
      await persistLayout().catch(fail);
      await api.closeReady();
    }),
  );
  const onSnapshot = useEffectEvent((update: IndexUpdate) => {
    if (vaultRef.current?.root !== update.root) return;
    setVault((v) =>
      v?.root === update.root ? applyIndexUpdate(v, update) : v,
    );
    syncDocs(update);
  });
  useEffect(() => {
    api
      .init()
      .then(async (s) => {
        setVersion(s.version);
        setRecent(s.recent);
        await applyVault(s.vault);
      })
      .catch(fail)
      .finally(() => setReady(true));
    const off = api.onChanged(onSnapshot);
    const offIssue = api.onIssue(fail);
    const offClose = api.onBeforeClose(onBeforeClose);
    return () => {
      off();
      offIssue();
      offClose();
    };
  }, []);
  useEffect(() => {
    if (!vault || busy) return;
    layoutTimer.current = setTimeout(() => persistLayout().catch(fail), 500);
    return () => clearTimeout(layoutTimer.current);
  }, [layout, vault?.root, busy]);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (askState) {
        askState.resolve(null);
        setAskState(null);
      } else if (history) setHistory(null);
      else if (trash) setTrash(null);
      else if (showProperties) setShowProperties(false);
      else if (palette) setPalette(null);
      else if (settingsOpen) setSettingsOpen(false);
      else setMenu(null);
      return;
    }
    if (e.key === "F6" && !modalOpen && panes.length > 1) {
      e.preventDefault();
      cyclePane(e.shiftKey ? -1 : 1);
      return;
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.code === "Backslash" || e.key === "\\") {
      e.preventDefault();
      if (!modalOpen && vault) split(e.shiftKey ? "down" : "right");
      return;
    }
    const k = e.key.toLowerCase();
    if (
      !["n", "o", "p", "s", "e", "w", ","].includes(k) &&
      !(k === "f" && e.shiftKey)
    )
      return;
    e.preventDefault();
    if (modalOpen || !vault) return;
    if (k === "n") create();
    if (k === "o" || k === "p") {
      setPalette(k === "o" ? "switcher" : "commands");
      setPaletteQuery("");
      setPaletteIndex(0);
    }
    if (k === "s" && active) saveDoc(active).catch(fail);
    if (k === "e" && active && !isView(active))
      setMode(mode === "read" ? "source" : "read");
    if (k === "w" && active) closeTab(active);
    if (k === ",") setSettingsOpen(true);
    if (k === "f") {
      setSideOpen(true);
      setSidebar("search");
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = vault?.settings.theme || "dark";
    document.documentElement.style.setProperty(
      "--accent",
      vault?.settings.accent || "#aa9cff",
    );
  }, [vault?.settings.theme, vault?.settings.accent]);
  const treeEntries = useMemo(
    () =>
      vault?.entries.filter(
        (e) =>
          !e.path
            .split("/")
            .slice(0, -1)
            .some((_, i) =>
              collapsed.has(
                e.path
                  .split("/")
                  .slice(0, i + 1)
                  .join("/"),
              ),
            ),
      ) || [],
    [vault?.entries, collapsed],
  );
  const treeStart = Math.max(0, Math.floor(treeScroll / 34) - 5);
  const current = active ? docs[active] : null,
    currentNote = useMemo(
      () => vault?.notes.find((n) => n.path === active),
      [vault?.notes, active],
    ),
    notePaths = useMemo(
      () => vault?.notes.map((n) => n.path) || [],
      [vault?.notes],
    ),
    linkCount = useMemo(
      () =>
        vault?.notes.reduce(
          (count, n) => count + n.links.filter((l) => l.target).length,
          0,
        ) || 0,
      [vault?.notes],
    ),
    backlinks = useMemo(
      () =>
        active && !isView(active)
          ? vault?.notes.filter((n) =>
              n.links.some((l) => l.target === active),
            ) || []
          : [],
      [vault?.notes, active],
    ),
    results = useVaultSearch(
      sidebar === "search" && sideOpen ? vault : null,
      query,
    ),
    tags = useMemo(() => {
      const m = new Map<string, number>();
      for (const n of vault?.notes || [])
        for (const t of n.tags) m.set(t, (m.get(t) || 0) + 1);
      return [...m].sort((a, b) => b[1] - a[1]);
    }, [vault?.notes]);
  const paletteItems =
    palette === "switcher"
      ? vault?.entries
          .filter(
            (e) =>
              e.type === "file" &&
              e.path.toLowerCase().includes(paletteQuery.toLowerCase()),
          )
          .map((e) => ({
            name: title(e.path),
            hint: folder(e.path),
            icon: FileText,
            run: () => open(e.path),
          })) || []
      : commands.filter((c) =>
          c.name.toLowerCase().includes(paletteQuery.toLowerCase()),
        );
  const doCommand = (c: { run: () => unknown }) => {
    setPalette(null);
    Promise.resolve(c.run()).catch(fail);
  };
  const fileMenu = (e: React.MouseEvent, p: string) => {
    e.preventDefault();
    setMenu({
      x: Math.min(e.clientX, window.innerWidth - 230),
      y: Math.min(e.clientY, window.innerHeight - 310),
      path: p,
    });
  };
  useEffect(() => {
    if (!editorAction) return;
    if (
      editorAction.id !== focused.id ||
      editorAction.path !== active ||
      mode !== "source"
    ) {
      setEditorAction(null);
      return;
    }
    if (!current || !editor.current) return;
    if (editorAction.line) editor.current.line(editorAction.line);
    if (editorAction.insert) editor.current.insert(editorAction.insert);
    setEditorAction(null);
  }, [active, current, editorAction, mode, focused.id]);

  const isTasks = active === "@tasks",
    isGraph = active && isGraphPath(active);
  return (
    <div className="app" onClick={() => menu && setMenu(null)}>
      <header className="titlebar">
        <div className="brand">
          <Logo />
          <span>IRIDIUM</span>
          <span className="brand-divider" />
          <span className="titlebar-vault">
            {vault?.name || "Your connected workspace"}
          </span>
        </div>
        <div className="titlebar-center">
          {vault && (
            <>
              <span className="local-dot" />
              Local workspace
            </>
          )}
        </div>
        <div className="window-controls">
          <button title="Minimize" onClick={() => api.minimize()}>
            <Minus size={14} />
          </button>
          <button title="Maximize" onClick={() => api.maximize()}>
            <Maximize2 size={12} />
          </button>
          <button
            title="Close Iridium"
            className="window-close"
            onClick={() => api.close()}
          >
            <X size={16} />
          </button>
        </div>
      </header>
      {!vault ? (
        <div className="onboarding" inert={!ready || !!busy}>
          <div className="onboarding-glow" />
          <Logo large />
          <span className="eyebrow">A LITTLE SPACE TO THINK</span>
          <h1>Ideas belong together.</h1>
          <p>
            A private, connected workspace for your notes.
            <br />
            Plain files. Open possibilities.
          </p>
          <div className="onboarding-actions">
            <button className="primary" onClick={choose}>
              <FolderOpen size={18} />
              Open a folder
            </button>
            <button onClick={() => switchVault(api.demo)}>
              <Sparkles size={18} />
              Explore a sample workspace
            </button>
          </div>
          {recent.length > 0 && (
            <div className="recent-vaults">
              <span className="section-label">RECENT WORKSPACES</span>
              {recent.map((p) => (
                <button
                  key={p}
                  onClick={() => switchVault(() => api.openRecent(p))}
                >
                  <Folder size={16} />
                  <span>
                    {base(p.replaceAll("\\", "/"))}
                    <small>{p}</small>
                  </span>
                  <ArrowRight size={14} />
                </button>
              ))}
            </div>
          )}
          <div className="onboarding-footer">
            <ShieldCheck size={14} />
            Your files stay on your device. No account required.
          </div>
          {!ready && <p>Opening workspace…</p>}
        </div>
      ) : (
        <>
          <div className="workspace" inert={modalOpen}>
            <nav className="activity-rail">
              <div className="rail-top">
                {[
                  { id: "files", icon: FolderOpen, label: "Files" },
                  { id: "search", icon: Search, label: "Search notes" },
                  { id: "bookmarks", icon: Bookmark, label: "Bookmarks" },
                  { id: "tags", icon: Hash, label: "Tags" },
                ].map((x) => (
                  <button
                    key={x.id}
                    title={x.label}
                    aria-label={x.label}
                    className={sidebar === x.id && sideOpen ? "active" : ""}
                    onClick={() => {
                      setSidebar(x.id);
                      setSideOpen(true);
                    }}
                  >
                    <x.icon size={20} />
                  </button>
                ))}
                <span className="rail-divider" />
                <button
                  title="Tasks"
                  aria-label="Tasks"
                  className={isTasks ? "active" : ""}
                  onClick={() => open("@tasks")}
                >
                  <ListChecks size={20} />
                </button>
                <button
                  title="Graph view"
                  aria-label="Graph view"
                  className={active === "@graph" ? "active" : ""}
                  onClick={() => open("@graph")}
                >
                  <GitBranch size={20} />
                </button>
                <button
                  title="Today's daily note"
                  aria-label="Today's daily note"
                  onClick={daily}
                >
                  <Calendar size={20} />
                </button>
                <button
                  title="Command palette"
                  aria-label="Command palette"
                  onClick={() => {
                    setPalette("commands");
                    setPaletteQuery("");
                    setPaletteIndex(0);
                  }}
                >
                  <Command size={19} />
                </button>
              </div>
              <div className="rail-bottom">
                <button title="Add attachments" onClick={importFiles}>
                  <Paperclip size={19} />
                </button>
                <button
                  title="Settings"
                  aria-label="Settings"
                  onClick={() => setSettingsOpen(true)}
                >
                  <SettingsIcon size={19} />
                </button>
              </div>
            </nav>
            {sideOpen && (
              <aside className="sidebar">
                <div className="sidebar-header">
                  <span className="section-label">
                    {sidebar === "files"
                      ? "EXPLORER"
                      : sidebar === "search"
                        ? "SEARCH"
                        : sidebar === "bookmarks"
                          ? "BOOKMARKS"
                          : "TAGS"}
                  </span>
                  <button
                    title="Hide sidebar"
                    onClick={() => setSideOpen(false)}
                  >
                    <PanelLeftClose size={15} />
                  </button>
                </div>
                <button className="vault-picker" onClick={choose}>
                  <Logo />
                  <span>{vault.name}</span>
                  <ChevronDown size={14} />
                </button>
                {sidebar === "files" ? (
                  <>
                    <div className="file-actions">
                      <button
                        title="New note"
                        aria-label="New note"
                        onClick={() => create()}
                      >
                        <FilePlus size={15} />
                      </button>
                      <button
                        title="New folder"
                        onClick={() => create("folder")}
                      >
                        <FolderPlus size={15} />
                      </button>
                      <button
                        title="New canvas"
                        onClick={() => create("canvas")}
                      >
                        <Network size={15} />
                      </button>
                      <button
                        title="Collapse folders"
                        onClick={() =>
                          setCollapsed((c) =>
                            c.size
                              ? new Set()
                              : new Set(
                                  vault.entries
                                    .filter((e) => e.type === "folder")
                                    .map((e) => e.path),
                                ),
                          )
                        }
                      >
                        <List size={15} />
                      </button>
                      <span />
                      <button
                        title="Open vault folder"
                        onClick={() => api.revealVault()}
                      >
                        <ExternalLink size={14} />
                      </button>
                    </div>
                    <div
                      className="file-tree"
                      onScroll={(e) => setTreeScroll(e.currentTarget.scrollTop)}
                    >
                      <div
                        style={{
                          paddingTop: treeStart * 34,
                          paddingBottom:
                            Math.max(0, treeEntries.length - treeStart - 60) *
                            34,
                        }}
                      >
                        {treeEntries
                          .slice(treeStart, treeStart + 60)
                          .map((e) => (
                            <button
                              key={e.path}
                              className={`tree-row ${active === e.path ? "selected" : ""} ${e.type === "folder" ? "folder-row" : ""}`}
                              style={{
                                paddingLeft:
                                  12 + (e.path.split("/").length - 1) * 15,
                              }}
                              title={e.path}
                              onContextMenu={(event) => fileMenu(event, e.path)}
                              onClick={() => {
                                if (e.type === "folder")
                                  setCollapsed((c) => {
                                    const n = new Set(c);
                                    n.has(e.path)
                                      ? n.delete(e.path)
                                      : n.add(e.path);
                                    return n;
                                  });
                                else open(e.path);
                              }}
                            >
                              {e.type === "folder" ? (
                                <>
                                  {collapsed.has(e.path) ? (
                                    <ChevronRight size={13} />
                                  ) : (
                                    <ChevronDown size={13} />
                                  )}
                                  <Folder size={15} />
                                </>
                              ) : (
                                <>
                                  <span className="tree-spacer" />
                                  <FileIcon path={e.path} />
                                </>
                              )}
                              <span>
                                {e.type === "folder" ? e.name : title(e.path)}
                              </span>
                              {docs[e.path]?.dirty && (
                                <i className="dirty-dot" />
                              )}
                            </button>
                          ))}
                      </div>
                      {!vault.entries.length && (
                        <div className="sidebar-empty">
                          A fresh start.
                          <br />
                          <button onClick={() => create()}>
                            Create your first note
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                ) : sidebar === "search" ? (
                  <>
                    <div className="sidebar-search">
                      <Search size={15} />
                      <input
                        autoFocus
                        placeholder="Search your notes…"
                        aria-label="Search notes input"
                        maxLength={2048}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                      {query && (
                        <button onClick={() => setQuery("")}>
                          <X size={13} />
                        </button>
                      )}
                    </div>
                    <div className="search-hint">
                      Try <code>tag:ideas</code> or <code>path:Projects</code>
                    </div>
                    <div className="search-results">
                      <span className="section-label" role="status">
                        {!results
                          ? "Searching…"
                          : results.error ||
                            (results.items.length === 1
                              ? "1 NOTE"
                              : results.items.length +
                                (results.more ? "+ NOTES" : " NOTES"))}
                      </span>
                      {results?.items.map((r) => (
                        <button
                          key={r.path}
                          className="search-result"
                          title={r.path}
                          onClick={() => open(r.path)}
                        >
                          <span>
                            <FileText size={14} />
                            {r.title}
                          </span>
                          <small>{r.snippet}</small>
                        </button>
                      ))}
                    </div>
                  </>
                ) : sidebar === "bookmarks" ? (
                  <div className="bookmarks-list">
                    {vault.settings.bookmarks.map((p) => (
                      <button
                        key={p}
                        onClick={() => open(p)}
                        onContextMenu={(e) => fileMenu(e, p)}
                      >
                        <Bookmark size={14} />
                        <span>{title(p)}</span>
                      </button>
                    ))}
                    {!vault.settings.bookmarks.length && (
                      <div className="sidebar-empty">
                        <Bookmark size={26} />
                        <p>Keep important notes close.</p>
                        <small>
                          Use the bookmark button in a note's toolbar.
                        </small>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="tag-list">
                    {tags.map(([t, count]) => (
                      <button
                        key={t}
                        onClick={() => {
                          setQuery("tag:" + t);
                          setSidebar("search");
                        }}
                      >
                        <Hash size={14} />
                        <span>{t}</span>
                        <small>{count}</small>
                      </button>
                    ))}
                    {!tags.length && (
                      <div className="sidebar-empty">
                        Add #tags to your notes.
                      </div>
                    )}
                  </div>
                )}
                <div className="sidebar-bottom">
                  <button onClick={() => create()}>
                    <Plus size={16} />
                    New note<span>Ctrl N</span>
                  </button>
                  <small>
                    <span className="local-dot" /> {vault.notes.length} notes ·
                    stored locally
                  </small>
                </div>
              </aside>
            )}
            <main className="pane-workspace">
              <PaneTree
                key={vault.root}
                node={layout.tree}
                dispatch={dispatch}
                renderPane={(pane) => (
                  <WorkspacePane
                    pane={pane}
                    focused={pane.id === focused.id}
                    count={panes.length}
                    dispatch={dispatch}
                    vault={vault}
                    docs={docs}
                    notePaths={notePaths}
                    editor={editor}
                    showSidebar={sideOpen ? undefined : () => setSideOpen(true)}
                    toggleContext={() => setContextOpen((value) => !value)}
                    showSwitcher={() => {
                      setPalette("switcher");
                      setPaletteQuery("");
                      setPaletteIndex(0);
                    }}
                    create={() => create()}
                    closeTab={(p) => closeTab(p, pane.id)}
                    open={(p) => open(p, pane.id)}
                    openLine={(p, line) => openLine(p, line, pane.id)}
                    link={(raw) => link(raw, pane.id, pane.active)}
                    rename={rename}
                    toggleBookmark={toggleBookmark}
                    fileMenu={fileMenu}
                    ask={ask}
                    edit={edit}
                    pendingTasks={pendingTasks}
                    toggleTask={toggleTask}
                  />
                )}
              />
            </main>
            {contextOpen && (isGraph || (isTasks && panes.length > 1)) ? (
              <GraphContext notes={vault.notes} open={open} />
            ) : (
              contextOpen &&
              !isTasks && (
                <aside className="context-panel">
                  <div className="context-tabs">
                    {[
                      { id: "links", icon: Link2, name: "Links" },
                      { id: "outline", icon: List, name: "Outline" },
                      { id: "properties", icon: Info, name: "Properties" },
                    ].map((t) => (
                      <button
                        key={t.id}
                        className={contextTab === t.id ? "active" : ""}
                        title={t.name}
                        onClick={() => setContextTab(t.id)}
                      >
                        <t.icon size={15} />
                        {t.name}
                      </button>
                    ))}
                  </div>
                  {contextTab === "links" ? (
                    <>
                      <LinkList
                        key={active}
                        active={active || ""}
                        incoming={backlinks}
                        outgoing={currentNote?.links ?? []}
                        open={open}
                        follow={link}
                      />
                      {active && !isGraph && !isTasks && (
                        <button
                          className="local-graph-button"
                          onClick={() => open("@local/" + active)}
                        >
                          <GitBranch size={15} />
                          Explore local graph
                          <ArrowRight size={13} />
                        </button>
                      )}
                      <div className="context-tip">
                        <Sparkles size={16} />
                        <p>
                          Good ideas grow
                          <br />
                          through connections.
                        </p>
                      </div>
                    </>
                  ) : contextTab === "outline" ? (
                    <>
                      <div className="context-heading">ON THIS PAGE</div>
                      <div className="outline-list">
                        {currentNote?.headings.map((h, i) => (
                          <button
                            key={i}
                            style={{ paddingLeft: 14 + (h.level - 1) * 12 }}
                            onClick={() => openLine(currentNote.path, h.line)}
                          >
                            {h.text}
                          </button>
                        ))}
                      </div>
                      {!currentNote?.headings.length && (
                        <div className="context-empty">
                          Headings appear here as you write.
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="context-heading">NOTE PROPERTIES</div>
                      {currentNote ? (
                        <>
                          <div className="properties">
                            {Object.entries(currentNote.properties).map(
                              ([k, v]) => (
                                <div key={k}>
                                  <span>{k}</span>
                                  <strong>
                                    {Array.isArray(v)
                                      ? v.join(", ")
                                      : String(v)}
                                  </strong>
                                </div>
                              ),
                            )}
                            <div>
                              <span>Words</span>
                              <strong>{currentNote.words}</strong>
                            </div>
                            <div>
                              <span>Modified</span>
                              <strong>
                                {new Date(
                                  currentNote.mtime,
                                ).toLocaleDateString()}
                              </strong>
                            </div>
                          </div>
                          <button
                            className="property-edit"
                            onClick={() => setShowProperties(true)}
                          >
                            <Edit3 size={14} />
                            Edit frontmatter
                          </button>
                        </>
                      ) : (
                        <div className="context-empty">
                          Open a Markdown note to see properties.
                        </div>
                      )}
                    </>
                  )}
                </aside>
              )
            )}
          </div>
          <footer className="statusbar">
            <div>
              <ShieldCheck size={12} />
              <span>Local files</span>
              <span className="status-separator" />
              <span>{vault.notes.length} notes</span>
              <span>{linkCount} links</span>
            </div>
            <div>
              {current && (
                <>
                  <span>
                    {current.content.trim().split(/\s+/).filter(Boolean).length}{" "}
                    words
                  </span>
                  <span>{current.content.length} characters</span>
                  <span className={"save-status " + current.status}>
                    {current.status === "saved" ? (
                      <CheckCheck size={13} />
                    ) : current.status === "error" ? (
                      <Info size={13} />
                    ) : (
                      <Activity size={13} />
                    )}{" "}
                    {current.status === "saved"
                      ? "Saved locally"
                      : current.status === "saving"
                        ? "Saving…"
                        : current.status === "error"
                          ? "Save needs attention"
                          : "Unsaved changes"}
                  </span>
                </>
              )}
            </div>
          </footer>
        </>
      )}
      {busy && (
        <div className="modal-backdrop workspace-busy" role="status">
          {busy}
        </div>
      )}
      {toast && (
        <div className="toast">
          <Check size={16} />
          {toast}
          <button onClick={() => setToast("")}>
            <X size={13} />
          </button>
        </div>
      )}
      {error && (
        <div className="error-banner">
          <Info size={17} />
          <span>{error}</span>
          <button onClick={() => setError("")}>
            <X size={16} />
          </button>
        </div>
      )}
      {menu && (
        <div
          className="context-menu"
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <span className="menu-label">{base(menu.path)}</span>
          <button onClick={() => rename(menu.path)}>
            <Edit3 size={15} />
            Rename or move
          </button>
          <button
            onClick={() => {
              toggleBookmark(menu.path);
              setMenu(null);
            }}
          >
            <Bookmark size={15} />
            Toggle bookmark
          </button>
          <button
            onClick={() => {
              navigator.clipboard.writeText(
                "[[" + menu.path.replace(/\.md$/, "") + "]]",
              );
              setMenu(null);
              inform("Link copied");
            }}
          >
            <Copy size={15} />
            Copy internal link
          </button>
          <button
            onClick={() => {
              api.reveal(menu.path);
              setMenu(null);
            }}
          >
            <ExternalLink size={15} />
            Show in folder
          </button>
          {menu.path === active && (
            <>
              <button
                onClick={() => {
                  showHistory();
                  setMenu(null);
                }}
              >
                <History size={15} />
                Revision history
              </button>
              <button
                onClick={() => {
                  exportNote();
                  setMenu(null);
                }}
              >
                <Download size={15} />
                Export as HTML
              </button>
            </>
          )}
          <hr />
          <button className="danger" onClick={() => remove(menu.path)}>
            <Trash2 size={15} />
            Move to trash
          </button>
        </div>
      )}
      {palette && (
        <div className="modal-backdrop" onMouseDown={() => setPalette(null)}>
          <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
            <div className="palette-input">
              <Search size={21} />
              <input
                autoFocus
                aria-label={
                  palette === "commands" ? "Search commands" : "Find a note"
                }
                placeholder={
                  palette === "commands"
                    ? "What would you like to do?"
                    : "Find a note…"
                }
                value={paletteQuery}
                onChange={(e) => {
                  setPaletteQuery(e.target.value);
                  setPaletteIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setPaletteIndex((i) =>
                      Math.min(paletteItems.length - 1, i + 1),
                    );
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setPaletteIndex((i) => Math.max(0, i - 1));
                  }
                  if (e.key === "Enter" && paletteItems[paletteIndex]) {
                    e.preventDefault();
                    doCommand(paletteItems[paletteIndex]);
                  }
                }}
              />
              <kbd>esc</kbd>
            </div>
            <div className="palette-results">
              <span className="section-label">
                {palette === "commands" ? "COMMANDS" : "YOUR NOTES"}
              </span>
              {paletteItems.slice(0, 60).map((c, i) => (
                <button
                  className={paletteIndex === i ? "selected" : ""}
                  key={c.name + i}
                  onMouseEnter={() => setPaletteIndex(i)}
                  onClick={() => doCommand(c)}
                >
                  <c.icon size={17} />
                  <span>{c.name}</span>
                  <small>{c.hint}</small>
                </button>
              ))}
              {!paletteItems.length && (
                <p className="context-empty">
                  Nothing found. Try another search.
                </p>
              )}
            </div>
            <div className="palette-footer">
              <span>↑ ↓ navigate</span>
              <span>↵ select</span>
              <span>Iridium</span>
            </div>
          </div>
        </div>
      )}
      {askState && (
        <div className="modal-backdrop prompt-backdrop">
          <form
            className="dialog"
            onSubmit={(e) => {
              e.preventDefault();
              askState.resolve(askState.value);
              setAskState(null);
            }}
          >
            <div className="dialog-header">
              <h2>{askState.title}</h2>
              <button
                type="button"
                onClick={() => {
                  askState.resolve(null);
                  setAskState(null);
                }}
              >
                <X size={18} />
              </button>
            </div>
            {askState.description && <p>{askState.description}</p>}
            <input
              autoFocus
              aria-label={askState.title}
              value={askState.value}
              onChange={(e) =>
                setAskState({ ...askState, value: e.target.value })
              }
              onFocus={(e) => e.target.select()}
            />
            <div className="dialog-actions">
              <button
                type="button"
                onClick={() => {
                  askState.resolve(null);
                  setAskState(null);
                }}
              >
                Cancel
              </button>
              <button className="primary" type="submit">
                {askState.title === "Move to trash"
                  ? "Move to trash"
                  : "Continue"}
              </button>
            </div>
          </form>
        </div>
      )}
      {settingsOpen && vault && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setSettingsOpen(false)}
        >
          <div
            className="settings-dialog"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <aside>
              <Logo />
              <h2>Settings</h2>
              {["appearance", "editor", "files", "extensions", "about"].map(
                (t) => (
                  <button
                    key={t}
                    className={settingsTab === t ? "selected" : ""}
                    onClick={() => setSettingsTab(t)}
                  >
                    {t === "appearance" ? (
                      <Sparkles size={16} />
                    ) : t === "editor" ? (
                      <Type size={16} />
                    ) : t === "files" ? (
                      <Folder size={16} />
                    ) : t === "extensions" ? (
                      <Braces size={16} />
                    ) : (
                      <Info size={16} />
                    )}
                    <span>{t[0].toUpperCase() + t.slice(1)}</span>
                  </button>
                ),
              )}
              <small>IRIDIUM · {version}</small>
            </aside>
            <section>
              <button
                className="modal-close"
                title="Close settings"
                onClick={() => setSettingsOpen(false)}
              >
                <X size={20} />
              </button>
              <h1>{settingsTab[0].toUpperCase() + settingsTab.slice(1)}</h1>
              {settingsTab === "appearance" ? (
                <>
                  <p>Make room for your way of thinking.</p>
                  <div className="setting-row">
                    <div>
                      <strong>Color theme</strong>
                      <small>A quiet background for your ideas.</small>
                    </div>
                    <select
                      value={vault.settings.theme}
                      onChange={(e) =>
                        setSettings({
                          theme: e.target.value as "dark" | "light",
                        })
                      }
                    >
                      <option value="dark">Dark</option>
                      <option value="light">Light</option>
                    </select>
                  </div>
                  <div className="setting-row">
                    <div>
                      <strong>Accent color</strong>
                      <small>A little personality, thoughtfully applied.</small>
                    </div>
                    <div className="color-swatches">
                      {[
                        "#aa9cff",
                        "#79c9b7",
                        "#e4b47a",
                        "#e092ae",
                        "#7aa9df",
                      ].map((c) => (
                        <button
                          key={c}
                          title={c}
                          style={{ background: c }}
                          className={
                            vault.settings.accent === c ? "chosen" : ""
                          }
                          onClick={() => setSettings({ accent: c })}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="setting-row">
                    <div>
                      <strong>Text size</strong>
                      <small>{vault.settings.fontSize} pixels</small>
                    </div>
                    <input
                      aria-label="Text size"
                      type="range"
                      min="12"
                      max="24"
                      value={vault.settings.fontSize}
                      onChange={(e) =>
                        setSettings({ fontSize: Number(e.target.value) })
                      }
                    />
                  </div>
                </>
              ) : settingsTab === "editor" ? (
                <>
                  <p>Write comfortably, in plain Markdown.</p>
                  {[
                    {
                      key: "lineNumbers",
                      label: "Show line numbers",
                      detail: "Display line numbers in source mode.",
                    },
                    {
                      key: "spellcheck",
                      label: "Spell checking",
                      detail: "Use the system spell checker.",
                    },
                  ].map((s) => (
                    <div className="setting-row" key={s.key}>
                      <div>
                        <strong>{s.label}</strong>
                        <small>{s.detail}</small>
                      </div>
                      <button
                        role="switch"
                        aria-checked={!!vault.settings[s.key as keyof Settings]}
                        className={
                          "toggle " +
                          (vault.settings[s.key as keyof Settings] ? "on" : "")
                        }
                        onClick={() =>
                          setSettings({
                            [s.key]: !vault.settings[s.key as keyof Settings],
                          })
                        }
                      >
                        <span />
                      </button>
                    </div>
                  ))}
                  <div className="settings-note">
                    <Command size={18} />
                    <span>
                      Ctrl E switches source and reading modes. Ctrl F searches
                      within the editor. Ctrl Shift F searches your vault.
                    </span>
                  </div>
                </>
              ) : settingsTab === "files" ? (
                <>
                  <p>Your files, where you want them.</p>
                  <div className="setting-row">
                    <div>
                      <strong>Update links on rename</strong>
                      <small>Preserve connections when notes move.</small>
                    </div>
                    <button
                      role="switch"
                      aria-checked={vault.settings.autoUpdateLinks}
                      className={
                        "toggle " + (vault.settings.autoUpdateLinks ? "on" : "")
                      }
                      onClick={() =>
                        setSettings({
                          autoUpdateLinks: !vault.settings.autoUpdateLinks,
                        })
                      }
                    >
                      <span />
                    </button>
                  </div>
                  {[
                    { key: "dailyFolder", name: "Daily notes folder" },
                    { key: "templateFolder", name: "Templates folder" },
                    { key: "attachmentFolder", name: "Attachments folder" },
                  ].map((f) => (
                    <div className="setting-row" key={f.key}>
                      <strong>{f.name}</strong>
                      <input
                        aria-label={f.name}
                        value={String(vault.settings[f.key as keyof Settings])}
                        onChange={(e) =>
                          setSettings({ [f.key]: e.target.value })
                        }
                      />
                    </div>
                  ))}
                  <div className="setting-row">
                    <div>
                      <strong>Deleted files</strong>
                      <small>Recover files from this workspace.</small>
                    </div>
                    <button
                      onClick={async () => {
                        setTrash(await api.trash());
                        setSettingsOpen(false);
                      }}
                    >
                      Open trash
                    </button>
                  </div>
                  <div className="setting-row">
                    <strong>Vault backup</strong>
                    <button
                      onClick={async () => {
                        try {
                          await flush();
                          if (await api.exportVault()) inform("Vault exported");
                        } catch (e) {
                          fail(e);
                        }
                      }}
                    >
                      <Download size={14} />
                      Export ZIP
                    </button>
                  </div>
                </>
              ) : settingsTab === "extensions" ? (
                <>
                  <p>
                    Add declarative commands without running third-party code.
                  </p>
                  <div className="settings-note">
                    <ShieldCheck size={20} />
                    <span>
                      Iridium extensions insert text through named commands.
                      Obsidian JavaScript plugins are not compatible with this
                      version.
                    </span>
                  </div>
                  {vault.settings.plugins.map((p) => (
                    <div className="setting-row" key={p.id}>
                      <div>
                        <strong>{p.name}</strong>
                        <small>{p.commands.length} commands</small>
                      </div>
                      <button
                        role="switch"
                        aria-checked={p.enabled}
                        className={"toggle " + (p.enabled ? "on" : "")}
                        onClick={() =>
                          setSettings({
                            plugins: vault.settings.plugins.map((v) =>
                              v.id === p.id ? { ...v, enabled: !v.enabled } : v,
                            ),
                          })
                        }
                      >
                        <span />
                      </button>
                      <button
                        title="Remove extension"
                        onClick={() =>
                          setSettings({
                            plugins: vault.settings.plugins.filter(
                              (v) => v.id !== p.id,
                            ),
                          })
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                  <button
                    className="primary"
                    onClick={async () => {
                      const name = await ask(
                        "Extension name",
                        "My writing tools",
                      );
                      if (!name) return;
                      const command = await ask(
                        "Command name",
                        "Insert timestamp",
                      );
                      if (!command) return;
                      const text = await ask("Text to insert", "## {{date}}\n");
                      if (text === null) return;
                      setSettings({
                        plugins: [
                          ...vault.settings.plugins,
                          {
                            id: crypto.randomUUID(),
                            name,
                            enabled: true,
                            commands: [
                              {
                                name: command,
                                insert: text.replaceAll("\\n", "\n"),
                              },
                            ],
                          },
                        ],
                      });
                    }}
                  >
                    Create an extension
                  </button>
                </>
              ) : (
                <>
                  <Logo large />
                  <h2>Iridium</h2>
                  <p>A local workspace for connected thinking.</p>
                  <p>Version {version}</p>
                  <div className="settings-note">
                    Plain Markdown, local files, and rebuildable metadata. Use
                    your existing backup or folder synchronization tool for
                    off-device copies.
                  </div>
                  <p className="muted">
                    This release does not include hosted sync, hosted
                    publishing, or Obsidian plugin compatibility. See the
                    feature checklist in the project documentation for precise
                    coverage.
                  </p>
                </>
              )}
            </section>
          </div>
        </div>
      )}
      {conflict && (
        <div className="modal-backdrop">
          <div className="dialog conflict-dialog">
            <h2>
              {conflict.hash === null
                ? "This file was deleted"
                : "This note changed outside Iridium"}
            </h2>
            <p>
              {conflict.path} ·{" "}
              {conflict.hash === null
                ? "Your edits are still here. Recreate the file to keep them."
                : "Compare both versions before choosing what to save."}
            </p>
            <div className="conflict-columns">
              <div>
                <h3>Your version</h3>
                <pre>{docs[conflict.path]?.content}</pre>
              </div>
              {conflict.hash !== null && (
                <div>
                  <h3>Version on disk</h3>
                  <pre>{conflict.current}</pre>
                </div>
              )}
            </div>
            <div className="dialog-actions">
              <button onClick={() => setConflict(null)}>Keep editing</button>
              {conflict.hash === null ? (
                <button
                  className="danger"
                  onClick={() => {
                    forgetPath(conflict.path);
                    setConflict(null);
                    setError("");
                  }}
                >
                  Discard edits and close
                </button>
              ) : (
                <button
                  onClick={async () => {
                    try {
                      const file = await api.read(conflict.path);
                      if (file.hash !== conflict.hash) {
                        setConflict({
                          path: file.path,
                          current: file.content,
                          hash: file.hash,
                        });
                        return;
                      }
                      updateDoc(file.path, {
                        ...file,
                        dirty: false,
                        status: "saved",
                      });
                      setConflict(null);
                      setError("");
                    } catch (e) {
                      fail(e);
                    }
                  }}
                >
                  Use disk version
                </button>
              )}
              <button
                className="primary"
                onClick={async () => {
                  const p = conflict.path;
                  setConflict(null);
                  setError("");
                  try {
                    await saveDoc(p, conflict.hash);
                    inform(
                      conflict.hash === null
                        ? "File recreated"
                        : "Your version was saved. The previous version is in history.",
                    );
                  } catch (e) {
                    fail(e);
                  }
                }}
              >
                {conflict.hash === null ? "Recreate file" : "Save my version"}
              </button>
            </div>
          </div>
        </div>
      )}
      {history !== null && (
        <div className="modal-backdrop" onMouseDown={() => setHistory(null)}>
          <div
            className="history-dialog"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="dialog-header">
              <h2>Revision history</h2>
              <button onClick={() => setHistory(null)}>
                <X size={18} />
              </button>
            </div>
            <p>
              Local snapshots captured before changes are saved. Up to 60 per
              file.
            </p>
            <div className="history-body">
              <div>
                {history.items.map((r) => (
                  <button
                    key={r.id}
                    className={historySelected?.id === r.id ? "selected" : ""}
                    onClick={() => setHistorySelected(r)}
                  >
                    <Clock size={14} />
                    <span>
                      {new Date(r.time).toLocaleString()}
                      <small>{r.content.length} characters</small>
                    </span>
                  </button>
                ))}
              </div>
              <pre>
                {historySelected?.content ?? "Select a revision to preview."}
              </pre>
            </div>
            {!history.items.length && (
              <p className="context-empty">No earlier revisions yet.</p>
            )}
            <div className="dialog-actions">
              <button onClick={() => setHistory(null)}>Close</button>
              <button
                className="primary"
                disabled={!historySelected || history.path !== active}
                onClick={() => {
                  if (history.path === active && historySelected) {
                    edit(history.path, historySelected.content);
                    setHistory(null);
                    inform("Revision restored to the editor");
                  }
                }}
              >
                Restore revision
              </button>
            </div>
          </div>
        </div>
      )}
      {trash !== null && (
        <div className="modal-backdrop" onMouseDown={() => setTrash(null)}>
          <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
            <div className="dialog-header">
              <h2>Recoverable trash</h2>
              <button onClick={() => setTrash(null)}>
                <X size={18} />
              </button>
            </div>
            <p>Restore a deleted file to its original location.</p>
            <div className="trash-list">
              {trash.map((t) => (
                <div key={t.id}>
                  <FileText size={15} />
                  <span>
                    {t.path}
                    <small>{new Date(t.time).toLocaleString()}</small>
                  </span>
                  <button
                    onClick={async () => {
                      try {
                        await api.restoreTrash(t.id);
                        setTrash(await api.trash());
                        inform("Restored " + t.path);
                      } catch (e) {
                        fail(e);
                      }
                    }}
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
            {!trash.length && (
              <p className="context-empty">Your trash is empty.</p>
            )}
          </div>
        </div>
      )}
      {showProperties && current && active && (
        <div className="modal-backdrop">
          <form
            className="dialog"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const fm = String(data.get("frontmatter") || "").trim();
              const text = current.content.replace(
                /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,
                "",
              );
              edit(active, (fm ? "---\n" + fm + "\n---\n\n" : "") + text);
              setShowProperties(false);
            }}
          >
            <div className="dialog-header">
              <h2>Markdown properties</h2>
              <button type="button" onClick={() => setShowProperties(false)}>
                <X size={18} />
              </button>
            </div>
            <p>
              Edit YAML frontmatter. Arrays, dates, tags, and custom properties
              are supported.
            </p>
            <textarea
              name="frontmatter"
              aria-label="YAML frontmatter"
              rows={10}
              defaultValue={
                current.content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ||
                "tags: []"
              }
            />
            <div className="dialog-actions">
              <button type="button" onClick={() => setShowProperties(false)}>
                Cancel
              </button>
              <button type="submit" className="primary">
                Apply properties
              </button>
            </div>
          </form>
        </div>
      )}
      {feature === "slides" && current && active && vault && (
        <Slides
          text={current.content}
          file={active}
          vault={vault}
          onClose={() => setFeature(null)}
        />
      )}
      {feature === "audio" && (
        <AudioRecorder
          onClose={() => setFeature(null)}
          onSave={async (bytes) => {
            const p = await api.saveRecording(bytes);
            await insert("![[" + p + "]]");
            inform("Voice note saved");
          }}
        />
      )}
    </div>
  );
}
