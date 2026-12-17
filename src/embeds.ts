import type { Entry, FileData, Note } from "./types";

export type Drafts = Readonly<
  Record<string, Pick<FileData, "content" | "hash"> & { dirty: boolean }>
>;
type Source = { hash: string; content?: string };
export type EmbedCache = ReadonlyMap<string, Source>;
type Reader = (path: string) => Promise<FileData>;

export const embedDepth = 2;
const maxEmbeds = 32;
const sourceBudget = 8 * 1024 * 1024;
const parallelReads = 4;

// Click handlers live on the host preview. A link from another folder must
// keep the destination it resolved to in the embedded note.
export function embeddedLink(raw: string, target: string | null) {
  if (!target) return raw;
  const hash = raw.indexOf("#");
  return "/" + encodeURIComponent(target) + (hash < 0 ? "" : raw.slice(hash));
}

// Index metadata lazily. Opening an ordinary note doesn't need another walk
// of the vault, and panes using the same snapshot share the lookups.
function lookup<T extends { path: string }>() {
  const indexes = new WeakMap<T[], Map<string, T>>();
  return (items: T[], path: string) => {
    let index = indexes.get(items);
    if (!index) {
      index = new Map(items.map((item) => [item.path, item]));
      indexes.set(items, index);
    }
    return index.get(path);
  };
}
const findNote = lookup<Note>();
const findEntry = lookup<Entry>();

// Only actual wiki embed tokens request a source. Never fetch ordinary links
// or interpret examples inside fences and inline code as embeds.
export function planEmbeds(
  notes: Note[],
  entries: Entry[],
  drafts?: Drafts,
  cached: EmbedCache = new Map(),
) {
  const required = new Map<string, string>();
  let bytes = sourceBudget;
  let count = 0;

  function resolve(path: string, ancestors: readonly string[]) {
    if (
      ancestors.length > embedDepth ||
      ancestors.includes(path) ||
      count >= maxEmbeds
    )
      return;
    const note = findNote(notes, path);
    const entry = findEntry(entries, path);
    if (!note || entry?.type !== "file") return;
    const draft = drafts?.[path];
    const local = draft && (draft.dirty || draft.hash === note.hash);
    if (local && draft.dirty && draft.content.length > bytes) return;
    const size =
      local && draft.dirty ? new Blob([draft.content]).size : entry.size;
    if (size === undefined || size > bytes) return;
    // Charge every occurrence, even if multiple embeds reuse one file read.
    bytes -= size;
    count++;
    if (local) return { title: note.title, content: draft.content };
    required.set(path, note.hash);
    const source = cached.get(path);
    if (source?.hash === note.hash && source.content !== undefined)
      return { title: note.title, content: source.content };
  }

  function pending() {
    return [...required].some(
      ([path, hash]) => cached.get(path)?.hash !== hash,
    );
  }

  async function load(read: Reader, signal?: AbortSignal): Promise<EmbedCache> {
    const next = new Map<string, Source>();
    const jobs = required.entries();
    async function worker() {
      for (const [path, hash] of jobs) {
        if (signal?.aborted) return;
        const prior = cached.get(path);
        if (prior?.hash === hash) {
          next.set(path, prior);
          continue;
        }
        // A failed or changed file stays a link until its metadata changes.
        // This also prevents repeated failures from triggering a render loop.
        let content: string | undefined;
        try {
          const file = await read(path);
          if (file.path === path && file.hash === hash) content = file.content;
        } catch {
          // The note may have disappeared since the last index update.
        }
        if (signal?.aborted) return;
        next.set(path, { hash, content });
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(parallelReads, required.size) }, worker),
    );
    return next;
  }

  return { resolve, required, pending, load };
}
