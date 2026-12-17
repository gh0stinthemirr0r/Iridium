// In-memory Bloom filter per file. A missing trigram rules a file out.
// A positive result must always be verified against the source on disk.
function hashAt(text, i) {
  let h = Math.imul(text.charCodeAt(i), 16777619) ^ text.charCodeAt(i + 1);
  h = Math.imul(h, 16777619) ^ text.charCodeAt(i + 2);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

function makeFilter(content) {
  const text = content.toLowerCase();
  const bytes = Math.min(4096, Math.max(64, Math.ceil(text.length / 3)));
  const bits = new Uint8Array(bytes);
  for (let i = 0; i + 2 < text.length; i++) {
    const hash = hashAt(text, i);
    bits[(hash >>> 3) % bytes] |= 1 << (hash & 7);
  }
  return bits;
}

function possible(bits, text) {
  for (let i = 0; i + 2 < text.length; i++) {
    const hash = hashAt(text, i);
    if (!(bits[(hash >>> 3) % bits.length] & (1 << (hash & 7)))) return false;
  }
  return true;
}

function parseQuery(query) {
  const metadata = [],
    text = [];
  const terms = query.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  for (let term of terms) {
    const negate = term.startsWith("-");
    if (negate) term = term.slice(1);
    const colon = term.indexOf(":");
    const op = colon > 0 ? term.slice(0, colon) : "";
    const lower = (s) => s.replace(/^"|"$/g, "").toLowerCase();
    const value = lower(term.slice(colon + 1));
    const includes = (s) => s.toLowerCase().includes(value);
    let match;
    switch (op) {
      case "tag":
        match = (n) =>
          n.tags.some((tag) =>
            tag.toLowerCase().includes(value.replace(/^#/, "")),
          );
        break;
      case "file":
        match = (n) => includes(n.name);
        break;
      case "path":
        match = (n) => includes(n.path);
        break;
      case "task":
      case "task-done":
      case "task-todo":
        match = (n) =>
          n.tasks.some(
            (t) =>
              (op === "task" || t.done === (op === "task-done")) &&
              includes(t.text),
          );
        break;
      default:
        text.push({
          value: op === "content" ? value : lower(term),
          bodyOnly: op === "content",
          negate,
        });
        continue;
    }
    metadata.push((n) => match(n) !== negate);
  }
  return { metadata, text };
}

function excerpt(content, lower, terms) {
  for (const { value, negate } of terms) {
    if (negate || !value) continue;
    let i = lower.indexOf(value);
    if (i < 0) continue;
    // Unicode case conversion may expand one character into two.
    if (lower.length !== content.length) {
      let sourceOffset = 0,
        foldedOffset = 0;
      for (const point of content) {
        foldedOffset += point.toLowerCase().length;
        if (foldedOffset > i) break;
        sourceOffset += point.length;
      }
      i = sourceOffset;
    }
    const from = Math.max(content.lastIndexOf("\n", i) + 1, i - 48);
    return content
      .slice(from, from + 160)
      .split(/\r?\n/, 1)[0]
      .trim();
  }
}

async function matchNote({ note, filter }, terms, read) {
  if (!terms.metadata.every((test) => test(note))) return;
  const title = note.title.toLowerCase();
  let needsRead = false;
  for (const { value, bodyOnly, negate } of terms.text) {
    if (!bodyOnly && title.includes(value)) {
      if (negate) return;
    } else if (!possible(filter, value)) {
      if (!negate) return;
    } else needsRead = true;
  }
  let snippet;
  if (needsRead) {
    const content = await read(note);
    if (content == null) return;
    const lower = content.toLowerCase();
    for (const { value, bodyOnly, negate } of terms.text) {
      if (
        ((!bodyOnly && title.includes(value)) || lower.includes(value)) ===
        negate
      )
        return;
    }
    snippet = excerpt(content, lower, terms.text);
  }
  return { path: note.path, title: note.title, snippet: snippet || note.path };
}

// Each batch yields to filesystem updates and newer searches. Check one extra
// match to report truncation without reading the rest of a very broad query.
async function searchNotes(records, query, read, cancelled = () => false) {
  const terms = parseQuery(query);
  const sorted = [...records].sort(
    (a, b) =>
      b.note.mtime - a.note.mtime || a.note.path.localeCompare(b.note.path),
  );
  const items = [];
  for (let start = 0, batchIndex = 0; start < sorted.length; batchIndex++) {
    if (cancelled()) return null;
    // Bound both pending handles and source bytes for multi-megabyte notes.
    let end = start,
      bytes = 0;
    while (end < sorted.length && end - start < 16) {
      const size = sorted[end].note.size || 0;
      if (end > start && bytes + size > 8 * 1024 * 1024) break;
      bytes += size;
      end++;
    }
    const batch = sorted.slice(start, end);
    start = end;
    const matches = await Promise.all(
      batch.map((record) => matchNote(record, terms, read)),
    );
    if (cancelled()) return null;
    for (const match of matches) {
      if (!match) continue;
      if (items.length === 200) return { items, more: true };
      items.push(match);
    }
    if (batchIndex % 32 === 0)
      await new Promise((resolve) => setImmediate(resolve));
  }
  return cancelled() ? null : { items, more: false };
}
module.exports = { makeFilter, searchNotes };
