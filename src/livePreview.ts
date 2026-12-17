import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { Range } from '@codemirror/state';

class TaskBox extends WidgetType {
  constructor(readonly checked: boolean, readonly position: number) { super(); }
  eq(other: TaskBox) { return this.checked === other.checked && this.position === other.position; }
  toDOM(view: EditorView) {
    const box = document.createElement('input');
    box.type = 'checkbox'; box.checked = this.checked; box.className = 'live-task-checkbox';
    box.setAttribute('aria-label', this.checked ? 'Mark task incomplete' : 'Mark task complete');
    box.addEventListener('mousedown', e => e.preventDefault());
    box.addEventListener('change', () => {
      const pos = this.position;
      // The widget is recreated whenever edits move its task.
      if (/^[ xX]$/.test(view.state.sliceDoc(pos, pos + 1)))
        view.dispatch({ changes: { from: pos, to: pos + 1, insert: box.checked ? 'x' : ' ' } });
    });
    return box;
  }
  ignoreEvent() { return true; }
}
class Bullet extends WidgetType {
  toDOM() { const el = document.createElement('span'); el.className = 'live-bullet'; el.textContent = '•'; return el; }
}
function decorate(view: EditorView): DecorationSet {
  const marks: Range<Decoration>[] = [];
  const tree = syntaxTree(view.state);
  const frontmatter = view.state.doc.toString().match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0].length || 0;
  const selected = (from: number, to: number) => view.hasFocus && view.state.selection.ranges.some(r => r.from <= to && r.to >= from);
  const codeAt = (pos: number) => {
    for (let node = tree.resolveInner(pos, 1); node; node = node.parent!)
      if (/^(FencedCode|CodeBlock|InlineCode)$/.test(node.name)) return true;
    return false;
  };
  const hide = (from: number, to: number) => { if (to > from) marks.push(Decoration.replace({}).range(from, to)); };
  for (let n = 1; n <= view.state.doc.lines; n++) {
    const line = view.state.doc.line(n);
    if (line.from < frontmatter || codeAt(line.from + Math.min(1, line.length))) continue;
    const active = selected(line.from, line.to);
    const h = line.text.match(/^(#{1,6})\s+/);
    if (h) {
      marks.push(Decoration.line({class: 'live-heading live-h' + h[1].length}).range(line.from));
      if (!active) hide(line.from, line.from + h[0].length);
    }
    const task = line.text.match(/^(\s*)([-+*])\s+\[([ xX])\](?:\s|$)/);
    if (task) {
      const start = line.from + task[1].length;
      const check = line.from + task[0].indexOf('[') + 1;
      marks.push(Decoration.replace({widget: new TaskBox(task[3].toLowerCase() === 'x', check)}).range(start, line.from + task[0].length));
      marks.push(Decoration.line({class: task[3].toLowerCase() === 'x' ? 'live-task done' : 'live-task'}).range(line.from));
    } else if (!active) {
      const bullet = line.text.match(/^(\s*)[-+*]\s+/);
      if (bullet) marks.push(Decoration.replace({widget:new Bullet()}).range(line.from + bullet[1].length, line.from + bullet[0].length));
    }
    if (/^\s*>/.test(line.text)) {
      marks.push(Decoration.line({class:'live-quote'}).range(line.from));
      if (!active) {const q=line.text.match(/^\s*>\s?/)!; hide(line.from,line.from+q[0].length);}
    }
    if (active) continue;
    for (const m of line.text.matchAll(/\[\[([^\]\n]+)\]\]|==([^=\n]+)==/g)) {
      const at=line.from+m.index!;
      if (codeAt(at)) continue;
      if (m[1]) {
        const alias=m[1].indexOf('|');
        hide(at,at+2+(alias>=0 ? alias+1 : 0));
        marks.push(Decoration.mark({class:'live-wikilink'}).range(at+2+(alias>=0?alias+1:0),at+m[0].length-2));
      } else { hide(at,at+2); marks.push(Decoration.mark({class:'live-highlight'}).range(at+2,at+m[0].length-2)); }
      hide(at+m[0].length-2,at+m[0].length);
    }
  }
  tree.iterate({enter(node) {
    if(node.from<frontmatter) return false;
    if(/^(FencedCode|CodeBlock)$/.test(node.name)) return false;
    const classes:Record<string,string>={StrongEmphasis:'live-bold',Emphasis:'live-italic',InlineCode:'live-code',Strikethrough:'live-strike'};
    const cls=classes[node.name];
    if(!cls || view.state.doc.lineAt(node.from).number!==view.state.doc.lineAt(node.to).number) return;
    marks.push(Decoration.mark({class:cls}).range(node.from,node.to));
    const line=view.state.doc.lineAt(node.from);
    if(!selected(line.from,line.to)) {
      for(let child=node.node.firstChild;child;child=child.nextSibling)
        if(/^(EmphasisMark|CodeMark|StrikethroughMark)$/.test(child.name)) hide(child.from,child.to);
    }
    if(node.name==='InlineCode') return false;
  }});
  return Decoration.set(marks,true);
}
export const livePreview = ViewPlugin.fromClass(class {
  decorations:DecorationSet;
  constructor(view:EditorView) {this.decorations=decorate(view);}
  update(u:ViewUpdate) {if(u.docChanged||u.selectionSet||u.viewportChanged||u.focusChanged) this.decorations=decorate(u.view);}
},{decorations:v=>v.decorations});
