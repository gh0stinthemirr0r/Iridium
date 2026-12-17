import {
  useEffect,
  useLayoutEffect,
  useRef,
  useImperativeHandle,
  forwardRef,
} from "react";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  drawSelection,
} from "@codemirror/view";
import {
  EditorState,
  Annotation,
  Compartment,
  Transaction,
  type ChangeSet,
  type Text,
} from "@codemirror/state";
import {
  defaultKeymap,
  history,
  historyKeymap,
  undoDepth,
  redoDepth,
  indentWithTab,
  undo,
  redo,
} from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import {
  syntaxHighlighting,
  defaultHighlightStyle,
  bracketMatching,
  indentOnInput,
} from "@codemirror/language";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { autocompletion } from "@codemirror/autocomplete";
import { livePreview } from "./livePreview";
const external = Annotation.define<boolean>();
export type EditorChange = { before: Text; changes: ChangeSet };
export type EditorHandle = {
  insert: (s: string) => void;
  line: (n: number) => void;
  focus: () => void;
  undo: () => void;
  redo: () => void;
};
export const Editor = forwardRef<
  EditorHandle,
  {
    value: string;
    change?: EditorChange;
    onChange: (s: string, change: EditorChange) => void;
    onLink: (s: string) => void;
    fontSize: number;
    lineNumbers: boolean;
    theme: string;
    spellcheck: boolean;
    live?: boolean;
    notePaths?: string[];
  }
>((props, ref) => {
  const container = useRef<HTMLDivElement>(null),
    view = useRef<EditorView | null>(null),
    latest = useRef(props),
    config = useRef(new Compartment()),
    undoHistory = useRef(new Compartment());
  latest.current = props;
  const appearance = () => [
    ...(latest.current.live ? [livePreview] : []),
    EditorView.theme(
      {
        "&": {
          height: "100%",
          background: "transparent",
          color: "var(--text)",
          fontSize: latest.current.fontSize + "px",
        },
        ".cm-scroller": {
          fontFamily: "var(--font-editor)",
          lineHeight: "1.8",
          overflow: "auto",
        },
        ".cm-content": {
          padding: "30px 32px 120px",
          caretColor: "var(--accent)",
          minHeight: "100%",
        },
        ".cm-line": { padding: "0" },
        ".cm-gutters": {
          background: "transparent",
          color: "var(--faint)",
          border: "none",
          paddingLeft: "12px",
        },
        ".cm-activeLine": { background: "var(--hover)" },
        ".cm-activeLineGutter": { background: "transparent" },
        ".cm-cursor": { borderLeftColor: "var(--accent)" },
        "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
          background: "var(--selection) !important",
        },
        ".cm-panels": { background: "var(--panel)", color: "var(--text)" },
        ".cm-search input": {
          background: "var(--background)",
          color: "var(--text)",
          border: "1px solid var(--border)",
        },
      },
      { dark: latest.current.theme === "dark" },
    ),
    ...(latest.current.lineNumbers ? [lineNumbers()] : []),
    EditorView.contentAttributes.of({
      spellcheck: String(latest.current.spellcheck),
      "aria-label": "Note editor",
    }),
  ];
  useEffect(() => {
    if (!container.current) return;
    const v = new EditorView({
      parent: container.current,
      state: EditorState.create({
        doc: props.value,
        extensions: [
          autocompletion({
            override: [
              (context) => {
                const before = context.matchBefore(/\[\[[^\]\n]*/);
                if (!before) return null;
                return {
                  from: before.from + 2,
                  options: (latest.current.notePaths || []).map((p) => ({
                    label: p.replace(/\.md$/, ""),
                    type: "text",
                    apply: p.replace(/\.md$/, "") + "]]",
                  })),
                };
              },
            ],
          }),
          undoHistory.current.of(history()),
          drawSelection(),
          highlightActiveLine(),
          indentOnInput(),
          bracketMatching(),
          highlightSelectionMatches(),
          markdown({ codeLanguages: languages }),
          syntaxHighlighting(defaultHighlightStyle),
          keymap.of([
            indentWithTab,
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
          ]),
          EditorView.lineWrapping,
          config.current.of(appearance()),
          EditorView.updateListener.of((u) => {
            if (
              u.docChanged &&
              !u.transactions.some((t) => t.annotation(external))
            )
              latest.current.onChange(
                u.state.doc.sliceString(
                  0,
                  u.state.doc.length,
                  latest.current.value.includes("\r\n") ? "\r\n" : "\n",
                ),
                { before: u.startState.doc, changes: u.changes },
              );
          }),
          EditorView.domEventHandlers({
            click: (e, v) => {
              if (!e.ctrlKey && !e.metaKey) return false;
              const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
              if (pos == null) return false;
              const line = v.state.doc.lineAt(pos);
              const re = /\[\[([^\]]+)\]\]|\[[^\]]*\]\(([^)]+)\)/g;
              let m;
              while ((m = re.exec(line.text)))
                if (
                  pos - line.from >= m.index &&
                  pos - line.from <= m.index + m[0].length
                ) {
                  latest.current.onLink((m[1] || m[2]).split("|")[0]);
                  return true;
                }
              return false;
            },
          }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    const v = view.current;
    if (!v) return;
    const annotations = [external.of(true), Transaction.addToHistory.of(false)];
    // An undo that restores deleted text cannot reliably be mapped through
    // a second replacement of that text. Keep history local to the writer.
    const resetHistory = () => {
      if (!undoDepth(v.state) && !redoDepth(v.state)) return;
      v.dispatch({ effects: undoHistory.current.reconfigure([]) });
      v.dispatch({ effects: undoHistory.current.reconfigure(history()) });
    };
    // Preserve the exact offsets for multi-cursor edits and repeated text.
    if (props.change?.before.eq(v.state.doc)) {
      props.change.changes.iterChangedRanges((start, end) => {
        if (start !== end) resetHistory();
      });
      v.dispatch({ changes: props.change.changes, annotations });
      return;
    }
    const before = v.state.doc.toString();
    const after = props.value.replace(/\r\n?/g, "\n");
    if (before === after) return;
    // File reloads, checkbox changes and batched edits can arrive without
    // a matching CodeMirror transaction. Preserve unchanged text at both ends.
    const limit = Math.min(before.length, after.length);
    let from = 0,
      tail = 0;
    while (from < limit && before[from] === after[from]) from++;
    while (
      tail < limit - from &&
      before[before.length - 1 - tail] === after[after.length - 1 - tail]
    )
      tail++;
    if (before.length - tail > from) resetHistory();
    v.dispatch({
      changes: {
        from,
        to: before.length - tail,
        insert: after.slice(from, after.length - tail),
      },
      annotations,
    });
  }, [props.value, props.change]);
  useEffect(() => {
    view.current?.dispatch({
      effects: config.current.reconfigure(appearance()),
    });
  }, [
    props.theme,
    props.fontSize,
    props.lineNumbers,
    props.spellcheck,
    props.live,
  ]);
  useImperativeHandle(ref, () => ({
    insert: (s) => {
      const v = view.current;
      if (v) {
        v.dispatch(v.state.replaceSelection(s));
        v.focus();
      }
    },
    line: (n) => {
      const v = view.current;
      if (v) {
        const line = v.state.doc.line(
          Math.min(Math.max(1, n), v.state.doc.lines),
        );
        v.dispatch({
          selection: { anchor: line.from },
          effects: EditorView.scrollIntoView(line.from, { y: "center" }),
        });
        v.focus();
      }
    },
    focus: () => view.current?.focus(),
    undo: () => {
      if (view.current) undo(view.current);
    },
    redo: () => {
      if (view.current) redo(view.current);
    },
  }));
  return <div className="editor-host" ref={container} />;
});
