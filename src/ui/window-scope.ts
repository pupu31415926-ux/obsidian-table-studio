import { Component } from 'obsidian';
import { elementOf, tableOf, type AnyWindow } from '../dom';
import type TableStudioPlugin from '../main';

/** 挂在 body 上的浮层。 */
export type FloatName = 'tt-resize-line' | 'tt-width-tip' | 'tt-table-btn' | 'tt-grips' | 'tt-sel-bar' | 'tt-color-pop';

/**
 * 一个窗口（主窗口或弹出窗口）里属于插件的一切：事件、监听器、浮层。
 * 窗口关闭或插件停用时 unload，全部一起消失，不会留下指向已关闭窗口的引用。
 */
export class WindowScope extends Component {
  readonly doc: Document;
  private readonly floats = new Map<FloatName, HTMLElement>();
  private readonly mutations: MutationObserver;
  private readonly sizes: ResizeObserver;
  private readonly sized = new WeakSet<Element>();
  /** 还没处理的鼠标移动。一帧里只处理最后一次：移动事件可以比屏幕刷新快得多。 */
  private move: PointerEvent | null = null;
  private frame = 0;
  /** 最近一次操作是不是用键盘：决定打开调色板时要不要把焦点移进去。 */
  usingKeyboard = false;

  constructor(private readonly plugin: TableStudioPlugin, readonly win: AnyWindow) {
    super();
    this.doc = win.document;
    this.mutations = new win.MutationObserver((r) => plugin.tracker.added(r));
    this.sizes = new win.ResizeObserver((entries) => {
      for (const en of entries) plugin.placement.resized(en.target, (tb) => plugin.resizer.isDragging(tb));
    });
  }

  override onload(): void {
    const { plugin, win, doc } = this;
    const { resizer, selectionBar, colorPopover, mergedCursor } = plugin;
    this.mutations.observe(doc.body, { childList: true, subtree: true });

    // 在捕获阶段监听：拖列宽时要赶在编辑器之前拦下事件
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, passive = false) => {
      this.registerDomEvent(win, type, fn, { capture: true, passive });
    };
    on('pointermove', (e) => { this.move = e; this.onNextFrame(); }, true);
    on('pointerdown', (e) => {
      this.usingKeyboard = false;
      resizer.newPress();
      this.move = null; // 按下之前的移动不再处理，免得把刚开始的操作冲掉
      const el = elementOf(e.target);
      if (!el?.closest('.tt-color-pop')) colorPopover.hide();
      if (el?.closest('.tt-float')) return;
      if (e.pointerType === 'touch') plugin.tableButton.touched(el);
      else if (e.button === 0) resizer.press(e, el);
    });
    on('pointerup', (e) => { if (!resizer.release(e) && !elementOf(e.target)?.closest('.tt-float')) selectionBar.checkSoon(); });
    on('pointercancel', () => resizer.cancel());
    for (const type of ['mousedown', 'mouseup', 'click', 'dblclick'] as const) on(type, (e) => resizer.swallow(e));
    on('contextmenu', (e) => plugin.menu.openForBorder(e, elementOf(e.target)));
    on('keydown', (e) => {
      this.usingKeyboard = true;
      if (e.key === 'Escape') { resizer.cancel(e); selectionBar.hide(); }
      colorPopover.onKey(e);
      mergedCursor.onKey(e);
    });
    on('keyup', () => selectionBar.checkSoon());
    on('focusout', (e) => { const table = tableOf(elementOf(e.target)); if (table) win.setTimeout(() => plugin.tracker.recheck(table), 50); }, true);
    on('blur', (e) => { if (e.target === win) resizer.cancel(); });
    on('resize', () => this.onScroll(), true);
    this.registerDomEvent(doc, 'scroll', (e) => { if (!elementOf(e.target)?.closest('.tt-float')) this.onScroll(); }, { capture: true, passive: true });
    this.registerDomEvent(doc, 'pointerleave', () => plugin.crosshair.clear(), { passive: true });
  }

  override onunload(): void {
    this.win.cancelAnimationFrame(this.frame);
    this.mutations.disconnect();
    this.sizes.disconnect();
    for (const el of this.floats.values()) el.remove();
    this.floats.clear();
    this.doc.body.classList.remove('tt-dragging');
  }

  /** 丢掉所有浮层，下次用到时重建（界面语言换了）。 */
  resetFloats(): void {
    for (const el of this.floats.values()) el.remove();
    this.floats.clear();
  }

  private onScroll(): void {
    const { plugin } = this;
    plugin.resizer.unhover();
    plugin.selectionBar.hide();
    plugin.colorPopover.pageMoved();
    this.scrolled = true;
    this.onNextFrame();
  }

  private scrolled = false;

  private onNextFrame(): void {
    if (this.frame) return;
    this.frame = this.win.requestAnimationFrame(() => {
      this.frame = 0;
      const { move, scrolled, plugin } = this;
      this.move = null;
      this.scrolled = false;
      if (scrolled) plugin.tableButton.reposition();
      if (move) this.moved(move);
    });
  }

  /**
   * 鼠标移动了。先读完所有位置，再改样式：交替读写会让浏览器在一帧里反复重新排版。
   */
  private moved(e: PointerEvent): void {
    const { resizer, tableButton, crosshair } = this.plugin;
    if (resizer.isDragging()) { resizer.drag(e); return; }
    const el = elementOf(e.target);
    if (!el) return;
    if (e.pointerType === 'touch') return;
    const idle = e.buttons === 0;
    const changes = [resizer.hover(idle ? resizer.hitTest(e, el) : null, el), idle ? tableButton.hover(el) : null];
    for (const change of changes) change?.();
    crosshair.update(idle ? el : null);
  }

  /** 监听元素大小变化。 */
  observeSize(el: Element): void {
    if (this.sized.has(el)) return;
    this.sized.add(el);
    this.sizes.observe(el);
  }

  /** 取一个浮层，第一次用到时才创建。 */
  float(name: FloatName, build?: (el: HTMLElement) => void): HTMLElement {
    let el = this.floats.get(name);
    if (!el?.isConnected) {
      el = this.doc.body.createDiv({ cls: ['tt-float', name] });
      this.floats.set(name, el);
      build?.(el);
    }
    return el;
  }

  /** 已经创建过的浮层，没有就是 null。 */
  existing(name: FloatName): HTMLElement | null {
    return this.floats.get(name) ?? null;
  }
}

/** 点浮层时不抢走编辑器的焦点和表格里的选区（输入框除外）。 */
export function keepFocus(el: HTMLElement): void {
  for (const type of ['pointerdown', 'mousedown'] as const) {
    el.addEventListener(type, (e) => {
      if (!elementOf(e.target)?.closest('input')) e.preventDefault();
    });
  }
}
