import { useEffect, useMemo, useRef, useState } from "react";
import MarkdownIt from "markdown-it";
import taskLists from "markdown-it-task-lists";
import footnote from "markdown-it-footnote";
import DOMPurify from "dompurify";
import katex from "katex";
import "katex/dist/katex.min.css";
import type { Entry, Note } from "./types";
import { resolve } from "./utils";
import { setTaskDone } from "./tasks";
import {
  embedDepth,
  embeddedLink,
  planEmbeds,
  type Drafts,
  type EmbedCache,
} from "./embeds";

const noNotes: Note[] = [];

// Rendering is synchronous, including checkbox line mapping. Each pass
// discovers any missing sources for the next level of note embeds.
function renderPass(
  text: string,
  file: string,
  entries: Entry[],
  embeds: ReturnType<typeof planEmbeds>,
  ancestors = [file],
  editable = false,
) {
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: true,
    breaks: false,
  })
    .use(taskLists, { enabled: false })
    .use(footnote);
  const nested = ancestors.length > 1;
  // Start with read-only checkboxes. Only enable tasks with a matching line
  // in this document, leaving embeds, slides and exports untouched.
  if (editable) {
    md.core.ruler.after("github-task-lists", "task-lines", (state) => {
      const lines = state.src.split("\n");
      for (const token of state.tokens) {
        const box = token.children?.[0];
        if (
          !token.map ||
          box?.type !== "html_inline" ||
          !box.content.startsWith('<input class="task-list-item-checkbox"')
        )
          continue;
        const index = token.map[0];
        if (setTaskDone(lines[index] ?? "", 1, true) === null) continue;
        const label = md.utils.escapeHtml(token.content.trim());
        box.content = box.content.replace(
          'disabled=""',
          () => `data-task-line="${index + 1}" aria-label="${label}"`,
        );
      }
    });
  }
  md.inline.ruler.before("link", "wiki", (state, silent) => {
    const match = state.src.slice(state.pos).match(/^(!?)\[\[([^\]\n]+)\]\]/);
    if (!match) return false;
    if (!silent) {
      const [raw, alias] = match[2].split("|");
      const target = resolve(raw, file, entries);
      const t = state.push("wiki", "", 0);
      t.meta = { raw, alias, target, embed: !!match[1] };
    }
    state.pos += match[0].length;
    return true;
  });
  md.renderer.rules.wiki = (tokens, i) => {
    const { raw, alias, target, embed } = tokens[i].meta as {
      raw: string;
      alias?: string;
      target: string | null;
      embed: boolean;
    };
    const label = md.utils.escapeHtml(alias || raw);
    if (embed && target && /\.(png|jpe?g|webp|gif|svg)$/i.test(target))
      return `<img src="iridium://vault/${encodeURIComponent(target)}" alt="${label}"/>`;
    if (embed && target && /\.(webm|mp3|wav|ogg|m4a)$/i.test(target))
      return `<audio controls src="iridium://vault/${encodeURIComponent(target)}"></audio>`;
    if (embed && target && /\.(mp4|mov)$/i.test(target))
      return `<video controls src="iridium://vault/${encodeURIComponent(target)}"></video>`;
    if (embed && target) {
      const note = embeds.resolve(target, ancestors);
      if (note)
        return `<section class="note-embed"><div class="embed-title">${md.utils.escapeHtml(note.title)}</div>${renderPass(note.content, target, entries, embeds, [...ancestors, target])}</section>`;
    }
    const href = nested ? embeddedLink(raw, target) : raw;
    return `<a href="#" data-link="${md.utils.escapeHtml(href)}" class="wiki-link ${target ? "" : "unresolved"}">${embed ? "↗ " : ""}${label}</a>`;
  };
  const image = md.renderer.rules.image!;
  md.renderer.rules.image = (tokens, i, opts, env, self) => {
    const src = String(tokens[i].attrGet("src") || "");
    if (!/^(https?:|data:)/i.test(src)) {
      const p = resolve(src, file, entries);
      if (p)
        tokens[i].attrSet("src", "iridium://vault/" + encodeURIComponent(p));
    }
    return image(tokens, i, opts, env, self);
  };
  const linkOpen =
    md.renderer.rules.link_open || ((t, i, o, _e, s) => s.renderToken(t, i, o));
  md.renderer.rules.link_open = (tokens, i, o, e, s) => {
    const href = String(tokens[i].attrGet("href") || "");
    if (!/^(https?:|mailto:|#)/.test(href)) {
      tokens[i].attrSet(
        "data-link",
        nested ? embeddedLink(href, resolve(href, file, entries)) : href,
      );
      tokens[i].attrSet("href", "#");
    }
    return linkOpen(tokens, i, o, e, s);
  };
  // Parse display math in place. Inserting synthetic fence lines would shift
  // token maps and make checkboxes below the equation write to the wrong line.
  md.block.ruler.before(
    "fence",
    "display-math",
    (state, start, end, silent) => {
      const first = state.bMarks[start] + state.tShift[start];
      if (!state.src.startsWith("$$", first)) return false;
      const close = state.src.indexOf("$$", first + 2);
      if (close < 0 || close >= state.eMarks[end - 1]) return false;
      let last = start;
      while (state.eMarks[last] < close) last++;
      if (state.src.slice(close + 2, state.eMarks[last]).trim()) return false;
      if (silent) return true;
      const token = state.push("fence", "code", 0);
      token.info = "math";
      token.content = state.src.slice(first + 2, close);
      state.line = last + 1;
      token.map = [start, state.line];
      return true;
    },
    { alt: ["paragraph"] },
  );
  md.inline.ruler.before("escape", "math", (state, silent) => {
    if (state.src[state.pos] !== "$") return false;
    const marker = state.src.startsWith("$$", state.pos) ? "$$" : "$";
    const start = state.pos + marker.length;
    const end = state.src.indexOf(marker, start);
    if (end < 0 || state.src.slice(start, end).includes("\n")) return false;
    if (!silent) {
      const t = state.push("math", "", 0);
      t.markup = marker;
      t.content = state.src.slice(start, end);
    }
    state.pos = end + marker.length;
    return true;
  });
  md.renderer.rules.math = (t, i) =>
    katex.renderToString(t[i].content, {
      displayMode: t[i].markup === "$$",
      throwOnError: false,
    });
  md.inline.ruler.before("emphasis", "highlight", (state, silent) => {
    const m = state.src.slice(state.pos).match(/^==([^=\n]+)==/);
    if (!m) return false;
    if (!silent) {
      const t = state.push("highlight", "", 0);
      t.content = m[1];
    }
    state.pos += m[0].length;
    return true;
  });
  md.renderer.rules.highlight = (t, i) =>
    "<mark>" + md.utils.escapeHtml(t[i].content) + "</mark>";
  md.core.ruler.after("inline", "callouts", (state) => {
    for (let i = 0; i < state.tokens.length - 2; i++) {
      if (state.tokens[i].type !== "blockquote_open") continue;
      const inline = state.tokens[i + 2];
      if (inline?.type !== "inline") continue;
      const match = inline.content.match(/^\[!([A-Za-z]+)\][+-]?\s*([^\n]*)/);
      if (!match) continue;
      state.tokens[i].attrSet(
        "class",
        "callout callout-" + match[1].toLowerCase(),
      );
      inline.content =
        (match[2] || match[1]) + inline.content.slice(match[0].length);
      inline.children = [];
      state.md.inline.parse(
        inline.content,
        state.md,
        state.env,
        inline.children,
      );
    }
  });
  md.renderer.rules.heading_open = (tokens, i, opts, _env, self) => {
    const text = tokens[i + 1]?.content || "";
    tokens[i].attrSet(
      "id",
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .replace(/^-|-$/g, ""),
    );
    return self.renderToken(tokens, i, opts);
  };
  const clean = text.replace(
    /^\uFEFF?---[ \t]*\r?\n[\s\S]*?(?<=\n)---[ \t]*(?:\r?\n|$)/,
    (header) => header.replace(/[^\r\n]/g, ""),
  );
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (t, i, o, e, s) =>
    t[i].info.trim() === "math"
      ? katex.renderToString(t[i].content, {
          displayMode: true,
          throwOnError: false,
        })
      : fence(t, i, o, e, s);
  return DOMPurify.sanitize(md.render(clean), {
    ADD_ATTR: ["data-link", "class", "checked", "disabled"],
    ADD_URI_SAFE_ATTR: ["src"],
    ALLOW_UNKNOWN_PROTOCOLS: true,
  });
}

// Exports need the final markup before handing it to the native dialog.
export async function renderMarkdown(
  text: string,
  file: string,
  entries: Entry[],
  notes: Note[] = noNotes,
  drafts?: Drafts,
): Promise<string> {
  let cache: EmbedCache = new Map();
  for (let level = 0; ; level++) {
    const embeds = planEmbeds(notes, entries, drafts, cache);
    const html = renderPass(text, file, entries, embeds);
    if (!embeds.pending() || level >= embedDepth) return html;
    cache = await embeds.load(window.iridium.read);
  }
}

export function Preview({
  text,
  file,
  entries,
  onLink,
  onChange,
  notes = noNotes,
  drafts,
}: {
  text: string;
  file: string;
  entries: Entry[];
  onLink: (s: string) => void;
  onChange?: (s: string) => void;
  notes?: Note[];
  drafts?: Drafts;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const editable = !!onChange;
  const [cache, setCache] = useState<EmbedCache>(() => new Map());
  const referencedDrafts = text.includes("![[") ? drafts : undefined;
  const { html, embeds } = useMemo(() => {
    const embeds = planEmbeds(notes, entries, referencedDrafts, cache);
    return {
      html: renderPass(text, file, entries, embeds, [file], editable),
      embeds,
    };
  }, [text, file, entries, notes, editable, referencedDrafts, cache]);
  // Keep in-flight reads alive while typing around unchanged embeds. When a
  // target, hash or host changes, discard stale replies and prune old text.
  const requests = JSON.stringify([file, ...embeds.required]);
  useEffect(() => {
    if (!embeds.pending() && embeds.required.size === cache.size) return;
    const controller = new AbortController();
    embeds.load(window.iridium.read, controller.signal).then((next) => {
      if (!controller.signal.aborted) setCache(next);
    });
    return () => controller.abort();
  }, [requests]);
  useEffect(() => {
    let cancel = false;
    const blocks = ref.current?.querySelectorAll("code.language-mermaid");
    if (blocks?.length)
      import("mermaid").then(async ({ default: mermaid }) => {
        mermaid.initialize({
          startOnLoad: false,
          theme: "dark",
          securityLevel: "strict",
        });
        for (const [i, el] of [...blocks].entries()) {
          try {
            const result = await mermaid.render(
              "diagram-" + crypto.randomUUID() + "-" + i,
              el.textContent || "",
            );
            if (!cancel && el.parentElement)
              el.parentElement.innerHTML = DOMPurify.sanitize(result.svg, {
                USE_PROFILES: { svg: true, svgFilters: true },
              });
          } catch {
            if (!cancel) el.parentElement?.classList.add("diagram-error");
          }
        }
      });
    return () => {
      cancel = true;
    };
  }, [html]);
  return (
    <article
      ref={ref}
      className="markdown-preview"
      onClick={(e) => {
        const target = e.target as HTMLElement;
        const a = target.closest("a");
        if (a) {
          e.preventDefault();
          const link = a.getAttribute("data-link");
          if (link) onLink(link);
          else {
            const href = a.getAttribute("href") || "";
            if (href.startsWith("#")) {
              const id = href.slice(1);
              if (id)
                (a.closest(".note-embed") ?? ref.current)
                  ?.querySelector("#" + CSS.escape(id))
                  ?.scrollIntoView();
            } else window.iridium.external(href).catch(() => {});
          }
        }
        if (
          target instanceof HTMLInputElement &&
          target.type === "checkbox" &&
          target.dataset.taskLine &&
          onChange
        ) {
          const changed = setTaskDone(
            text,
            Number(target.dataset.taskLine),
            target.checked,
          );
          if (changed === null) e.preventDefault();
          else onChange(changed);
        }
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
