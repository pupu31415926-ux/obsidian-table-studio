import { EditorState, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { blockEl, blocksOf, tableEl, type Block } from './markdown';
import { MarkdownView, TFile, type Plugin } from './obsidian';

/* A miniature Obsidian: notes in memory, panes with a reading view or a CodeMirror 6 Live Preview, and the events between them. */

type Handler = (...args: never[]) => unknown;

class Events {
  private readonly handlers = new Map<string, Set<Handler>>();
  on(name: string, fn: Handler): { off(): void } {
    const set = this.handlers.get(name) ?? new Set();
    this.handlers.set(name, set.add(fn));
    return { off: () => set.delete(fn) };
  }
  trigger(name: string, ...args: unknown[]): void { for (const fn of Array.from(this.handlers.get(name) ?? [])) (fn as (...a: unknown[]) => unknown)(...args); }
  count(): number { return Array.from(this.handlers.values()).reduce((n, s) => n + s.size, 0); }
}

class Vault extends Events {
  readonly files = new Map<string, { file: TFile; text: string }>();
  getAbstractFileByPath(path: string): TFile | null { return this.files.get(path)?.file ?? null; }
  async cachedRead(f: TFile): Promise<string> { const x = this.files.get(f.path); if (!x) throw new Error('ENOENT'); return x.text; }
  async process(f: TFile, fn: (s: string) => string): Promise<string> { this.write(f.path, fn(await this.cachedRead(f))); return this.files.get(f.path)!.text; }
  write(path: string, text: string): void {
    const had = this.files.get(path);
    if (had?.text === text) return;
    if (had) had.text = text; else this.files.set(path, { file: new TFile(path), text });
    this.trigger(had ? 'modify' : 'create', this.files.get(path)!.file);
  }
  rename(from: string, to: string): void {
    const x = this.files.get(from)!;
    this.files.delete(from);
    x.file.path = to;
    this.files.set(to, x);
    this.trigger('rename', x.file, from);
  }
  delete(path: string): void { const x = this.files.get(path)!; this.files.delete(path); this.trigger('delete', x.file); }
}

/** Live Preview table. Editing a cell keeps the DOM and patches the cell, as Obsidian does; other changes rebuild it. */
class TableWidget extends WidgetType {
  constructor(readonly text: string) { super(); }
  override eq(o: TableWidget): boolean { return o.text === this.text; }
  override toDOM(view: EditorView): HTMLElement {
    const el = view.dom.ownerDocument.createElement('div');
    el.className = 'cm-embed-block cm-table-widget markdown-rendered';
    const table = tableEl(view.dom.ownerDocument, this.text, true);
    table.className = 'table-editor';
    el.createDiv({ cls: 'table-wrapper' }).append(table);
    return el;
  }
  override updateDOM(dom: HTMLElement): boolean {
    const now = Array.from(dom.querySelectorAll('tr'), (tr) => Array.from(tr.querySelectorAll('.table-cell-wrapper')));
    const next = Array.from(tableEl(dom.ownerDocument, this.text, true).rows, (tr) => Array.from(tr.querySelectorAll('.table-cell-wrapper')));
    if (now.length !== next.length || now.some((r, i) => r.length !== next[i].length)) return false;
    now.forEach((r, i) => r.forEach((c, j) => { if (c.innerHTML !== next[i][j].innerHTML) c.innerHTML = next[i][j].innerHTML; }));
    return true;
  }
  override ignoreEvent(): boolean { return true; }
}

function tableDecorations(state: EditorState): DecorationSet {
  const marks: Range<Decoration>[] = [];
  for (const b of blocksOf(state.doc.toString())) {
    if (b.kind === 'table') marks.push(Decoration.replace({ widget: new TableWidget(b.text), block: true }).range(state.doc.line(b.from + 1).from, state.doc.line(b.to + 1).to));
  }
  return Decoration.set(marks);
}
const tableField = StateField.define<DecorationSet>({
  create: tableDecorations,
  update: (v, tr) => (tr.docChanged ? tableDecorations(tr.state) : v),
  provide: (f) => EditorView.decorations.from(f),
});

class Editor {
  constructor(readonly cm: EditorView) {}
  private offset({ line, ch }: { line: number; ch: number }): number { return this.cm.state.doc.line(line + 1).from + ch; }
  getValue(): string { return this.cm.state.doc.toString(); }
  getLine(n: number): string { return this.cm.state.doc.line(n + 1).text; }
  getCursor(): { line: number; ch: number } { const p = this.cm.state.selection.main.head; const l = this.cm.state.doc.lineAt(p); return { line: l.number - 1, ch: p - l.from }; }
  setCursor(pos: { line: number; ch: number }): void { this.cm.dispatch({ selection: { anchor: this.offset(pos) } }); }
  replaceRange(insert: string, from: { line: number; ch: number }, to = from): void { this.cm.dispatch({ changes: { from: this.offset(from), to: this.offset(to), insert } }); }
}

export type Mode = 'preview' | 'source';

export class View extends MarkdownView {
  readonly containerEl: HTMLElement;
  file: TFile;
  editor!: Editor;
  private sections: { block: Block; el: HTMLElement }[] = [];
  private sizer!: HTMLElement;

  constructor(private readonly app: App, path: string, private readonly mode: Mode, win: Window) {
    super();
    this.file = app.vault.getAbstractFileByPath(path)!;
    this.containerEl = win.document.querySelector('.workspace')!.createDiv({ cls: 'workspace-leaf-content' });
    if (mode === 'preview') {
      const pane = this.containerEl.createDiv({ cls: 'markdown-reading-view' }).createDiv({ cls: 'markdown-preview-view markdown-rendered is-readable-line-width' });
      this.sizer = pane.createDiv({ cls: 'markdown-preview-sizer markdown-preview-section' });
    } else this.buildEditor();
  }
  getMode(): Mode { return this.mode; }

  private buildEditor(): void {
    const parent = this.containerEl.createDiv({ cls: 'markdown-source-view mod-cm6 is-live-preview is-readable-line-width' });
    const cm = new EditorView({
      parent,
      state: EditorState.create({
        doc: this.app.vault.files.get(this.file.path)!.text,
        extensions: [tableField, EditorView.lineWrapping, EditorView.updateListener.of((u) => { if (u.docChanged && !this.syncing) this.edited(); })],
      }),
    });
    this.editor = new Editor(cm);
  }

  private syncing = false;
  private saveTimer = 0;
  private edited(): void {
    this.app.workspace.trigger('editor-change', this.editor, this);
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.app.vault.write(this.file.path, this.editor.getValue()), this.app.saveDelay);
  }

  /** The file changed on disk or in another pane. */
  refresh(): void {
    const { text } = this.app.vault.files.get(this.file.path)!;
    if (this.mode === 'source') {
      if (this.editor.getValue() === text) return;
      this.syncing = true;
      this.editor.cm.dispatch({ changes: { from: 0, to: this.editor.cm.state.doc.length, insert: text } });
      this.syncing = false;
      return;
    }
    // Sections whose text did not change keep their DOM, like in Obsidian
    const old = this.sections.slice();
    this.sections = blocksOf(text).map((block) => {
      const k = old.findIndex((s) => s.block.text === block.text);
      const kept = k === -1 ? undefined : old.splice(k, 1)[0];
      if (kept) return { block, el: kept.el };
      const el = blockEl(this.containerEl.ownerDocument, block);
      this.app.postProcess(el, { sourcePath: this.file.path, getSectionInfo: () => ({ text, lineStart: block.from, lineEnd: block.to }) });
      return { block, el };
    });
    this.sizer.replaceChildren(...this.sections.map((s) => s.el));
  }

  close(): void { window.clearTimeout(this.saveTimer); if (this.mode === 'source') this.editor.cm.destroy(); this.containerEl.remove(); }
}

class Workspace extends Events {
  readonly views: View[] = [];
  active: View | null = null;
  onLayoutReady(f: () => void): void { f(); }
  iterateAllLeaves(f: (leaf: { view: View }) => void): void { for (const view of this.views) f({ view }); }
  getActiveFile(): TFile | null { return this.active?.file ?? null; }
  getActiveViewOfType(): View | null { return this.active; }
}

export class App {
  readonly vault = new Vault();
  readonly workspace = new Workspace();
  /** Obsidian writes edits to disk about two seconds after typing stops. */
  saveDelay = 60;
  plugin: Plugin | null = null;

  constructor() {
    this.vault.on('modify', (f: TFile) => { for (const v of this.workspace.views) if (v.file === f) v.refresh(); });
  }

  postProcess(el: HTMLElement, ctx: object): unknown[] { return (this.plugin?.postProcessors ?? []).map((f) => f(el, ctx)); }

  open(path: string, mode: Mode, win: Window = window): View {
    const view = new View(this, path, mode, win);
    this.workspace.views.push(view);
    this.workspace.active = view;
    if (mode === 'preview') view.refresh();
    this.workspace.trigger('file-open', view.file);
    this.workspace.trigger('layout-change');
    return view;
  }

  close(view: View): void {
    view.close();
    this.workspace.views.splice(this.workspace.views.indexOf(view), 1);
    if (this.workspace.active === view) this.workspace.active = this.workspace.views[0] ?? null;
    this.workspace.trigger('layout-change');
  }
}
