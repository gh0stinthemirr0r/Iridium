const path = require("node:path");
const YAML = require("yaml");
const { resolveLink, prepareResolver, normalized } = require("./resolve.mjs");
// Keep the entire link and its destination separate. Rename can then edit the
// URL in place without reconstructing aliases, angle brackets or link titles.
function indexLinks(line, masked, offset, links) {
  const marker =
    /(!?)(?:\[\[([^\[\]|]+)(?:\|([^\[\]]*))?\]\]|\[([^\[\]]*)\]\()/dg;
  const destination =
    /[ \t]*(?:<([^<>]+)>|((?:[^\s()[\]\\]|\\.|[(][^()]*[)])+))(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*\)/dy;
  let m;
  while ((m = marker.exec(masked))) {
    let before = m.index;
    while (line[before - 1] === "\\") before--;
    if ((m.index - before) % 2) continue;
    const wiki = m[2] !== undefined;
    let range = m.indices[2];
    if (!wiki) {
      destination.lastIndex = marker.lastIndex;
      const dest = destination.exec(line);
      if (!dest) continue;
      range = dest.indices[1] || dest.indices[2];
      marker.lastIndex = destination.lastIndex;
    }
    const [start, end] = range;
    const target = line.slice(start, end);
    const raw = target.trim();
    if (!raw || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw)) continue;
    const destStart = offset + start + target.indexOf(raw);
    const alias = m.indices[wiki ? 3 : 4];
    links.push({
      raw,
      alias: alias && line.slice(...alias),
      embed: !!m[1],
      kind: wiki ? "wiki" : "markdown",
      start: offset + m.index,
      end: offset + marker.lastIndex,
      destStart,
      destEnd: destStart + raw.length,
    });
  }
}

function parseNote(file, text, stat, metadata) {
  let properties = metadata?.properties ?? {};
  const frontmatter = text.match(
    /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?<=\n)---[ \t]*(?:\r?\n|$)/,
  );
  if (frontmatter && !metadata) {
    try {
      const value = YAML.parse(frontmatter[1], { maxAliasCount: 50 });
      if (value && typeof value === "object" && !Array.isArray(value))
        properties = value;
    } catch {
      // Invalid metadata should not hide the body or turn YAML into tasks.
    }
  }
  const body = frontmatter?.[0].length ?? 0;
  const headings = metadata?.headings ?? [],
    tasks = [],
    links = [];
  const tags = new Set();
  let number = 0,
    fence = null,
    mathEnd = 0;
  // Count original lines once. The match index is a UTF-16 source offset,
  // including any preceding CRLFs, just like String.slice in the rename path.
  for (const match of text.matchAll(/([^\r\n]*)(?:\r\n?|\n|$)/g)) {
    number++;
    if (match.index < body || match.index < mathEnd) continue;
    const line = match[1];
    const marker = line.match(/^[ \t]*(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker?.[1].startsWith(fence) && !marker[2].trim()) fence = null;
      continue;
    }
    if (marker && (marker[1][0] === "~" || !marker[2].includes("`"))) {
      fence = marker[1];
      continue;
    }
    if (/^[ \t]*\$\$/.test(line)) {
      const close = text.indexOf("$$", match.index + line.indexOf("$$") + 2);
      if (close >= 0 && /^[ \t]*(?:\r?\n|$)/.test(text.slice(close + 2))) {
        mathEnd = close + 2;
        continue;
      }
    }
    // Always derive task lines and link offsets from the authoritative text.
    // Neither a stale nor a modified disk index can redirect a write.
    const heading = !metadata && line.match(/^ {0,3}(#{1,6})[ \t]+(\S.*)$/);
    if (heading)
      headings.push({
        level: heading[1].length,
        text: heading[2]
          .trimEnd()
          .replace(/[ \t]#+$/, "")
          .trimEnd(),
        line: number,
      });
    const task = line.match(/^[ \t]*[-*+][ \t]+\[([ xX])\](?:[ \t]+(.*)|$)/);
    if (task)
      tasks.push({ done: task[1] !== " ", text: task[2] ?? "", line: number });

    if (metadata && !line.includes("[")) continue;
    const masked = line.replace(/(?<![\\`])(`+)(?!`).*?(?<!`)\1(?!`)/g, (m) =>
      " ".repeat(m.length),
    );
    if (masked.includes("[")) indexLinks(line, masked, match.index, links);
    if (!metadata)
      for (const tag of masked.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu))
        tags.add(tag[1]);
  }

  const front = !metadata && properties.tags;
  const frontTags = Array.isArray(front)
    ? front
    : typeof front === "string"
      ? front.split(/[,\s]+/)
      : [];
  for (const tag of frontTags) {
    if (typeof tag !== "string" && typeof tag !== "number") continue;
    const value = String(tag).trim().replace(/^#/, "");
    if (value) tags.add(value);
  }
  const name = path.posix.basename(file).replace(/\.md$/i, "");
  const title = properties.title;
  return {
    path: file,
    name,
    title:
      (["string", "number"].includes(typeof title) && String(title)) || name,
    properties,
    tags: metadata?.tags ?? [...tags],
    headings,
    links,
    tasks,
    mtime: stat.mtimeMs,
    size: stat.size,
    words: metadata?.words ?? text.slice(body).match(/\S+/g)?.length ?? 0,
  };
}
module.exports = { parseNote, resolveLink, prepareResolver, normalized };
