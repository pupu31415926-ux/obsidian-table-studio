import { fromPx, winOf, type AnyWindow } from '../dom';
import type { Place } from '../model/options';
import type { Settings } from '../store/data';

/** 正文栏、编辑区，以及要加宽的外层块。 */
interface Frame { column: HTMLElement; pane: HTMLElement; wrap: HTMLElement }

interface Wish { place: Place; breakout: boolean }

const WRAP_CLASSES = ['tt-bo', 'tt-bo-scroll'];
const FRAME_CLASSES = ['tt-place-frame', 'tt-pf-left', 'tt-pf-center', 'tt-pf-right', 'tt-pf-block'];

/**
 * 表格位置（靠左 / 居中 / 靠右 / 靠编辑栏两侧）和「超出限制行宽」。
 * 要先量出表格实际需要多宽才知道怎么放，所以在上完样式后的下一帧处理。
 */
export class Placement {
  private readonly wishes = new WeakMap<HTMLTableElement, Wish>();
  /** 为了让表格居中 / 靠右，加过样式的外层容器。 */
  private readonly frames = new WeakMap<HTMLTableElement, HTMLElement[]>();
  private readonly wraps = new WeakMap<HTMLTableElement, HTMLElement>();
  /** 上次排完版时的各项输入。都没变就不用再排：排一次要反复读写布局。 */
  private readonly done = new WeakMap<HTMLTableElement, string>();
  private readonly frameIds = new Map<AnyWindow, number>();

  constructor(
    private readonly settings: () => Settings,
    /** 监听元素大小变化（侧边栏、窗口、切换限制行宽、编辑内容），变化时会调用 relayout。 */
    private readonly observe: (el: Element) => void,
  ) {}

  /** 记下表格想要的位置，稍后排版。 */
  request(table: HTMLTableElement, wish: Wish): void {
    this.wishes.set(table, wish);
    this.schedule([table]);
  }

  private readonly pending = new Map<AnyWindow, Set<HTMLTableElement>>();

  schedule(tables: Iterable<HTMLTableElement>): void {
    for (const table of tables) {
      const win = winOf(table);
      const set = this.pending.get(win) ?? new Set();
      set.add(table);
      this.pending.set(win, set);
      if (this.frameIds.has(win)) continue;
      this.frameIds.set(win, win.requestAnimationFrame(() => {
        this.frameIds.delete(win);
        this.pending.delete(win);
        for (const tb of set) this.layout(tb);
      }));
    }
  }

  /** 窗口关闭或插件停用：取消还没执行的排版。 */
  release(win: AnyWindow): void {
    const id = this.frameIds.get(win);
    if (id !== undefined) win.cancelAnimationFrame(id);
    this.frameIds.delete(win);
    this.pending.delete(win);
  }

  /** 正文栏、编辑区或表格大小变了：重新排这个元素里的宽表格。 */
  resized(el: Element, isBusy: (table: HTMLTableElement) => boolean): void {
    const tables = el.tagName === 'TABLE' ? [el as HTMLTableElement] : Array.from(el.querySelectorAll<HTMLTableElement>('table[data-tt-bo]'));
    this.schedule(tables.filter((tb) => tb.hasAttribute('data-tt-bo') && !isBusy(tb)));
  }

  reset(table: HTMLTableElement): void {
    this.wishes.delete(table);
    this.pending.get(winOf(table))?.delete(table);
    this.clearFrames(table);
    this.clearBreakout(table);
  }

  private layout(table: HTMLTableElement): void {
    const wish = this.wishes.get(table);
    if (!wish || !table.isConnected) return;
    if (wish.breakout) {
      const settled = this.done.get(table) === this.inputs(table, wish);
      if (!settled) {
        this.clearFrames(table);
        this.breakOut(table, wish.place);
        this.done.set(table, this.inputs(table, wish));
      }
      if (table.getAttribute('data-tt-bo') === 'on') return;
    } else {
      this.clearBreakout(table);
    }
    this.clearFrames(table);
    // 没有超出时，「靠编辑栏左 / 右侧」按靠左 / 靠右处理
    const side = wish.place.replace('pane-', '');
    if (side !== 'auto') this.align(table, side as 'left' | 'center' | 'right');
  }

  /* ---------------- 超出限制行宽 ---------------- */

  /** 影响排版结果的全部输入，加上排版结果本身（被 Obsidian 重置时要重排）。只读布局，不写。 */
  private inputs(table: HTMLTableElement, wish: Wish): string {
    const f = this.frameOf(table);
    if (!f) return '';
    const pane = f.pane.getBoundingClientRect();
    const text = this.textEdges(f.column);
    return [
      wish.place, this.settings().breakoutMax, f.pane.clientWidth, Math.round(text.left - pane.left), Math.round(text.right - pane.left),
      table.offsetWidth, table.offsetHeight,
      table.getAttribute('data-tt-bo'), f.wrap.classList.contains('tt-bo'), f.wrap.style.cssText,
    ].join('|');
  }

  /**
   * 只处理正文里的表格：标注框、列表、引用、嵌入笔记里的表格不超出，免得撑乱这些块。
   */
  private frameOf(table: HTMLTableElement): Frame | null {
    if (table.closest('.callout, .markdown-embed, .internal-embed, li, blockquote, .print, .popover')) return null;
    const live = table.closest<HTMLElement>('.cm-content');
    const column = live ?? table.closest<HTMLElement>('.markdown-preview-sizer');
    const pane = column?.closest<HTMLElement>(live ? '.cm-scroller' : '.markdown-preview-view');
    if (!column || !pane) return null;
    let wrap = table.parentElement;
    while (wrap && wrap.parentElement !== column) wrap = wrap.parentElement;
    return wrap?.matches('.cm-table-widget, .cm-embed-block, .el-table') ? { column, pane, wrap } : null;
  }

  private clearBreakout(table: HTMLTableElement): void {
    this.done.delete(table);
    this.resetWrap(this.wraps.get(table));
    this.wraps.delete(table);
    table.removeAttribute('data-tt-bo');
  }

  private resetWrap(wrap: HTMLElement | undefined): void {
    wrap?.classList.remove(...WRAP_CLASSES);
    wrap?.style.removeProperty('--tt-bo-ml');
    wrap?.style.removeProperty('--tt-bo-w');
  }

  /**
   * 让放不下的表格超出正文栏：先在允许的最大宽度里让表格自然排版，量出需要的宽度；
   * 比正文栏宽（或位置选了靠编辑栏两侧）才真正超出，并按表格位置决定放在哪里。
   * 结果写在 data-tt-bo 里：on = 已超出，want = 允许超出但这次用不着。
   */
  private breakOut(table: HTMLTableElement, place: Place): void {
    const f = this.frameOf(table);
    if (!f) { this.clearBreakout(table); return; }
    const { column, pane, wrap } = f;
    const win = winOf(table);
    // 打印 / 导出 PDF 期间样式会把超出取消，此时不要重新测量，否则打印完表格就不再超出了
    if (win.matchMedia('print').matches) return;
    for (const el of [table, column, pane]) this.observe(el);
    const prev = this.wraps.get(table);
    if (prev !== wrap) this.resetWrap(prev);
    table.setAttribute('data-tt-bo', 'want');
    const giveUp = () => { this.resetWrap(wrap); this.wraps.delete(table); };

    // 1. 不加宽时的状态：外层块的位置、它留给表格的空间，以及正文、编辑区的范围
    wrap.classList.remove(...WRAP_CLASSES);
    const ws = win.getComputedStyle(wrap);
    // 外层块自带的内边距（实时预览的表格四周留了 16px 给增删行列的按钮和拖动手柄），不算表格的空间
    const chromeL = fromPx(ws.paddingLeft) + fromPx(ws.borderLeftWidth);
    const chromeR = fromPx(ws.paddingRight) + fromPx(ws.borderRightWidth);
    const origin = wrap.getBoundingClientRect().left - fromPx(ws.marginLeft); // margin-left 为 0 时的左边位置
    const normal = wrap.clientWidth - fromPx(ws.paddingLeft) - fromPx(ws.paddingRight); // 原来留给表格的宽度
    const text = this.textEdges(column);
    const ps = win.getComputedStyle(pane);
    const outerL = pane.getBoundingClientRect().left + pane.clientLeft;
    const outerR = outerL + pane.clientWidth;
    const paneL = outerL + fromPx(ps.paddingLeft);
    const paneR = outerR - fromPx(ps.paddingRight);
    // 表格本身能放的范围：编辑区内容区；按钮所在的内边距可以伸进编辑区的留白，但不能超出编辑区
    const minL = Math.max(paneL, outerL + chromeL);
    const maxR = Math.min(paneR, outerR - chromeR);
    const room = maxR - minL;
    const limit = Math.min(room, Math.max(normal, Math.floor((paneR - paneL) * this.settings().breakoutMax / 100)));
    const toPane = place === 'pane-left' || place === 'pane-right';
    if (limit <= normal + 1 && !toPane) { giveUp(); return; }

    // 2. 在最大宽度里让表格自然排版，量出它需要多宽
    const put = (left: number, width: number) => {
      wrap.style.setProperty('--tt-bo-ml', `${(left - chromeL - origin).toFixed(2)}px`);
      wrap.style.setProperty('--tt-bo-w', `${(width + chromeL + chromeR).toFixed(2)}px`);
    };
    put(minL, limit);
    wrap.classList.add('tt-bo');
    const needed = table.getBoundingClientRect().width;
    if (needed <= normal + 1 && !toPane) { giveUp(); return; }

    // 3. 按位置放：默认左边和正文对齐往右扩，放不下再往左挪；始终不出编辑区
    let width = Math.min(Math.ceil(needed), limit);
    const leftFor = (w: number) => {
      const clamp = (x: number) => Math.max(minL, Math.min(x, maxR - w));
      switch (place) {
        case 'pane-left': return minL;
        case 'pane-right': return maxR - w;
        case 'center': return clamp((text.left + text.right - w) / 2);
        case 'right': return clamp(text.right - w);
        default: return clamp(text.left);
      }
    };
    put(leftFor(width), width);
    // 4. 按实际结果校正：还有横向滚动条就把外层再放宽一点（按钮等可能伸出表格），表格位置有偏差就挪回来
    for (let k = 0; k < 3; k++) {
      const over = wrap.scrollWidth - wrap.clientWidth;
      if (over > 0.5 && width + over <= room + 0.5) { width += over; put(leftFor(width), width); continue; }
      const r = table.getBoundingClientRect();
      const dx = leftFor(Math.min(r.width, width)) - r.left;
      if (Math.abs(dx) <= 0.5) break;
      wrap.style.setProperty('--tt-bo-ml', `${(fromPx(wrap.style.getPropertyValue('--tt-bo-ml')) + dx).toFixed(2)}px`);
    }
    wrap.classList.toggle('tt-bo-scroll', needed > width + 1 && wrap.classList.contains('el-table'));
    this.wraps.set(table, wrap);
    table.setAttribute('data-tt-bo', 'on');
  }

  /** 正文文字的左右边界：实时预览按正文行，阅读视图按正文栏的内容区。 */
  private textEdges(column: HTMLElement): { left: number; right: number } {
    const el = column.querySelector(':scope > .cm-line') ?? column;
    const cs = winOf(el).getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      left: r.left + fromPx(cs.borderLeftWidth) + fromPx(cs.paddingLeft),
      right: r.right - fromPx(cs.borderRightWidth) - fromPx(cs.paddingRight),
    };
  }

  /* ---------------- 靠左 / 居中 / 靠右 ---------------- */

  private clearFrames(table: HTMLTableElement): void {
    for (const el of this.frames.get(table) ?? []) el.classList.remove(...FRAME_CLASSES);
    this.frames.delete(table);
  }

  /**
   * 样式表已经给表格加了外边距；如果实际位置不对（外面包着按表格宽度收缩的容器），
   * 就从里往外给这些容器也加上，直到位置正确。
   */
  private align(table: HTMLTableElement, side: 'left' | 'center' | 'right'): void {
    const host = table.closest('.cm-content, .markdown-preview-section, .markdown-preview-sizer, .callout-content, .markdown-embed-content')
      ?? table.closest('.markdown-rendered, .markdown-source-view');
    if (!host) return;
    const win = winOf(table);
    const hs = win.getComputedStyle(host);
    const isPlaced = () => {
      const h = host.getBoundingClientRect();
      const left = h.left + fromPx(hs.paddingLeft);
      const right = h.right - fromPx(hs.paddingRight);
      const r = table.getBoundingClientRect();
      if (r.width >= right - left - 2) return true; // 和页面一样宽，无所谓位置
      const gapL = r.left - left;
      const gapR = right - r.right;
      return side === 'center' ? Math.abs(gapL - gapR) <= 2 : (side === 'right' ? gapR : gapL) <= 2;
    };
    const frames: HTMLElement[] = [];
    for (let el = table.parentElement; el && el !== host && !isPlaced(); el = el.parentElement) {
      if (win.getComputedStyle(el).display.startsWith('inline')) el.classList.add('tt-pf-block');
      el.classList.add('tt-place-frame', `tt-pf-${side}`);
      frames.push(el);
    }
    if (frames.length) this.frames.set(table, frames);
  }
}
