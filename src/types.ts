export type Entry = {
  path: string;
  name: string;
  type: "file" | "folder";
  size?: number;
  mtime?: number;
};
export type Link = {
  raw: string;
  alias?: string;
  embed: boolean;
  kind: "wiki" | "markdown";
  start: number;
  end: number;
  target: string | null;
};
export type Note = {
  path: string;
  hash: string;
  name: string;
  title: string;
  properties: Record<string, unknown>;
  tags: string[];
  headings: { level: number; text: string; line: number }[];
  links: Link[];
  tasks: { done: boolean; text: string; line: number }[];
  mtime: number;
  words: number;
};
export type ViewMode = "source" | "read" | "split" | "live";
export type Pane = {
  kind: "pane";
  id: string;
  tabs: string[];
  active: string | null;
  mode: ViewMode;
  back: string[];
  forward: string[];
};
export type Branch = {
  kind: "branch";
  id: string;
  direction: "right" | "down";
  ratio: number;
  first: PaneNode;
  second: PaneNode;
};
export type PaneNode = Pane | Branch;
export type PaneLayout = { tree: PaneNode; focused: string };
export type SavedLayout = {
  tabs: string[];
  active: string | null;
  paneLayout?: PaneLayout | null;
};
export type Settings = SavedLayout & {
  theme: "dark" | "light";
  fontSize: number;
  lineNumbers: boolean;
  spellcheck: boolean;
  autoUpdateLinks: boolean;
  dailyFolder: string;
  templateFolder: string;
  attachmentFolder: string;
  bookmarks: string[];
  plugins: Plugin[];
  accent: string;
  sidebarWidth: number;
  workspaces: (SavedLayout & { name: string })[];
};
export type Plugin = {
  id: string;
  name: string;
  enabled: boolean;
  commands: { name: string; insert: string }[];
};
export type Snapshot = {
  root: string;
  name: string;
  entries: Entry[];
  notes: Note[];
  settings: Settings;
  indexedAt: number;
};
export type IndexUpdate =
  | Snapshot
  | (Pick<Snapshot, "entries" | "notes" | "root" | "indexedAt"> & {
      partial: true;
    });
export type FileData = {
  path: string;
  content: string;
  hash: string;
  mtime: number;
};
export type Revision = {
  id: string;
  path: string;
  time: number;
  content: string;
};
export type SaveResult = {
  path?: string;
  hash: string | null;
  mtime?: number;
  conflict?: boolean;
  current?: string;
};
export type SearchResult = {
  items: { path: string; title: string; snippet: string }[];
  more: boolean;
};
export interface API {
  saveRecording(b: number[]): Promise<string>;
  exportPdf(d: { title: string; html: string }): Promise<string | null>;
  init(): Promise<{
    vault: Snapshot | null;
    recent: string[];
    version: string;
  }>;
  chooseVault(): Promise<Snapshot | null>;
  openRecent(p: string): Promise<Snapshot>;
  demo(): Promise<Snapshot>;
  read(p: string): Promise<FileData>;
  search(query: string): Promise<SearchResult | null>;
  rebuildIndex(): Promise<{ notes: number; available: boolean }>;
  save(d: {
    path: string;
    content: string;
    expectedHash?: string | null;
  }): Promise<SaveResult>;
  create(p: string, t?: string, f?: boolean): Promise<string>;
  rename(
    a: string,
    b: string,
    l: boolean,
  ): Promise<{ path: string; updated: number }>;
  remove(p: string): Promise<string>;
  history(p: string): Promise<Revision[]>;
  trash(): Promise<{ id: string; path: string; time: number }[]>;
  restoreTrash(id: string): Promise<string>;
  settings(p: Partial<Settings>): Promise<Settings>;
  importFiles(): Promise<string[]>;
  reveal(p: string): Promise<void>;
  revealVault(): Promise<void>;
  external(url: string): Promise<void>;
  minimize(): Promise<void>;
  maximize(): Promise<void>;
  close(): Promise<void>;
  closeReady(): Promise<void>;
  exportVault(): Promise<string | null>;
  exportNote(d: { title: string; html: string }): Promise<string | null>;
  onChanged(fn: (s: IndexUpdate) => void): () => void;
  onIssue(fn: (m: string) => void): () => void;
  onBeforeClose(fn: () => void): () => void;
}
declare global {
  interface Window {
    iridium: API;
  }
}
