import { useRef, useState } from "react";
import { setTaskDone, type Task } from "./tasks";
import type { FileData, IndexUpdate, Note } from "./types";
import type { EditorChange } from "./Editor";

type Doc = FileData & {
  change?: EditorChange;
  dirty: boolean;
  status: "saved" | "dirty" | "saving" | "error";
};
type Conflict = { path: string; current: string; hash: string | null };
const api = window.iridium;

function saved({ path, content, hash, mtime }: FileData): Doc {
  return { path, content, hash, mtime, dirty: false, status: "saved" };
}

export function useDocuments(fail: (error: unknown) => void) {
  const [docs, setDocs] = useState<Record<string, Doc>>({});
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const conflict = conflicts[0] ?? null;
  function setConflict(next: Conflict | null) {
    setConflicts((queue) => {
      if (!next) return queue.filter((item) => item.path !== conflict?.path);
      if (!queue.some((item) => item.path === next.path))
        return [...queue, next];
      return queue.map((item) => (item.path === next.path ? next : item));
    });
  }
  const [pendingTasks, setPendingTasks] = useState<Set<string>>(new Set());
  const docsRef = useRef(docs);
  const reads = useRef(new Map<string, Promise<void>>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const saving = useRef(new Map<string, Promise<void>>());
  const taskWrites = useRef(new Map<string, Promise<void>>());

  function replace(next: Record<string, Doc>) {
    docsRef.current = next;
    setDocs(next);
  }

  function updateDoc(p: string, patch: Partial<Doc>) {
    if (!docsRef.current[p]) return;
    const current = docsRef.current[p];
    const change = "content" in patch ? patch.change : current.change;
    replace({ ...docsRef.current, [p]: { ...current, ...patch, change } });
  }

  function evict(matches: (path: string) => boolean) {
    for (const p of reads.current.keys()) {
      if (matches(p)) reads.current.delete(p);
    }
    const remove = Object.keys(docsRef.current).filter(matches);
    if (!remove.length) return;
    setConflicts((queue) =>
      queue.length
        ? queue.filter((item) => !remove.includes(item.path))
        : queue,
    );
    const next = { ...docsRef.current };
    for (const p of remove) {
      clearTimeout(timers.current.get(p));
      timers.current.delete(p);
      delete next[p];
    }
    replace(next);
  }

  function loadDoc(p: string, refresh = false) {
    const previous = docsRef.current[p];
    if (!refresh && previous) return;
    if (!refresh && reads.current.has(p)) return reads.current.get(p);
    if (!/\.(md|canvas|base|txt|json|css|csv)$/i.test(p)) {
      replace({
        ...docsRef.current,
        [p]: saved({ path: p, content: "", hash: "", mtime: 0 }),
      });
      return;
    }
    // An evicted tab or a newer read invalidates this request, including
    // across vaults that happen to contain identically named files.
    const request = api
      .read(p)
      .then((file) => {
        if (reads.current.get(p) === request && docsRef.current[p] === previous)
          replace({ ...docsRef.current, [p]: saved(file) });
      })
      .catch((e) => {
        if (reads.current.get(p) === request && !previous) fail(e);
      })
      .finally(() => {
        if (reads.current.get(p) === request) reads.current.delete(p);
      });
    reads.current.set(p, request);
    return request;
  }

  function syncDocs(snapshot: IndexUpdate) {
    const indexed = new Map(snapshot.notes.map((n) => [n.path, n.hash]));
    const modified = new Map(snapshot.entries.map((e) => [e.path, e.mtime]));
    for (const [path, doc] of Object.entries(docsRef.current)) {
      if (doc.dirty || saving.current.has(path) || !doc.hash) continue;
      const hash = indexed.get(path);
      if (
        hash
          ? hash !== doc.hash
          : modified.has(path) && modified.get(path) !== doc.mtime
      )
        loadDoc(path, true);
    }
    // Supersede a first read that raced a notification before the document
    // was installed in the cache. Never replace a user's unsaved edits.
    for (const path of reads.current.keys()) {
      if (!docsRef.current[path] && modified.has(path)) loadDoc(path, true);
    }
  }

  async function saveDoc(
    p: string,
    expectedHash?: string | null,
  ): Promise<void> {
    while (saving.current.has(p)) await saving.current.get(p);
    const d = docsRef.current[p];
    if (!d?.dirty) return;
    clearTimeout(timers.current.get(p));
    timers.current.delete(p);
    updateDoc(p, { status: "saving" });
    const run = api
      .save({
        path: p,
        content: d.content,
        expectedHash: expectedHash === undefined ? d.hash : expectedHash,
      })
      .then((r) => {
        if (r.conflict) {
          setConflict({ path: p, current: r.current || "", hash: r.hash });
          throw new Error("Resolve the external edit before continuing.");
        }
        const dirty = docsRef.current[p]?.content !== d.content;
        updateDoc(p, {
          hash: r.hash!,
          mtime: r.mtime!,
          dirty,
          status: dirty ? "dirty" : "saved",
        });
      })
      .catch((error) => {
        updateDoc(p, { status: "error" });
        throw error;
      })
      .finally(() => saving.current.delete(p));
    saving.current.set(p, run);
    return run;
  }

  async function flush() {
    await Promise.all(taskWrites.current.values());
    for (const p of Object.keys(docsRef.current))
      while (docsRef.current[p]?.dirty) await saveDoc(p);
  }

  function edit(p: string, text: string, change?: EditorChange) {
    if (!docsRef.current[p]) return;
    updateDoc(p, { content: text, change, dirty: true, status: "dirty" });
    clearTimeout(timers.current.get(p));
    timers.current.set(
      p,
      setTimeout(() => saveDoc(p).catch(fail), 1200),
    );
  }

  function toggleTask(note: Note, task: Task) {
    const { path, hash } = note;
    if (taskWrites.current.has(path)) return;
    const changed =
      "This task has changed. Review the source note and try again.";
    const write = (async () => {
      // A task may belong to a note that has never been opened. Validate
      // both the freshly read bytes and any draft created during that read.
      const file = await api.read(path);
      const doc = docsRef.current[path];
      if (
        !hash ||
        file.hash !== hash ||
        (doc && (doc.dirty || doc.hash !== hash))
      ) {
        throw new Error(changed);
      }
      const content = setTaskDone(file.content, task.line, !task.done);
      if (!content || content === file.content) throw new Error(changed);
      const result = await api.save({ path, content, expectedHash: hash });
      if (result.conflict)
        throw new Error(path + " changed on disk. No task was updated.");
    })()
      .catch(fail)
      .finally(() => {
        taskWrites.current.delete(path);
        setPendingTasks(new Set(taskWrites.current.keys()));
      });
    taskWrites.current.set(path, write);
    setPendingTasks(new Set(taskWrites.current.keys()));
  }

  return {
    docs,
    docsRef,
    conflict,
    setConflict,
    updateDoc,
    loadDoc,
    syncDocs,
    evict,
    saveDoc,
    flush,
    edit,
    toggleTask,
    pendingTasks,
  };
}
