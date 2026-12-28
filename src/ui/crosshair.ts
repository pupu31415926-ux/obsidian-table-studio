import { cellOf, cellPos, setAttr, tableOf } from '../dom';
import { intersects, rectOf, type MergeModel, type Rect } from '../markdown/merges';
import type TableStudioPlugin from '../main';

/** 悬停十字高亮：鼠标所在的行和列同时淡淡高亮，方便看大表格。 */
export class Crosshair {
  private now: { cell: HTMLTableCellElement; table: HTMLTableElement; marks: ReadonlyMap<Element, string> } | null = null;

  constructor(private readonly plugin: TableStudioPlugin) {}

  update(el: Element | null): void {
    const cell = this.plugin.store.settings.crosshair ? cellOf(el) : null;
    const table = tableOf(cell);
    if (!cell || !table?.classList.contains('tt-managed') || !this.plugin.resolver.isEnabled(table)) { this.clear(); return; }
    if (this.now?.cell === cell) return;
    const marks = this.marksFor(table, cell);
    // 只改和上一次不同的格子
    for (const c of this.now?.marks.keys() ?? []) if (!marks.has(c)) c.removeAttribute('data-tt-xh');
    for (const [c, v] of marks) setAttr(c, 'data-tt-xh', v);
    this.now = { cell, table, marks };
  }

  private marksFor(table: HTMLTableElement, cell: HTMLTableCellElement): Map<Element, string> {
    const merges = this.plugin.decorator.mergesOf(table);
    const cells = merges ? this.crossMerged(table, cell, merges) : this.cross(table, cell);
    return new Map(cells.map((c) => [c, c === cell ? '2' : '1']));
  }

  private cross(table: HTMLTableElement, cell: HTMLTableCellElement): Element[] {
    const { row, col } = cellPos(cell);
    return [...Array.from(table.rows).flatMap((tr) => tr.cells[col] ?? []), ...Array.from(table.rows[row]?.cells ?? [])];
  }

  /** 有合并的表格：只要合并区域碰到这一行或这一列就算。 */
  private crossMerged(table: HTMLTableElement, cell: HTMLTableCellElement, merges: MergeModel): Element[] {
    const boxOf = (c: HTMLTableCellElement): Rect => { const { row, col } = cellPos(c); return merges.at(row, col)?.region ?? rectOf(row, col); };
    const box = boxOf(cell);
    const rowBand = { ...box, c0: 0, c1: Infinity };
    const colBand = { ...box, r0: 0, r1: Infinity };
    return Array.from(table.rows).flatMap((tr) => Array.from(tr.cells)).filter((c) => {
      const b = boxOf(c);
      return !c.hasAttribute('data-tt-mh') && (intersects(b, rowBand) || intersects(b, colBand));
    });
  }

  clear(): void {
    for (const c of this.now?.marks.keys() ?? []) c.removeAttribute('data-tt-xh');
    this.now = null;
  }

  forget(doc: Document): void {
    if (this.now?.table.doc === doc) this.now = null;
  }
}
