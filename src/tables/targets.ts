import { cellOf, cellPos, tableOf } from '../dom';
import { t } from '../i18n';
import type { Located, TableResolver } from './resolver';

/* 操作的对象：选中了哪些格子、哪几行、哪几列。都用表格坐标（第 0 行是标题行）。 */

export type CellRef = readonly [row: number, col: number];

export type Shape =
  | { kind: 'cols'; idx: readonly number[] }
  | { kind: 'rows'; idx: readonly number[] }
  | { kind: 'cells'; cells: readonly CellRef[] }
  | { kind: 'table' };

/** label：在菜单里怎么称呼它。live：来自当前选区，真正执行时要重新读一次。 */
export type Target = Shape & { label: string; live?: boolean };

const SELECTED = ':is(td, th):is(.is-selected, [aria-selected="true"]), .table-cell-wrapper.is-selected';

/** 实时预览里框选的格子。 */
export function selectedCells(table: HTMLTableElement): HTMLTableCellElement[] {
  const cells = new Set<HTMLTableCellElement>();
  for (const el of Array.from(table.querySelectorAll(SELECTED))) {
    const cell = cellOf(el);
    if (cell && tableOf(cell) === table) cells.add(cell);
  }
  return Array.from(cells);
}

const ascending = (s: ReadonlySet<number>) => Array.from(s).sort((a, b) => a - b);

/** 选中的是整张表、若干整列、若干整行，还是一些格子。 */
export function shapeOf(table: HTMLTableElement, cells: readonly HTMLTableCellElement[]): Shape {
  const at = cells.map(cellPos);
  const rows = new Set(at.map((p) => p.row));
  const cols = new Set(at.map((p) => p.col));
  if (cells.length >= rows.size * cols.size) {
    const allRows = rows.size === table.rows.length;
    const allCols = cols.size === table.rows[0]?.cells.length;
    if (allRows && allCols) return { kind: 'table' };
    if (allRows) return { kind: 'cols', idx: ascending(cols) };
    if (allCols) return { kind: 'rows', idx: ascending(rows) };
  }
  return { kind: 'cells', cells: at.map((p): CellRef => [p.row, p.col]) };
}

/** 选区对应的操作对象；选中不到两格时没有。 */
export function selectionTarget(table: HTMLTableElement): Target | null {
  const cells = selectedCells(table);
  if (cells.length < 2) return null;
  const s = shapeOf(table, cells);
  switch (s.kind) {
    case 'cols': return { ...s, live: true, label: t('alignSelCols', { n: s.idx.length }) };
    case 'rows': return { ...s, live: true, label: t('alignSelRows', { n: s.idx.length }) };
    case 'cells': return { ...s, live: true, label: t('alignSelCells', { n: s.cells.length }) };
    case 'table': return { ...s, live: true, label: t('alignTable') };
  }
}

const MAX_NAME = 14;

/** 列名，用在菜单里（太长就截断）。 */
export function columnName(table: HTMLTableElement, col: number): string {
  const name = table.rows[0]?.cells[col]?.textContent.trim() ?? '';
  return name.length > MAX_NAME ? name.slice(0, MAX_NAME - 1) + '…' : name;
}

export function columnTarget(table: HTMLTableElement, col: number): Target {
  return { kind: 'cols', idx: [col], label: t('alignColN', { n: col + 1, name: columnName(table, col) }) };
}

const rowLabel = (row: number) => (row === 0 ? t('alignHeaderRow') : t('alignRowN', { n: row }));
export const rowTarget = (row: number): Target => ({ kind: 'rows', idx: [row], label: rowLabel(row) });
export const cellTarget = (row: number, col: number): Target => ({
  kind: 'cells', cells: [[row, col]], label: t('cellLabel', { row: rowLabel(row), c: col + 1 }),
});

/** 对象所在的格子（页面元素），用于预览颜色和确定吸管的起点。 */
export function cellsIn(table: HTMLTableElement, shape: Shape): HTMLTableCellElement[] {
  const all = Array.from(table.rows, (tr) => Array.from(tr.cells));
  switch (shape.kind) {
    case 'table': return all.flat();
    case 'cols': return all.flatMap((r) => r.filter((_, j) => shape.idx.includes(j)));
    case 'rows': return all.filter((_, i) => shape.idx.includes(i)).flat();
    case 'cells': return shape.cells.flatMap(([i, j]) => all[i]?.[j] ?? []);
  }
}

/** 记住最后点击（或光标所在）的格子，作为「本行 / 本列」。 */
export class CurrentCell {
  private at: { table: HTMLTableElement; path: string; start: number; row: number; col: number } | null = null;

  constructor(private readonly resolver: TableResolver) {}

  set(table: HTMLTableElement, loc: Located | null, row: number, col: number): void {
    this.at = { table, path: loc?.path ?? '', start: loc?.table.start ?? -1, row, col };
  }

  remember(el: Element | null): void {
    const cell = cellOf(el);
    const table = tableOf(cell);
    if (!cell || !table || !this.resolver.isEnabled(table)) return;
    const { row, col } = cellPos(cell);
    this.set(table, this.resolver.resolve(table), row, col);
  }

  /** 当前格子在不在这张表里。Obsidian 重建过表格的话，按源码位置认。 */
  in(table: HTMLTableElement): { row: number; col: number } | null {
    const at = this.at;
    if (!at) return null;
    if (at.table !== table) {
      if (at.table.isConnected) return null;
      const loc = this.resolver.resolve(table);
      if (loc?.path !== at.path || loc.table.start !== at.start) return null;
    }
    return { row: at.row, col: at.col };
  }

  forget(doc: Document): void {
    if (this.at?.table.doc === doc) this.at = null;
  }
}
