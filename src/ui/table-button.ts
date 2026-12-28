import { setIcon } from 'obsidian';
import { tableOf, visibleBox } from '../dom';
import { t } from '../i18n';
import type TableStudioPlugin from '../main';
import { iconName } from './icons';
import { keepFocus } from './window-scope';

const HIDE_DELAY = 450;
/** 鼠标在同一张表里移动时，按钮的位置隔这么久才重新核对一次。 */
const RECHECK = 250;

/** 表格左上角的 ⋯ 按钮。触屏上点一下表格时出现，同时在各列边框上方显示可以拖动的把手。 */
export class TableButton {
  private table: HTMLTableElement | null = null;
  private placedAt = 0;
  private hideTimer = 0;
  private touch = false;

  constructor(private readonly plugin: TableStudioPlugin) {}

  /** 鼠标移到了 el 上。返回要做的样式改动（先读后写，见 WindowScope）。 */
  hover(el: Element): (() => void) | null {
    if (el.closest('.tt-table-btn, .tt-sel-bar, .tt-grips')) { this.keep(); return null; }
    const table = tableOf(el);
    if (!table || !this.plugin.resolver.isEnabled(table)) { this.hideSoon(); return null; }
    this.keep();
    if (table === this.table && performance.now() - this.placedAt < RECHECK) return null;
    this.setTable(table, false);
    return this.place();
  }

  /** 触屏没有悬停：点一下表格就显示，点别处收起。 */
  touched(el: Element | null): void {
    if (el?.closest('.menu')) return;
    const table = tableOf(el);
    if (!table || !this.plugin.resolver.isEnabled(table)) { this.hide(); return; }
    this.plugin.current.remember(el);
    this.setTable(table, true);
    this.place()();
  }

  private setTable(table: HTMLTableElement, touch: boolean): void {
    if (this.table && this.table.doc !== table.doc) this.hide();
    this.table = table;
    this.touch = touch;
  }

  /** 页面滚动了，或者表格的大小变了。 */
  reposition(): void { if (this.table) this.place()(); }
  moved(): void { this.placedAt = 0; if (this.touch) this.reposition(); }

  /** 量出位置，返回「把按钮放过去」的动作。 */
  private place(): () => void {
    const { table } = this;
    const scope = table?.isConnected ? this.plugin.scopeOf(table.doc) : null;
    if (!table || !scope) return () => this.hide();
    this.placedAt = performance.now();
    // 固定在表格「可见区域」的左上角：表格在冻结 / 横向滚动框里滚动时按钮不跟着动
    const { table: box, view } = visibleBox(table);
    const size = (table.doc.body.classList.contains('is-mobile') ? 34 : 22) + 4;
    const left = Math.max(view.left + 2, box.left - size);
    // 长表格往下滚、左上角已经看不见时，按钮停在可见区域顶端，不用滚回去
    const top = Math.max(box.top - size, view.top + 4);
    const visible = box.bottom >= top + size && top < view.bottom;
    const edges = this.touch && visible
      ? this.plugin.widths.measure(table).flatMap((_, col) => {
        const x = this.plugin.resizer.edgeOf(table, col);
        return x !== null && x >= box.left - 1 && x <= box.right + 1 ? [{ col, x }] : [];
      })
      : [];
    return () => {
      const btn = scope.float('tt-table-btn', (el) => this.build(el));
      btn.setCssStyles({ transform: `translate(${Math.round(left)}px, ${Math.round(top)}px)` });
      btn.classList.toggle('is-visible', visible);
      this.placeGrips(table, edges, top);
    };
  }

  private build(btn: HTMLElement): void {
    btn.setAttrs({ role: 'button', 'aria-haspopup': 'menu', 'aria-label': t('tableMenu') });
    setIcon(btn, iconName('more'));
    keepFocus(btn);
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.table) this.plugin.menu.open(this.table, btn.getBoundingClientRect());
    });
  }

  private placeGrips(table: HTMLTableElement, edges: readonly { col: number; x: number }[], top: number): void {
    const scope = this.plugin.scopeOf(table.doc);
    if (!edges.length) { scope?.existing('tt-grips')?.classList.remove('is-visible'); return; }
    const box = scope?.float('tt-grips', keepFocus);
    if (!box) return;
    // 正在拖的把手不能换掉，否则浏览器会中断这次触摸
    while (box.childElementCount > edges.length) box.lastElementChild?.remove();
    edges.forEach(({ col, x }, i) => {
      const grip = (box.children[i] as HTMLElement | undefined) ?? box.createDiv({ cls: 'tt-grip' });
      grip.setAttrs({ role: 'separator', 'aria-orientation': 'vertical', 'aria-label': t('gripLabel', { n: col + 1 }) });
      grip.setCssStyles({ transform: `translate(${Math.round(x)}px, ${Math.round(top)}px)` });
      grip.onpointerdown = (e) => this.plugin.resizer.grab(table, col, e);
    });
    box.classList.add('is-visible');
  }

  private keep(): void {
    window.clearTimeout(this.hideTimer);
    this.hideTimer = 0;
  }

  private hideSoon(): void {
    if (this.table && !this.hideTimer) this.hideTimer = window.setTimeout(() => this.hide(), HIDE_DELAY);
  }

  hide(): void {
    this.keep();
    const scope = this.table && this.plugin.scopeOf(this.table.doc);
    for (const name of ['tt-table-btn', 'tt-grips'] as const) scope?.existing(name)?.classList.remove('is-visible');
    this.table = null;
  }

  forget(doc: Document): void {
    if (this.table?.doc === doc) { this.keep(); this.table = null; }
  }
}
