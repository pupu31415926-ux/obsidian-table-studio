/* DOM 小工具。笔记可以在单独的窗口里打开，每个窗口有自己的 document 和构造函数，所以都从元素出发去取。 */

export type AnyWindow = Window & typeof globalThis;

export function winOf(el: Node): AnyWindow {
  return el.win as AnyWindow;
}

/** 属性值没变就不写：每次写属性都会触发样式重算和 MutationObserver。null 表示去掉这个属性。 */
export function setAttr(el: Element, name: string, value: string | null): void {
  if (value === null) { if (el.hasAttribute(name)) el.removeAttribute(name); } else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

/** 同上，用于行内样式（包括 CSS 变量）。 */
export function setStyle(el: HTMLElement, prop: string, value: string | null): void {
  if (el.style.getPropertyValue(prop) === (value ?? '')) return;
  if (value === null) el.style.removeProperty(prop); else el.style.setProperty(prop, value);
}

export const toPx = (v: number) => `${v}px`;
export const fromPx = (css: string) => parseFloat(css) || 0;

/** 事件目标 → 元素；不是元素（比如 window、文字节点）或已经不在页面上时返回 null。 */
export function elementOf(target: EventTarget | null): Element | null {
  const node = target as Node | null;
  return node && 'nodeType' in node && node.nodeType === 1 && node.isConnected ? (node as Element) : null;
}

export const tableOf = (el: Element | null) => el?.closest('table') ?? null;
export const cellOf = (el: Element | null) => el?.closest<HTMLTableCellElement>('td, th') ?? null;

/** 格子在页面表格里的位置（表格坐标：0 = 标题行）。 */
export function cellPos(cell: HTMLTableCellElement): { row: number; col: number } {
  return { row: (cell.parentElement as HTMLTableRowElement).rowIndex, col: cell.cellIndex };
}

export const cellAt = (table: HTMLTableElement, row: number, col: number) => table.rows[row]?.cells[col] ?? null;

export interface Box { left: number; top: number; right: number; bottom: number }

/** 笔记的滚动区域。 */
const SCROLLER = '.markdown-preview-view, .cm-scroller, .markdown-embed-content';
export const scrollerOf = (table: HTMLTableElement) => table.closest<HTMLElement>(SCROLLER);

/** 表格所在的内部滚动框（冻结或很宽时表格在框内滚动），没有则返回 null。 */
function scrollBoxOf(table: HTMLTableElement): HTMLElement | null {
  const win = winOf(table);
  const stop = scrollerOf(table) ?? table.doc.body;
  for (let el = table.parentElement; el && el !== stop; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) continue;
    const cs = win.getComputedStyle(el);
    if (/auto|scroll/.test(cs.overflowX + cs.overflowY)) return el;
  }
  return null;
}

/** 表格当前可见部分：表格本身与内部滚动框、笔记滚动区域的交集。 */
export function visibleBox(table: HTMLTableElement): { table: Box; view: Box } {
  const r = table.getBoundingClientRect();
  const inner = scrollBoxOf(table)?.getBoundingClientRect() ?? r;
  const win = winOf(table);
  const view = scrollerOf(table)?.getBoundingClientRect() ?? { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight };
  return {
    table: {
      left: Math.max(r.left, inner.left),
      top: Math.max(r.top, inner.top),
      right: Math.min(r.right, inner.right),
      bottom: Math.min(r.bottom, inner.bottom),
    },
    view: { left: view.left, top: view.top, right: view.right, bottom: view.bottom },
  };
}

/** 从右往左排的表格：列边框在格子左边，往左拖才是变宽。 */
export const isRTL = (table: HTMLTableElement) => winOf(table).getComputedStyle(table).direction === 'rtl';
