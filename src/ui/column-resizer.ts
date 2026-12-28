import { cellAt, cellOf, isRTL, tableOf, toPx, visibleBox } from '../dom';
import type TableStudioPlugin from '../main';
import type { Located } from '../tables/resolver';
import { orUnresolved } from '../notices';

/** 离列边框多近算碰到。 */
const HIT_ZONE = 5;
const DOUBLE_CLICK_MS = 400;
const MAX_WIDTH = 4000;
/** 改一次列宽、重新排版花的时间超过这么多毫秒，拖动就跟不上手了。 */
const SLOW_LAYOUT = 32;

export interface BorderHit { table: HTMLTableElement; col: number; x: number }

interface Drag {
  table: HTMLTableElement;
  col: number;
  startX: number;
  /** 从右往左排的表格，往左拖是变宽。 */
  sign: 1 | -1;
  startWidth: number;
  widths: number[];
  /** 拖动前的宽度；原来没有设过列宽时为 null。 */
  before: number[] | null;
  moved: boolean;
  /** 上千行的表格排一次版要几十毫秒：和 Excel 一样，拖动时只移动指示线，松手再改列宽。 */
  lineOnly: boolean;
  /** 上次真正改列宽时，边框的位置和宽度。 */
  edge: { x: number; width: number };
}

/** 拖动列边框调整列宽；双击适应内容。鼠标直接拖边框，触屏拖表格顶上的把手。 */
export class ColumnResizer {
  private active: Drag | null = null;
  private lastDown: { table: HTMLTableElement; col: number; time: number } | null = null;
  /** 这次按下是在操作列边框：到下次按下为止的 mousedown / click / dblclick 都不能让编辑器收到。 */
  private swallowing = false;
  private hovered: { el: Element; attr: string } | null = null;

  constructor(private readonly plugin: TableStudioPlugin) {}

  isDragging(table?: HTMLTableElement): boolean {
    return this.active !== null && (!table || this.active.table === table);
  }

  /** 鼠标在哪条列边框上。只看鼠标下的那一格的两条边，不用量整行。 */
  hitTest(e: MouseEvent, el: Element | null): BorderHit | null {
    const table = tableOf(el) ?? el?.closest('.el-table, .cm-table-widget, .table-wrapper')?.querySelector('table');
    if (!table || !this.plugin.resolver.isEnabled(table)) return null;
    const cell = cellOf(el);
    const box = (cell ?? table).getBoundingClientRect();
    if (!cell && (e.clientY < box.top - 2 || e.clientY > box.bottom + 2)) return null;
    const nearLeft = Math.abs(e.clientX - box.left) <= HIT_ZONE;
    const nearRight = Math.abs(e.clientX - box.right) <= HIT_ZONE;
    if (!nearLeft && !nearRight) return cell && cell.colSpan > 1 ? this.innerBorder(table, cell, e.clientX) : null;
    const atEnd = isRTL(table) ? nearLeft : nearRight;
    const x = nearRight ? box.right : box.left;
    if (!cell) return atEnd ? { table, col: (table.rows[0]?.cells.length ?? 0) - 1, x } : null; // 表格外面，紧挨着最后一列
    if (atEnd) return { table, col: cell.cellIndex + cell.colSpan - 1, x };
    return cell.cellIndex > 0 ? { table, col: cell.cellIndex - 1, x } : null;
  }

  /** 横向合并的格子里面，那几列之间的边框（看不见，但一样可以拖）。 */
  private innerBorder(table: HTMLTableElement, cell: HTMLTableCellElement, clientX: number): BorderHit | null {
    for (let col = cell.cellIndex; col < cell.cellIndex + cell.colSpan - 1; col++) {
      const x = this.edgeOf(table, col);
      if (x !== null && Math.abs(clientX - x) <= HIT_ZONE) return { table, col, x };
    }
    return null;
  }

  /* ---------------- 悬停 ---------------- */

  /** 返回要做的样式改动（先读后写，见 WindowScope）。 */
  hover(hit: BorderHit | null, el: Element): (() => void) | null {
    if (!hit) return this.hovered ? () => this.unhover() : null;
    const line = this.linePlacement(hit.table, hit.x);
    return () => { this.showLine(hit.table, line); this.mark(cellOf(el) ?? el); };
  }

  unhover(): void {
    if (this.active || !this.hovered) return;
    const doc = this.hovered.el.doc;
    this.mark(null);
    this.plugin.scopeOf(doc)?.existing('tt-resize-line')?.classList.remove('is-visible');
  }

  /** 只给鼠标下的那一格换成「调整列宽」光标：标在整个页面上的话，每次进出边框都要重算全页样式，大表格会掉帧。 */
  private mark(el: Element | null): void {
    if (this.hovered?.el === el) return;
    this.hovered?.el.removeAttribute(this.hovered.attr);
    const attr = el && cellOf(el) === el ? 'data-tt-rz' : 'data-tt-rz-box';
    el?.setAttribute(attr, '');
    this.hovered = el && { el, attr };
  }

  private linePlacement(table: HTMLTableElement, x: number): { x: number; top: number; height: number } {
    const { table: box, view } = visibleBox(table);
    const top = Math.max(box.top, view.top);
    return { x: Math.round(x), top: Math.round(top), height: Math.max(0, Math.round(Math.min(box.bottom, view.bottom) - top)) };
  }

  private showLine(table: HTMLTableElement, at: { x: number; top: number; height: number }): void {
    const line = this.plugin.scopeOf(table.doc)?.float('tt-resize-line');
    line?.setCssStyles({ transform: `translate(${at.x}px, ${at.top}px)`, height: toPx(at.height) });
    line?.classList.add('is-visible');
  }

  private showTip(table: HTMLTableElement, e: MouseEvent, width: number): void {
    const tip = this.plugin.scopeOf(table.doc)?.float('tt-width-tip');
    if (!tip) return;
    tip.textContent = `${width} px`;
    tip.setCssStyles({ transform: `translate(${Math.round(e.clientX + 14)}px, ${Math.round(e.clientY - 30)}px)` });
    tip.classList.add('is-visible');
  }

  /* ---------------- 拖动 ---------------- */

  private stop(e: Event): void {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  swallow(e: Event): void { if (this.swallowing) this.stop(e); }

  /** 有新的按下，不管按在哪里。 */
  newPress(): void { this.swallowing = false; }

  /** 鼠标按下。不在边框上时，记住点的是哪一格。 */
  press(e: PointerEvent, el: Element | null): void {
    const hit = this.hitTest(e, el);
    if (hit) this.grab(hit.table, hit.col, e); else this.plugin.current.remember(el);
  }

  /** 抓住第 col 列的边框（也用于触屏的把手）。短时间内抓两次就是双击：适应内容。 */
  grab(table: HTMLTableElement, col: number, e: PointerEvent): void {
    this.stop(e);
    this.swallowing = true;
    const last = this.lastDown;
    const time = Date.now();
    if (last?.table === table && last.col === col && time - last.time < DOUBLE_CLICK_MS) {
      this.lastDown = null;
      this.plugin.style.fit(table, e.shiftKey ? undefined : [col]);
      return;
    }
    this.lastDown = { table, col, time };
    if (!orUnresolved<Located>(this.plugin.tracker.locate(table))) return;

    const { widths } = this.plugin;
    const now = widths.measure(table);
    this.active = {
      table, col, startX: e.clientX, sign: isRTL(table) ? -1 : 1, startWidth: now[col] ?? 0,
      widths: now, before: widths.isSized(table) ? now.slice() : null, moved: false,
      lineOnly: false, edge: { x: e.clientX, width: now[col] ?? 0 },
    };
    widths.apply(table, now);
    table.doc.body.classList.add('tt-dragging');
    this.showTip(table, e, now[col] ?? 0);
  }

  drag(e: PointerEvent): void {
    const d = this.active;
    if (!d) return;
    const min = this.plugin.store.settings.minWidth;
    const w = Math.min(MAX_WIDTH, Math.max(min, Math.round(d.startWidth + d.sign * (e.clientX - d.startX))));
    // 还没动过就不改：只是点了一下时，比最小列宽还窄的列不能跳一下
    if (w !== d.widths[d.col] && (d.moved || e.clientX !== d.startX)) {
      d.widths[d.col] = w;
      d.moved = true;
      if (!d.lineOnly) this.resize(d, w, e.clientX);
    }
    const now = d.widths[d.col] ?? w;
    this.showLine(d.table, this.linePlacement(d.table, d.edge.x + d.sign * (now - d.edge.width)));
    this.showTip(d.table, e, now);
  }

  /** 真的改列宽，并量出边框的新位置（居中、靠右的表格，边框移动的距离和鼠标不一样）。 */
  private resize(d: Drag, width: number, pointerX: number): void {
    const start = performance.now();
    this.plugin.widths.apply(d.table, d.widths, true);
    // 标题行有合并时，被盖住的格子没有位置，要看设列宽的那一行
    const cell = this.plugin.widths.rowFor(d.table)?.cells[d.col];
    const box = cell && !cell.hasAttribute('data-tt-mh') ? cell.getBoundingClientRect() : null;
    d.edge = { x: box ? (d.sign === 1 ? box.right : box.left) : pointerX, width };
    d.lineOnly = performance.now() - start > SLOW_LAYOUT;
  }

  /** 松开鼠标。返回是不是在结束一次拖动。 */
  release(e: PointerEvent): boolean {
    const d = this.active;
    if (!d) return false;
    this.drag(e); // 松手的位置可能还没处理过：移动事件每帧只处理一次
    this.stop(e);
    this.end();
    if (d.moved) this.plugin.style.setWidths(d.table, d.widths);
    else if (!d.before) this.plugin.widths.clear(d.table);
    return true;
  }

  /** 按 Esc、切到别的窗口等：放弃这次拖动，恢复原来的宽度。 */
  cancel(e?: Event): void {
    const d = this.active;
    if (!d) return;
    if (e) this.stop(e);
    this.end();
    if (d.before) this.plugin.widths.apply(d.table, d.before); else this.plugin.widths.clear(d.table);
  }

  private end(): void {
    const table = this.active?.table;
    this.active = null;
    if (!table) return;
    this.plugin.placement.resized(table, () => false);
    table.doc.body.classList.remove('tt-dragging');
    const scope = this.plugin.scopeOf(table.doc);
    for (const name of ['tt-width-tip', 'tt-resize-line'] as const) scope?.existing(name)?.classList.remove('is-visible');
    this.mark(null);
    this.plugin.tableButton.moved();
  }

  forget(doc: Document): void {
    if (this.active?.table.doc === doc) this.active = null;
    if (this.hovered?.el.doc === doc) this.hovered = null;
    if (this.lastDown?.table.doc === doc) this.lastDown = null;
  }

  /** 第 col 列的边框在哪里（触屏把手用）。被合并盖住的返回 null。 */
  edgeOf(table: HTMLTableElement, col: number): number | null {
    const row = this.plugin.widths.rowFor(table);
    const cell = row && cellAt(table, row.rowIndex, col);
    if (!cell || cell.hasAttribute('data-tt-mh') || cell.colSpan > 1) return null;
    const box = cell.getBoundingClientRect();
    return isRTL(table) ? box.left : box.right;
  }
}
