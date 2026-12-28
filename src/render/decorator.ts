import { setAttr, setStyle } from '../dom';
import { diagonalParts } from '../markdown/inline';
import { mergeModel, type MergeModel, type Rect } from '../markdown/merges';
import { tableCells } from '../markdown/parse';
import { inkFor, isHex, paintOf } from '../model/color';
import { ALIGNS, DENSITIES, PLACES, STYLES, VALIGNS, oneOf } from '../model/options';
import type { Settings } from '../store/data';
import { cellLookup, latest, rowLookup, type TableEntry } from '../store/entry';
import { colKeysOf, rowKeysOf } from '../store/keys';
import type { TableLocation, TableStore } from '../store/table-store';
import type { ColumnWidths } from './column-widths';
import type { Placement } from './placement';
import { vizLookup } from './viz';
import { syncWrapper } from './wrapper';

/** 由这里管理的 class。tt-sized、tt-layout-auto 归 ColumnWidths 管。 */
const LOOK_CLASSES = [
  'tt-managed', 'tt-hrow', 'tt-hcol', 'tt-adjusted', 'tt-frz-row', 'tt-frz-col', 'tt-merged', 'tt-has-color',
  ...STYLES.filter((x) => x !== 'default').map((x) => `tt-st-${x}`),
  ...PLACES.filter((x) => x !== 'auto').map((x) => `tt-place-${x}`),
  ...DENSITIES.map((x) => `tt-d-${x}`),
  ...VALIGNS.map((x) => `tt-va-${x}`),
];

/** 格子上由插件写入的属性和 CSS 变量。一个格子的样子就是这些值，null 表示没有。 */
const CELL_ATTRS = [
  'data-tt-bg', 'data-tt-ink', 'data-tt-align', 'data-tt-nw', 'data-tt-viz', 'data-tt-mh', 'data-tt-span',
  'data-tt-diag', 'data-tt-da', 'data-tt-db',
] as const;
const CELL_VARS = ['--tt-cell-bg', '--tt-v0', '--tt-v1'] as const;
type CellLook = Partial<Record<(typeof CELL_ATTRS)[number] | (typeof CELL_VARS)[number], string | null>>;

/** 需要监听的属性：Obsidian 重新渲染格子时可能把它们重置。 */
export const WATCHED_ATTRS = ['class', 'style', 'colspan', 'rowspan', ...CELL_ATTRS];

const PLAIN: CellLook = {};

/** 把格子的样子连成一个字符串，便于比较。绝大多数格子什么都没有，连出来是空的。 */
function describe(look: CellLook, rowSpan: number, colSpan: number): string {
  let s = rowSpan === 1 && colSpan === 1 ? '' : `${rowSpan}x${colSpan}`;
  if (look === PLAIN) return s;
  for (const k of CELL_ATTRS) { const v = look[k]; if (v != null) s += `|${k}=${v}`; }
  for (const k of CELL_VARS) { const v = look[k]; if (v) s += `|${k}=${v}`; }
  return s;
}

/** 格子现在的样子，从页面上读。 */
function lookOf(cell: HTMLTableCellElement): CellLook {
  // 大表格有成千上万个格子，绝大多数没有属性：不用逐个去问
  if (!cell.hasAttributes()) return PLAIN;
  const look: CellLook = {};
  for (const k of CELL_ATTRS) { const v = cell.getAttribute(k); if (v !== null) look[k] = v; }
  if (cell.style.length) for (const k of CELL_VARS) look[k] = cell.style.getPropertyValue(k);
  return look;
}

const spanOf = (r: Rect) => [r.r1 - r.r0 + 1, r.c1 - r.c0 + 1] as const;

/** 背景色对应的属性：内置颜色只靠 data 属性（样式表里取色）；自选颜色才用行内变量，并配上看得清的文字颜色。 */
function colorLook(color: string | null): CellLook {
  const hex = isHex(color) ? color : null;
  return { 'data-tt-bg': color, 'data-tt-ink': hex && inkFor(hex), '--tt-cell-bg': hex };
}

/**
 * 把设置画到表格上。
 *
 * 不往表格里插入任何节点，只写 class、data 属性和 CSS 变量，样子全部由样式表决定：
 * 这样不会干扰 Obsidian 的编辑，主题和 CSS 片段也能覆盖。
 */
export class Decorator {
  private readonly classes = new WeakMap<HTMLTableElement, string[]>();
  private readonly cells = new WeakMap<HTMLTableCellElement, string>();
  private readonly merges = new WeakMap<HTMLTableElement, MergeModel>();
  private readonly derived = new WeakMap<HTMLTableElement, string>();

  constructor(
    private readonly settings: () => Settings,
    private readonly store: () => TableStore,
    private readonly widths: ColumnWidths,
    private readonly placement: Placement,
  ) {}

  /** 表格里的合并；没有合并时返回 null。 */
  mergesOf(table: HTMLTableElement): MergeModel | null {
    return this.merges.get(table) ?? null;
  }

  /** 这一列换不换行。 */
  isWrapped(entry: TableEntry | null, colKey: string | undefined, sized: boolean): boolean {
    const own = colKey === undefined ? undefined : entry?.colWrap?.[colKey];
    return own ?? (this.settings().wrap || !sized);
  }

  wantsBreakout(entry: TableEntry | null): boolean {
    return entry?.breakout ?? this.settings().breakout;
  }

  private lookClasses(entry: TableEntry | null): Set<string> {
    const s = this.settings();
    const on = new Set(['tt-managed']);
    const style = entry?.style ?? s.style;
    const place = entry?.place ?? s.place;
    if (style !== 'default') on.add(`tt-st-${style}`);
    if (place !== 'auto') on.add(`tt-place-${place}`);
    if (entry?.headerRow ?? s.headerRow) on.add('tt-hrow');
    if (entry?.headerCol ?? s.headerColDefault) on.add('tt-hcol');
    // 行距和垂直对齐只用于调整过的表格，其他表格保持 Obsidian 的样子
    if (entry) {
      on.add('tt-adjusted').add(`tt-d-${entry.density ?? s.density}`).add(`tt-va-${s.valign}`);
      if (entry.freezeRow) on.add('tt-frz-row');
      if (entry.freezeCol) on.add('tt-frz-col');
    }
    return on;
  }

  /** loc 为 null 表示没找到对应的源码：只应用全局设置。 */
  apply(table: HTMLTableElement, entry: TableEntry | null, loc: TableLocation | null): void {
    const tb = loc?.table ?? null;
    const on = this.lookClasses(entry);
    const merges = tb ? mergeModel(tableCells(tb)) : null;
    if (merges?.regions.length) on.add('tt-merged');

    const widths = entry && tb ? this.store().widthsFor(entry, tb) : null;
    const sized = widths !== null;

    // 背景色、对齐：列、行、单元格三层设置里最后设置的那个
    const cols = tb ? colKeysOf(tb) : [];
    const rows = tb ? rowKeysOf(tb) : [];
    const e: Partial<TableEntry> = entry ?? {};
    const rowColor = rowLookup(e.rowColors, rows);
    const rowAlign = rowLookup(e.rowAlign, rows);
    const cellColor = cellLookup(e.cellColors, rows, cols);
    const cellAlign = cellLookup(e.cellAlign, rows, cols);
    const viz = tb ? vizLookup(tb, e.colViz, merges ?? mergeModel([])) : () => null;
    const columns = cols.map((k, j) => {
      const align = e.colAlign?.[k];
      return {
        color: e.colColors?.[k],
        // 列对齐记录只在 Markdown 里还是这个对齐时有效（在别处改过就以 Markdown 为准）
        align: align && align.v === tb?.aligns[j] ? align : undefined,
        nowrap: !this.isWrapped(entry, k, sized),
      };
    });
    const defaultNowrap = !this.isWrapped(entry, undefined, sized);
    const diag = entry?.diag && tb ? diagonalParts(tb.header[0] ?? '') : null;

    Array.from(table.rows).forEach((tr, i) => {
      const color = rowColor(i);
      const align = rowAlign(i);
      Array.from(tr.cells).forEach((cell, j) => {
        const col = columns[j];
        const look: CellLook = {};
        const bg = latest(col?.color, color, cellColor(i, j));
        if (paintOf(bg)) { Object.assign(look, colorLook(bg)); on.add('tt-has-color'); }
        const a = latest(col?.align, align, cellAlign(i, j));
        if (oneOf(ALIGNS, a)) look['data-tt-align'] = a;
        if (col?.nowrap ?? defaultNowrap) look['data-tt-nw'] = '';
        const v = viz(i, j);
        if (v) { look['data-tt-viz'] = v.kind; look['--tt-v0'] = v.from; look['--tt-v1'] = v.to; }
        const m = merges?.at(i, j);
        if (m?.owner) look['data-tt-span'] = spanOf(m.region).join('x'); else if (m) look['data-tt-mh'] = '';
        if (diag && i === 0 && j === 0) Object.assign(look, { 'data-tt-diag': '', 'data-tt-da': diag.lower, 'data-tt-db': diag.upper });
        this.dress(cell, look, m?.owner ? spanOf(m.region) : [1, 1]);
      });
    });

    if (merges?.regions.length) this.merges.set(table, merges); else this.merges.delete(table);

    // 列宽要在合并之后：要选一行没有合并的行来设
    if (widths) this.widths.apply(table, widths); else if (this.widths.isSized(table)) this.widths.clear(table);

    for (const c of LOOK_CLASSES) table.classList.toggle(c, on.has(c));
    syncWrapper(table);
    this.classes.set(table, Array.from(on));
    this.derived.set(table, loc ? this.derivedFrom(loc, entry) : '');
    this.placement.request(table, { place: entry?.place ?? this.settings().place, breakout: this.wantsBreakout(entry) });
  }

  /** 让格子变成 look 的样子。已经是了就一个属性都不写：写属性会引起样式重算。 */
  private dress(cell: HTMLTableCellElement, look: CellLook, [rowSpan, colSpan]: readonly [number, number]): void {
    const want = describe(look, rowSpan, colSpan);
    if (describe(lookOf(cell), cell.rowSpan, cell.colSpan) !== want) {
      if (cell.rowSpan !== rowSpan) cell.rowSpan = rowSpan;
      if (cell.colSpan !== colSpan) cell.colSpan = colSpan;
      for (const k of CELL_ATTRS) setAttr(cell, k, look[k] ?? null);
      for (const k of CELL_VARS) setStyle(cell, k, look[k] ?? null);
    }
    this.cells.set(cell, want);
  }

  /** 暂时给格子换个背景色（调色板的预览）。 */
  paint(cell: HTMLTableCellElement, color: string | null): void {
    const look = colorLook(color);
    setAttr(cell, 'data-tt-bg', look['data-tt-bg'] ?? null);
    setAttr(cell, 'data-tt-ink', look['data-tt-ink'] ?? null);
    setStyle(cell, '--tt-cell-bg', look['--tt-cell-bg'] ?? null);
  }

  /** 从单元格内容算出来的部分（合并、斜线表头、数据条）。内容改了、而 Obsidian 没有重建表格时，要靠它发现。 */
  private derivedFrom({ table: tb }: TableLocation, entry: TableEntry | null): string {
    const merges = mergeModel(tableCells(tb));
    const parts: unknown[] = [merges.regions];
    if (entry?.diag) parts.push(tb.header[0]);
    if (entry?.colViz) {
      const viz = vizLookup(tb, entry.colViz, merges);
      parts.push(tb.rows.map((r, i) => r.map((_, j) => { const v = viz(i + 1, j); return v && v.from + v.to; })));
    }
    return JSON.stringify(parts);
  }

  isOutdated(table: HTMLTableElement, loc: TableLocation, entry: TableEntry | null): boolean {
    return this.derived.get(table) !== this.derivedFrom(loc, entry);
  }

  /** 表格是否还保持着上次应用的样子（Obsidian 重新渲染或重置属性后会不一致）。 */
  isIntact(table: HTMLTableElement): boolean {
    const classes = this.classes.get(table);
    if (!classes?.every((c) => table.classList.contains(c)) || !this.widths.isIntact(table)) return false;
    return Array.from(table.rows).every((tr) => Array.from(tr.cells).every((c) => this.cells.get(c) === describe(lookOf(c), c.rowSpan, c.colSpan)));
  }

  /** 去掉插件加的一切。 */
  clear(table: HTMLTableElement): void {
    this.placement.reset(table);
    this.widths.clear(table);
    this.merges.delete(table);
    table.classList.remove(...LOOK_CLASSES);
    syncWrapper(table);
    for (const tr of Array.from(table.rows)) {
      for (const c of Array.from(tr.cells)) { this.dress(c, {}, [1, 1]); this.cells.delete(c); }
    }
    this.classes.delete(table);
    this.derived.delete(table);
  }
}
