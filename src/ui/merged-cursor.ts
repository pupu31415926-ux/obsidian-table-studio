import { MarkdownView, type App } from 'obsidian';
import { elementOf, tableOf } from '../dom';
import { mergeModel, type Rect } from '../markdown/merges';
import { tableAtLine, tableCells, type SourceTable } from '../markdown/parse';
import { cellIndexAt, cellStartCh } from '../markdown/row';
import type { Decorator } from '../render/decorator';
import type { TableResolver } from '../tables/resolver';

interface CursorCell { table: SourceTable; row: number; col: number }

const FORWARD = new Set(['ArrowRight', 'ArrowDown', 'Enter']);
const VERTICAL = new Set(['ArrowUp', 'ArrowDown', 'Enter']);
const KEYS = new Set(['Tab', 'ArrowLeft', ...FORWARD, ...VERTICAL]);

const inside = (r: Rect, row: number, col: number) => row >= r.r0 && row <= r.r1 && col >= r.c0 && col <= r.c1;

/** 编辑器光标在哪张表的哪一格；不在表格里或在分隔行上返回 null。 */
function cursorCell(resolver: TableResolver, view: MarkdownView): CursorCell | null {
  const { line, ch } = view.editor.getCursor();
  const text = view.editor.getLine(line);
  if (!text.includes('|')) return null; // 不在表格里：不必解析整篇笔记
  const table = tableAtLine(resolver.tablesIn(view.editor), line);
  if (!table || line === table.start + 1) return null;
  return { table, row: line === table.start ? 0 : line - table.start - 1, col: Math.min(table.cols - 1, cellIndexAt(text, ch)) };
}

/** 实时预览里用键盘移动时，光标不停在被合并盖住（看不见）的格子里。 */
export class MergedCursor {
  constructor(private readonly app: App, private readonly resolver: TableResolver, private readonly decorator: Decorator) {}

  onKey(e: KeyboardEvent): void {
    if (!KEYS.has(e.key)) return;
    const el = elementOf(e.target);
    const editor = el?.closest('.markdown-source-view.is-live-preview');
    if (!editor) return;
    // 每次按方向键都会来这里。没有合并就不用解析笔记
    const table = tableOf(el);
    if (table ? !this.decorator.mergesOf(table) : !editor.querySelector('table.tt-merged')) return;
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    const before = view && cursorCell(this.resolver, view);
    if (!before) return;
    const forward = FORWARD.has(e.key) || (e.key === 'Tab' && !e.shiftKey);
    // 等 Obsidian 移动完光标再看
    window.setTimeout(() => this.fix(view, before, forward, VERTICAL.has(e.key)), 0);
  }

  private fix(view: MarkdownView, before: CursorCell, forward: boolean, vertical: boolean): void {
    const now = cursorCell(this.resolver, view);
    if (!now) return;
    const model = mergeModel(tableCells(now.table));
    const hit = model.at(now.row, now.col);
    if (!hit || hit.owner) return;
    const { region } = hit;
    let row = region.r0;
    let col = region.c0;
    if (forward && before.table.start === now.table.start && inside(region, before.row, before.col)) {
      // 从合并格子往前走：跳过整个区域
      if (vertical) { row = region.r1 + 1; col = now.col; } else { row = now.row; col = region.c1 + 1; }
      if (col >= now.table.cols) { row = now.row + 1; col = 0; }
      if (row > now.table.rows.length) { row = region.r0; col = region.c0; }
      const next = model.at(row, col)?.region;
      if (next) { row = next.r0; col = next.c0; }
    }
    const line = now.table.start + (row === 0 ? 0 : row + 1);
    view.editor.setCursor({ line, ch: cellStartCh(view.editor.getLine(line), col) });
  }
}
