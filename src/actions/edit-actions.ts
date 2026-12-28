import type { App } from 'obsidian';
import { winOf } from '../dom';
import { exportTable, type ExportFormat } from '../markdown/export';
import {
  duplicateRows, editTableIn, hasVerticalMerge, insertBlankRows, insertPoint, mergeCells, minimalChange, setAligns,
  sortOrder, sortRows, transposeTable, unmergeCells, type EditResult, type MergeMode, type TableEdit, type TableRef,
} from '../markdown/edit';
import { areaOf } from '../markdown/merge-plan';
import type { Rect } from '../markdown/merges';
import { parseTables, type SourceTable } from '../markdown/parse';
import type { SortDir } from '../markdown/values';
import { LOOK_FIELDS, type EntryFields } from '../store/entry';
import { migrateEntry } from '../store/follow';
import type { AlignChange } from '../store/history';
import type { Located } from '../tables/resolver';
import { notify, orUnresolved } from '../notices';
import type { StyleHost } from './style-actions';

/** 新表格的每一行来自旧表格的第几行（表格坐标），-1 表示新插入的空行。 */
type RowSource = (before: SourceTable) => number[];

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const allRows = (tb: SourceTable) => range(tb.rows.length + 1);

/** 在 after 行之后插入 rows（旧行号或 -1）后的行来源。 */
const withInserted = (after: number, rows: readonly number[]): RowSource => (tb) => {
  const all = allRows(tb);
  const at = insertPoint(tb, after) + 1;
  return [...all.slice(0, at), ...rows, ...all.slice(at)];
};

const FORMAT_NAMES: Readonly<Record<ExportFormat, string>> = { csv: 'CSV', tsv: 'TSV', html: 'HTML', latex: 'LaTeX' };

/** 改写笔记内容的操作。在编辑器里都能用 Ctrl/Cmd+Z 撤销，颜色、对齐会跟着一起回去。 */
export class EditActions {
  constructor(private readonly app: App, private readonly host: StyleHost) {}

  /* ---------------- 写入笔记 ---------------- */

  /**
   * 改写笔记里的一张表。笔记开着编辑器时改编辑器里的内容（可撤销，只替换变了的行），否则改文件。
   * prepare 在写入之前调用，让设置先搬到新表格上：写入会立刻引起页面刷新。它返回「写入失败时怎么恢复」。
   */
  private async write(path: string, ref: TableRef, edit: TableEdit, prepare?: (res: EditResult, before: string) => () => void): Promise<boolean> {
    const view = this.host.resolver.editorView(path);
    if (view) {
      const text = view.editor.getValue();
      const res = editTableIn(text, ref, edit);
      if (!res) { notify('editFailed'); return false; }
      const { start, end } = res.table;
      const change = minimalChange(text.split(/\r?\n/).slice(start, end + 1), res.lines, start);
      if (change) {
        prepare?.(res, text);
        view.editor.replaceRange(change.text, change.from, change.to);
      }
      return true;
    }
    const file = this.host.resolver.fileAt(path);
    const done: { ok: boolean; restore?: () => void } = { ok: false };
    try {
      if (file) {
        await this.app.vault.process(file, (text) => {
          const res = editTableIn(text, ref, edit);
          if (!res) return text;
          done.ok = true;
          if (res.text !== text) done.restore = prepare?.(res, text);
          return res.text;
        });
      }
    } catch (e) {
      console.error('[table-studio] could not write the note', e);
      done.restore?.();
      done.ok = false;
    }
    if (!done.ok) notify('editFailed');
    return done.ok;
  }

  /** 改写行或格子的内容，颜色、对齐跟着原来的行走。 */
  private async rewrite(loc: Located, edit: TableEdit, source: RowSource = allRows): Promise<boolean> {
    const { store, tables, history, tracker } = this.host;
    const { path } = loc;
    const ok = await this.write(path, loc.table, edit, (res, before) => {
      const after = parseTables(res.text);
      const next = after.find((x) => x.start === res.table.start);
      const old = parseTables(before);
      const e = tables.find({ path, table: res.table, tables: old });
      history.drop(path);
      if (!e || !next) return () => undefined;
      const backup = structuredClone(e);
      migrateEntry(e, res.table, next, source(res.table));
      tables.remember(e, next, after.length);
      store.requestSave(path);
      return () => {
        store.tables[path] = (store.tables[path] ?? []).map((x) => (x === e ? backup : x));
        tables.remember(backup, res.table, old.length);
        store.requestSave(path);
      };
    });
    tracker.refreshNotes([path]);
    return ok;
  }

  private at(table: HTMLTableElement): Located | null {
    return orUnresolved(this.host.tracker.locate(table));
  }

  /* ---------------- 操作 ---------------- */

  /** 把列对齐写进 Markdown。撤销 / 重做时也用它，只有 Markdown 还是当时的样子才改。 */
  async align({ path, table, from, to }: AlignChange): Promise<void> {
    const same = (tb: SourceTable) => from.length === tb.cols && from.every((a, j) => a === tb.aligns[j]);
    await this.write(path, table, (lines, tb) => (same(tb) ? setAligns(to)(lines, tb) : lines.slice()));
    this.host.tracker.refreshNotes([path]);
  }

  async transpose(loc: Located): Promise<void> {
    const { tables, history, tracker } = this.host;
    const { path } = loc;
    const ok = await this.write(path, loc.table, transposeTable, (res, before) => {
      history.drop(path);
      const e = tables.find({ path, table: res.table, tables: parseTables(before) });
      if (!e) return () => undefined;
      // 行和列对调了：整张表的设置保留，按行、按列的设置不再适用
      const keep: EntryFields = { diag: e.diag, touched: true };
      for (const f of LOOK_FIELDS) Object.assign(keep, { [f]: e[f] });
      const after = parseTables(res.text);
      const next = after.find((x) => x.start === res.table.start);
      const backup = structuredClone(e);
      tables.remove(path, e);
      if (next) tables.patch({ path, table: next, tables: after }, keep);
      return () => tables.patch({ path, table: res.table, tables: parseTables(before) }, backup);
    });
    if (ok) notify('transposed');
    tracker.refreshNotes([path]);
  }

  async merge(table: HTMLTableElement, rect: Rect, mode: MergeMode): Promise<void> {
    const loc = this.at(table);
    if (loc && await this.rewrite(loc, mergeCells(rect, mode))) notify('merged', { n: areaOf(rect) });
  }

  /** rect 为 null 时取消整张表的合并。 */
  async unmerge(table: HTMLTableElement, rect: Rect | null): Promise<void> {
    const loc = this.at(table);
    if (loc && await this.rewrite(loc, unmergeCells(rect))) notify('unmerged');
  }

  async sort(loc: Located, col: number, dir: SortDir): Promise<void> {
    if (hasVerticalMerge(loc.table)) { notify('sortMerged'); return; }
    if (loc.table.rows.length < 2) return;
    const ok = await this.rewrite(loc, sortRows(col, dir), (tb) => [0, ...sortOrder(tb, col, dir).map((k) => k + 1)]);
    if (ok) notify(dir === 'desc' ? 'sortedDesc' : 'sortedAsc', { n: col + 1 });
  }

  async sortTable(table: HTMLTableElement, col: number, dir: SortDir): Promise<void> {
    const loc = this.at(table);
    if (loc) await this.sort(loc, col, dir);
  }

  /** 复制若干数据行（表格坐标），插在最后一行下面；颜色、对齐一起复制。 */
  async duplicate(table: HTMLTableElement, rows: readonly number[]): Promise<void> {
    const loc = this.at(table);
    if (!loc) return;
    const list = rows.filter((i) => i >= 1 && i <= loc.table.rows.length).sort((a, b) => a - b);
    const last = list[list.length - 1];
    if (last === undefined) { notify('dupHeader'); return; }
    if (await this.rewrite(loc, duplicateRows(list), withInserted(last, list))) notify('dupDone', { n: list.length });
  }

  /** 在 after 行（表格坐标，0 = 标题行）下面插入 n 个空行。 */
  async insert(table: HTMLTableElement, after: number, n: number): Promise<void> {
    const loc = this.at(table);
    if (!loc) return;
    if (await this.rewrite(loc, insertBlankRows(after, n), withInserted(after, range(n).map(() => -1)))) notify('insertDone', { n });
  }

  /* ---------------- 复制为… ---------------- */

  async copyAs(table: HTMLTableElement, format: ExportFormat): Promise<void> {
    const loc = this.at(table);
    if (!loc) return;
    const { text, html } = exportTable(loc.table, format);
    const win = winOf(table);
    const { clipboard } = win.navigator;
    const plain = () => clipboard.writeText(format === 'html' ? html ?? text : text);
    try {
      if (html === undefined) await plain();
      else {
        const blob = (type: string, s: string) => new win.Blob([s], { type });
        await clipboard.write([new win.ClipboardItem({ 'text/html': blob('text/html', html), 'text/plain': blob('text/plain', text) })]);
      }
    } catch {
      // 有些环境不支持带格式的剪贴板：退回纯文字
      try { await plain(); } catch { notify('copyFailed'); return; }
    }
    notify('copied', { f: FORMAT_NAMES[format] });
  }
}
