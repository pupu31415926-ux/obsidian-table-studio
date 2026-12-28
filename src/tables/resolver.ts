import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { MarkdownView, TFile, type App, type Editor } from 'obsidian';
import { looseText, parseCached, parseTables, tableAtLine, type SourceTable } from '../markdown/parse';
import type { Settings } from '../store/data';
import type { TableLocation } from '../store/table-store';

/** 页面上的一张表对应的源码。view：来自实时预览（内容总是最新的）。 */
export interface Located extends TableLocation { view?: MarkdownView }

/**
 * 渲染时得知的来源。text 为 null 表示只知道是哪篇笔记，要自己去找是第几张表。
 * 存文件对象而不是路径：笔记改名或移动时，Obsidian 会更新这个对象的 path。
 */
interface Origin { file: TFile; text: string | null; line: number; loading?: boolean }

/** 笔记内容所在的容器；其他地方的表格（设置页、其他插件的界面）不处理。 */
export const NOTE_SELECTOR = '.markdown-rendered, .markdown-preview-view, .markdown-source-view';

/** Dataview 等代码块渲染出来的表格没有对应的 Markdown 源码。 */
const FOREIGN_SELECTOR = '[class*="block-language-"], .dataview, .table-view-table';

/** Obsidian 的编辑器内部是 CodeMirror 6，官方类型里没有列出这个属性。 */
const codeMirrorOf = (editor: Editor) => (editor as Editor & { cm?: EditorView }).cm;

/** 页面上的表头文字，用来和源码比对。 */
export function looseHeader(table: HTMLTableElement): string {
  return Array.from(table.rows[0]?.cells ?? [], (c) => looseText(c.textContent)).join('|');
}

/** 找出页面上的表格对应笔记源码里的哪一张。 */
export class TableResolver {
  private readonly origins = new WeakMap<HTMLTableElement, Origin>();
  /** 编辑器的文档对象是不可变的：同一个文档只需要解析一次。 */
  private readonly parsed = new WeakMap<Text, SourceTable[]>();
  private lastEdited: MarkdownView | null = null;

  constructor(private readonly app: App, private readonly settings: () => Settings) {}

  isForeign(table: HTMLTableElement): boolean {
    return !!table.closest(FOREIGN_SELECTOR);
  }

  /** 编辑器里现在的全部表格。文档没变就直接用上次的结果，连全文都不用取出来。 */
  tablesIn(editor: Editor): readonly SourceTable[] {
    const doc = codeMirrorOf(editor)?.state.doc;
    if (!doc) return parseCached(editor.getValue());
    let tables = this.parsed.get(doc);
    if (!tables) { tables = parseTables(doc.toString()); this.parsed.set(doc, tables); }
    return tables;
  }

  /** 插件是否应该处理这张表（取决于它在哪种视图里，以及设置）。 */
  isEnabled(table: HTMLTableElement): boolean {
    if (this.isForeign(table)) return false;
    if (table.closest('.markdown-source-view')) return !!table.closest('.is-live-preview') && this.settings().enableLivePreview;
    return !!table.closest(NOTE_SELECTOR) && this.settings().enableReading;
  }

  setOrigin(table: HTMLTableElement, path: string, source: { text: string; line: number } | null): void {
    const file = this.fileAt(path);
    if (file) this.origins.set(table, { file, text: source?.text ?? null, line: source?.line ?? -1 });
  }

  resolve(table: HTMLTableElement): Located | null {
    const o = this.origins.get(table);
    if (o?.text != null) {
      const tables = parseCached(o.text);
      const tb = tables.find((x) => x.start === o.line) ?? tableAtLine(tables, o.line, 1);
      return tb && { path: o.file.path, table: tb, tables };
    }
    return this.resolveLive(table);
  }

  private resolveLive(table: HTMLTableElement): Located | null {
    if (!table.closest('.markdown-source-view.is-live-preview') || table.closest('.markdown-embed, .internal-embed')) return null;
    const view = this.views((v) => v.containerEl.contains(table));
    const cm = view && codeMirrorOf(view.editor);
    if (!view?.file || !cm?.contentDOM.contains(table)) return null;
    let pos: number;
    try { pos = cm.posAtDOM(table); } catch { return null; } // 表格刚被移除、编辑器还没更新
    const tables = this.tablesIn(view.editor);
    const line = cm.state.doc.lineAt(pos).number - 1;
    const callout = table.closest('.callout');
    // 标注框是一整块：编辑器只给得出它的开头，再数是里面的第几张
    const tb = callout && !table.closest('.cm-table-widget')
      ? tables.filter((x) => x.start >= line)[Array.from(callout.querySelectorAll('table')).indexOf(table)]
      : tableAtLine(tables, line, 1);
    return tb ? { path: view.file.path, table: tb, tables, view } : null;
  }

  /**
   * 嵌入的笔记、悬停预览等：渲染时拿不到行号，读原文按表头去找。
   * 表头相同的表格有几张时，按页面上的先后对应。找到后调用 done。
   */
  async resolveLater(table: HTMLTableElement, done: () => void): Promise<void> {
    const o = this.origins.get(table) ?? this.adopt(table);
    if (o?.text !== null || o.loading) return;
    o.loading = true;
    const text = await this.read(o.file.path);
    if (text === null || !table.isConnected) return;
    const header = looseHeader(table);
    const root = table.closest('.markdown-embed-content, .markdown-preview-view, .markdown-rendered') ?? table;
    const nth = Array.from(root.querySelectorAll('table')).filter((x) => looseHeader(x) === header).indexOf(table);
    const same = parseTables(text).filter((x) => x.loose === header);
    const tb = same[nth] ?? same[0];
    if (!tb) return;
    this.origins.set(table, { file: o.file, text, line: tb.start });
    done();
  }

  /** 启用插件之前就渲染好的阅读视图：没有经过后处理器，但看得出它属于哪篇笔记。 */
  private adopt(table: HTMLTableElement): Origin | undefined {
    if (!table.closest('.markdown-preview-view') || table.closest('.markdown-embed, .internal-embed, .popover, .print')) return undefined;
    const file = this.views((v) => v.containerEl.contains(table))?.file;
    if (file) this.setOrigin(table, file.path, null);
    return this.origins.get(table);
  }

  fileAt(path: string): TFile | null {
    const f = this.app.vault.getAbstractFileByPath(path);
    return f instanceof TFile ? f : null;
  }

  async read(path: string): Promise<string | null> {
    const f = this.fileAt(path);
    if (!f) return null;
    try { return await this.app.vault.cachedRead(f); } catch { return null; } // 刚被删除或移走
  }

  /* ---------------- 编辑视图 ---------------- */

  private views(match: (v: MarkdownView) => boolean): MarkdownView | null {
    let found: MarkdownView | null = null;
    this.app.workspace.iterateAllLeaves(({ view }) => {
      if (!found && view instanceof MarkdownView && match(view)) found = view;
    });
    return found;
  }

  noteEdited(view: MarkdownView): void { this.lastEdited = view; }

  /** 关闭的视图不再引用，免得它的整个页面留在内存里。 */
  forgetClosedViews(): void {
    if (this.lastEdited && !this.lastEdited.containerEl.isConnected) this.lastEdited = null;
  }

  /**
   * 正在编辑这篇笔记的视图，没有返回 null。
   * 同一篇笔记开在两个分栏时，以刚编辑过的那个为准，另一个可能稍后才更新。
   */
  editorView(path: string): MarkdownView | null {
    const editing = (v: MarkdownView) => v.file?.path === path && v.getMode() === 'source';
    const last = this.lastEdited;
    return last?.containerEl.isConnected && editing(last) ? last : this.views(editing);
  }

  /** 笔记现在的内容：正在编辑时取编辑器里的，否则读文件。 */
  async currentText(path: string): Promise<string | null> {
    return this.editorView(path)?.editor.getValue() ?? await this.read(path);
  }
}
