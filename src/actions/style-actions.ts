import type { StringKey } from '../i18n';
import type { Align } from '../model/options';
import type { ColumnFields, EntryFields, Stamped, TableEntry, TableLook } from '../store/entry';
import { LOOK_FIELDS } from '../store/entry';
import type { DataStore } from '../store/data-store';
import type { AlignChange, History } from '../store/history';
import { colKeysOf, rowKeysOf } from '../store/keys';
import type { TableStore } from '../store/table-store';
import type { ColumnWidths } from '../render/column-widths';
import { parseTables } from '../markdown/parse';
import type { Located, TableResolver } from '../tables/resolver';
import type { TableTracker } from '../tables/tracker';
import { selectionTarget, type CellRef, type Shape, type Target } from '../tables/targets';
import { notify, orUnresolved } from '../notices';

export interface StyleHost {
  store: DataStore;
  tables: TableStore;
  history: History;
  resolver: TableResolver;
  tracker: TableTracker;
  widths: ColumnWidths;
}

/** 「无颜色」也要存成一条记录：它是最后一次设置，要盖住交叉处更早的颜色。 */
const NO_COLOR = 'none';

const UNDO_LABELS: Readonly<Record<keyof EntryFields, StringKey>> = {
  colColors: 'uColor', rowColors: 'uColor', cellColors: 'uColor',
  colAlign: 'uAlign', rowAlign: 'uAlign', cellAlign: 'uAlign',
  colWrap: 'uWrap', colViz: 'uViz', widths: 'uWidth', style: 'uStyle', density: 'uSpacing',
  headerRow: 'uHeader', headerCol: 'uHeader', freezeRow: 'uFreeze', freezeCol: 'uFreeze',
  place: 'uPlace', breakout: 'uBreakout', diag: 'uDiag', touched: 'uTable',
};

function undoLabel(fields: EntryFields): StringKey {
  const first = (Object.keys(fields) as (keyof EntryFields)[]).find((k) => k !== 'touched');
  return UNDO_LABELS[first ?? 'touched'];
}

/** 复制下来的外观。 */
interface CopiedLook { look: TableLook; cols: number; widths: (number | null)[] | null; wrap: (boolean | undefined)[] }

const orUndefined = <T extends object>(o: T) => (Object.keys(o).length ? o : undefined);

/** 改变表格外观的操作。只写 data.json，不改笔记；都可以用插件自己的撤销恢复。 */
export class StyleActions {
  private copied: CopiedLook | null = null;

  constructor(private readonly host: StyleHost) {}

  /** 找到源码 → 记下撤销 → 改设置 → 刷新页面。make 返回要改的项。 */
  private update(table: HTMLTableElement, make: (loc: Located, entry: TableEntry | null) => EntryFields): void {
    const { tables, history, tracker } = this.host;
    const loc = orUnresolved(tracker.locate(table));
    if (!loc) return;
    const fields = make(loc, tables.find(loc));
    history.begin(loc.path, undoLabel(fields));
    tables.patch(loc, fields);
    tracker.refreshTable(loc, table);
  }

  /** 改整张表的设置。值为 undefined 表示改回「跟随设置」。 */
  set(table: HTMLTableElement, fields: EntryFields): void {
    this.update(table, () => ({ ...fields, touched: true }));
  }

  /* ---------------- 列、行、单元格 ---------------- */

  /** 列级设置，按列名保存。v 为 null 时删除。 */
  setColumns<F extends keyof ColumnFields>(
    table: HTMLTableElement, field: F, cols: readonly number[], v: NonNullable<ColumnFields[F]>[string] | null,
  ): void {
    this.update(table, (loc, entry) => ({ [field]: this.withColumns(loc, entry, field, cols, v), touched: true }));
  }

  private withColumns<F extends keyof ColumnFields>(
    loc: Located, entry: TableEntry | null, field: F, cols: readonly number[], v: NonNullable<ColumnFields[F]>[string] | null,
  ): ColumnFields[F] {
    const map: Record<string, unknown> = { ...entry?.[field] };
    const keys = colKeysOf(loc.table);
    for (const c of cols) {
      const k = keys[c];
      if (k === undefined) continue;
      if (v === null) delete map[k]; else map[k] = v;
    }
    return orUndefined(map) as ColumnFields[F];
  }

  private setRows(table: HTMLTableElement, field: 'rowColors' | 'rowAlign', rows: readonly number[], v: string | null): void {
    this.update(table, (loc, entry) => {
      const keys = rowKeysOf(loc.table);
      const list = (entry?.[field] ?? []).filter((x) => !rows.some((i) => x.k === keys[i] || x.i === i));
      if (v !== null) {
        const s = this.host.store.nextSeq();
        for (const i of rows) { const k = keys[i]; if (k !== undefined) list.push({ k, i, v, s }); }
      }
      return { [field]: list.length ? list : undefined, touched: true };
    });
  }

  private setCells(table: HTMLTableElement, field: 'cellColors' | 'cellAlign', cells: readonly CellRef[], v: string | null): void {
    this.update(table, (loc, entry) => {
      const rows = rowKeysOf(loc.table);
      const cols = colKeysOf(loc.table);
      const list = (entry?.[field] ?? []).filter((x) => !cells.some(([i, j]) => (x.k === rows[i] && x.c === cols[j]) || (x.i === i && x.ci === j)));
      if (v !== null) {
        const s = this.host.store.nextSeq();
        for (const [i, j] of cells) {
          const k = rows[i];
          const c = cols[j];
          if (k !== undefined && c !== undefined) list.push({ k, i, c, ci: j, v, s });
        }
      }
      return { [field]: list.length ? list : undefined, touched: true };
    });
  }

  /** 来自选区的对象，真正执行时重新读一次选区：打开菜单之后选区可能变了。 */
  private current(table: HTMLTableElement, target: Target): Shape {
    return (target.live ? selectionTarget(table) : null) ?? target;
  }

  /** 背景色。color 为 null 表示「无颜色」。 */
  color(table: HTMLTableElement, target: Target, color: string | null): void {
    const v = color ?? NO_COLOR;
    const s = this.current(table, target);
    switch (s.kind) {
      case 'rows': this.setRows(table, 'rowColors', s.idx, v); break;
      case 'cells': this.setCells(table, 'cellColors', s.cells, v); break;
      case 'cols': this.setColumns(table, 'colColors', s.idx, { v, s: this.host.store.nextSeq() }); break;
      case 'table': this.setColumns(table, 'colColors', Array.from(table.rows[0]?.cells ?? [], (_, j) => j), { v, s: this.host.store.nextSeq() }); break;
    }
  }

  /**
   * 对齐。行和单元格存在 data.json；列和整张表同时写进 Markdown 的分隔行（返回要做的改动，由调用方去写）。
   * align 为 null 时清除行 / 单元格的对齐。
   */
  align(table: HTMLTableElement, target: Target, align: Align | null): AlignChange | null {
    const s = this.current(table, target);
    if (s.kind === 'rows') { this.setRows(table, 'rowAlign', s.idx, align); return null; }
    if (s.kind === 'cells') { this.setCells(table, 'cellAlign', s.cells, align); return null; }
    const loc = orUnresolved(this.host.tracker.locate(table));
    if (!loc) return null;
    const v = align ?? 'left';
    const cols = s.kind === 'table' ? loc.table.header.map((_, i) => i) : s.idx.slice();
    const stamped: Stamped<Align> = { v, s: this.host.store.nextSeq() };
    const fields: EntryFields = { colAlign: this.withColumns(loc, this.host.tables.find(loc), 'colAlign', cols, stamped), touched: true };
    if (s.kind === 'table') { fields.rowAlign = undefined; fields.cellAlign = undefined; }
    const { path, table: tb } = loc;
    const change: AlignChange = {
      path, table: { sig: tb.sig, occ: tb.occ, start: tb.start }, from: tb.aligns, to: tb.aligns.map((a, j) => (cols.includes(j) ? v : a)),
    };
    this.host.history.begin(path, 'uAlign', change);
    this.host.tables.patch(loc, fields);
    return change;
  }

  /* ---------------- 列宽 ---------------- */

  setWidths(table: HTMLTableElement, widths: (number | null)[] | undefined): void {
    this.update(table, () => ({ widths }));
  }

  /** 若干列适应内容；不传 cols 表示所有列。 */
  fit(table: HTMLTableElement, cols?: readonly number[]): void {
    const { widths } = this.host;
    const now = widths.measure(table);
    for (const [c, w] of widths.natural(table, cols ?? now.map((_, j) => j))) now[c] = w;
    this.setWidths(table, now);
  }

  distribute(table: HTMLTableElement): void {
    const { widths, store } = this.host;
    const n = widths.measure(table).length;
    if (!n) return;
    const room = (table.closest('.el-table, .cm-table-widget, .callout-content') ?? table.parentElement)?.clientWidth ?? 600;
    this.setWidths(table, new Array<number>(n).fill(Math.floor(Math.max(n * store.settings.minWidth, room - 2) / n)));
  }

  /* ---------------- 外观的复制和套用 ---------------- */

  copyLook(table: HTMLTableElement): void {
    const loc = orUnresolved(this.host.tracker.locate(table));
    if (!loc) return;
    this.copied = this.lookOf(loc);
    notify('lookCopied');
  }

  get hasLook(): boolean { return this.copied !== null; }

  private lookOf(loc: Located): CopiedLook {
    const { tables } = this.host;
    const e = tables.find(loc);
    const look: TableLook = {};
    for (const f of LOOK_FIELDS) Object.assign(look, { [f]: e?.[f] });
    return {
      look,
      cols: loc.table.cols,
      widths: e && tables.widthsFor(e, loc.table),
      wrap: colKeysOf(loc.table).map((k) => e?.colWrap?.[k]),
    };
  }

  /** 列数相同的表格连列宽和换行一起套用；列数不同的只套用样式、行距等整张表的设置。 */
  private lookFields(from: CopiedLook, loc: Located): EntryFields {
    const fields: EntryFields = { ...from.look, touched: true };
    if (from.cols !== loc.table.cols) return fields;
    const wrap: Record<string, boolean> = {};
    colKeysOf(loc.table).forEach((k, j) => { const w = from.wrap[j]; if (w !== undefined) wrap[k] = w; });
    return { ...fields, widths: from.widths?.slice(), colWrap: orUndefined(wrap) };
  }

  pasteLook(table: HTMLTableElement): void {
    const { tracker, tables, history } = this.host;
    if (!this.copied) { notify('lookEmpty'); return; }
    const loc = orUnresolved(tracker.locate(table));
    if (!loc) return;
    history.begin(loc.path, 'uLook');
    tables.patch(loc, this.lookFields(this.copied, loc));
    tracker.refreshTable(loc, table);
  }

  /** 把这张表的外观套用到同一篇笔记的所有表格。 */
  async applyLookToNote(table: HTMLTableElement): Promise<void> {
    const { tracker, tables, history, resolver } = this.host;
    const loc = orUnresolved(tracker.locate(table));
    if (!loc) return;
    const from = this.lookOf(loc);
    const text = await resolver.currentText(loc.path);
    const all = text === null ? loc.tables : parseTables(text);
    const others = all.filter((x) => x.start !== loc.table.start);
    history.begin(loc.path, 'uLook');
    for (const x of others) {
      const to: Located = { path: loc.path, table: x, tables: all };
      const fields = this.lookFields(from, to);
      // 整篇一起套用时，只有列名也相同的表格才用同样的列宽：列数碰巧一样，内容多半不同
      if (x.sig !== loc.table.sig) { delete fields.widths; delete fields.colWrap; }
      tables.patch(to, fields);
    }
    tracker.refreshNotes([loc.path]);
    notify('lookApplied', { n: others.length });
  }

  /* ---------------- 清除 ---------------- */

  /** 清除一张表的所有调整。 */
  reset(loc: Located): void {
    const { tables, history, tracker } = this.host;
    const e = tables.find(loc);
    if (!e) return;
    history.begin(loc.path, 'uClear');
    tables.remove(loc.path, e);
    tracker.refreshNotes([loc.path]);
  }

  resetNote(path: string): void { this.removeAll([path], 'uResetNote'); notify('noticeResetNote'); }

  resetEverything(): void { this.removeAll(Object.keys(this.host.store.tables), 'uClearAll'); notify('cleared'); }

  private removeAll(paths: readonly string[], label: StringKey): void {
    const { store, history, tracker } = this.host;
    history.begin(paths, label);
    for (const p of paths) delete store.tables[p];
    store.requestSave(paths);
    tracker.refreshAll();
  }
}
