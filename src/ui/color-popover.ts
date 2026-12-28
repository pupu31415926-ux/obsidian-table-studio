import { setIcon } from 'obsidian';
import { elementOf, winOf } from '../dom';
import { t } from '../i18n';
import type TableStudioPlugin from '../main';
import { normalizeHex, paintOf } from '../model/color';
import { COLORS, COLOR_KEYS } from '../model/options';
import type { Located } from '../tables/resolver';
import { cellsIn, type Target } from '../tables/targets';
import { pickColor } from './eyedropper';
import { notify, orUnresolved } from '../notices';
import { keepFocus, type WindowScope } from './window-scope';

export interface Point { x: number; y: number }

interface Session {
  scope: WindowScope;
  pop: HTMLElement;
  table: HTMLTableElement;
  loc: Located;
  target: Target;
  at: Point;
  /** 正在预览的格子，以及它们原来的颜色。 */
  preview: Map<HTMLTableCellElement, string | null> | null;
  /** 打开之前焦点在哪里：用键盘操作完要还回去。 */
  focus: HTMLElement | null;
}

/** 调色板：内置颜色、最近使用、自定义色值、吸管、无颜色。指到哪个颜色，表格上就先显示哪个颜色。 */
export class ColorPopover {
  private now: Session | null = null;

  constructor(private readonly plugin: TableStudioPlugin) {}

  /** 正在预览时，表格的样子暂时和设置不一致，不要改回去。 */
  isPreviewing(table: HTMLTableElement): boolean {
    return this.now?.table === table && this.now.preview !== null;
  }

  open(table: HTMLTableElement, target: Target, at: Point): void {
    this.hide();
    const scope = this.plugin.scopeOf(table.doc);
    const loc = orUnresolved(this.plugin.tracker.locate(table));
    if (!scope || !loc) return;
    const pop = scope.float('tt-color-pop', (el) => {
      keepFocus(el);
      el.setAttr('role', 'dialog');
    });
    this.now = { scope, pop, table, loc, target, at, preview: null, focus: null };
    pop.empty();
    pop.setAttr('aria-label', target.label);
    this.build(pop, target);
    pop.classList.add('is-visible');
    this.place(this.now);
    if (scope.usingKeyboard) {
      this.now.focus = scope.doc.activeElement as HTMLElement | null;
      this.items()[0]?.focus({ preventScroll: true });
    }
  }

  /** 放在 at 的位置，但不伸出窗口。 */
  private place({ scope: { win }, pop, at }: Session): void {
    const x = Math.max(4, Math.min(at.x, win.innerWidth - pop.offsetWidth - 4));
    const y = Math.max(4, Math.min(at.y, win.innerHeight - pop.offsetHeight - 4));
    pop.setCssStyles({ transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)` });
  }

  /** 页面滚动或窗口大小变了：收起。手机上点色值输入框会弹出键盘、改变窗口大小，这时只挪到看得见的地方。 */
  pageMoved(): void {
    const s = this.now;
    if (s?.scope.doc.activeElement?.closest('input') && s.pop.contains(s.scope.doc.activeElement)) this.place(s); else this.hide();
  }

  private build(pop: HTMLElement, target: Target): void {
    pop.createDiv({ cls: 'tt-pop-title', text: target.label });
    for (const c of COLORS) this.item(pop, t(COLOR_KEYS[c]), c);

    const recent = this.plugin.store.data.recentColors;
    if (recent.length) {
      const box = pop.createDiv({ cls: 'tt-pop-recent', attr: { role: 'group', 'aria-label': t('recentColors') } });
      for (const hex of recent) this.option(box.createSpan({ cls: 'tt-swatch tt-recent' }), hex, hex.toUpperCase());
    }
    pop.createDiv({ cls: 'tt-pop-sep' });
    this.buildCustom(pop.createDiv({ cls: 'tt-pop-custom' }));
    this.action(pop, t('eyedropper'), 'pipette', () => { void this.eyedrop(); });
    pop.createDiv({ cls: 'tt-pop-sep' });
    this.action(pop, t('clearColor'), 'eraser', () => this.apply(null));
  }

  /** 带色块的一行。 */
  private item(pop: HTMLElement, label: string, color: string): void {
    const row = pop.createDiv({ cls: 'tt-pop-item' });
    this.option(row, color);
    row.createSpan({ cls: 'tt-swatch' });
    row.createSpan({ cls: 'tt-pop-label', text: label });
  }

  /** 让 el 变成一个可以选的颜色：点击或按回车应用，指到或移到时预览。 */
  private option(el: HTMLElement, color: string, label?: string): void {
    el.dataset.color = color;
    el.style.setProperty('--tt-sw', paintOf(color));
    if (label) el.setAttr('aria-label', label);
    this.button(el, () => this.apply(color));
    el.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') this.preview(color); });
    el.addEventListener('pointerleave', () => this.endPreview());
    el.addEventListener('focus', () => this.preview(color));
    el.addEventListener('blur', () => this.endPreview());
  }

  private action(pop: HTMLElement, label: string, icon: string, run: () => void): void {
    const row = pop.createDiv({ cls: 'tt-pop-item' });
    setIcon(row.createSpan({ cls: 'tt-swatch is-icon' }), icon);
    row.createSpan({ cls: 'tt-pop-label', text: label });
    this.button(row, run);
  }

  private button(el: HTMLElement, run: () => void): void {
    el.setAttrs({ role: 'button', tabindex: '-1' });
    el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); run(); });
  }

  /** 自定义颜色：点色块打开系统的颜色选择器，或者直接输入色值。 */
  private buildCustom(row: HTMLElement): void {
    const start = this.plugin.store.data.recentColors[0] ?? '#ffcc00';
    const well = row.createEl('input', { cls: 'tt-pop-well', type: 'color', value: start, attr: { 'aria-label': t('customColor') } });
    const text = row.createEl('input', {
      cls: 'tt-pop-hex', type: 'text', placeholder: '#FFCC00', attr: { 'aria-label': t('customColor'), maxlength: 7, spellcheck: 'false', autocomplete: 'off' },
    });
    const s = this.now;
    // 系统的颜色选择器是点别处来确认的，那一下会先把调色板关掉，所以这里不看 this.now
    const custom = (hex: string) => {
      this.plugin.store.rememberColor(hex);
      this.hide();
      if (s) this.applyTo(s, hex);
    };
    well.addEventListener('input', () => { text.value = well.value.toUpperCase(); this.preview(well.value); });
    well.addEventListener('change', () => { if (well.value !== start) custom(well.value); });
    text.addEventListener('input', () => {
      const hex = normalizeHex(text.value);
      text.classList.remove('is-invalid');
      if (hex) { well.value = hex; this.preview(hex); } else this.endPreview();
    });
    text.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const hex = normalizeHex(text.value);
      if (hex) custom(hex); else { text.classList.add('is-invalid'); notify('hexInvalid'); }
    });
  }

  /* ---------------- 预览和应用 ---------------- */

  private preview(color: string): void {
    const s = this.now;
    if (!s) return;
    const { decorator } = this.plugin;
    s.preview ??= new Map(cellsIn(s.table, s.target).map((c) => [c, c.getAttribute('data-tt-bg')]));
    for (const cell of s.preview.keys()) decorator.paint(cell, color);
  }

  private endPreview(): void {
    const s = this.now;
    if (!s?.preview) return;
    for (const [cell, color] of s.preview) this.plugin.decorator.paint(cell, color);
    s.preview = null;
  }

  private apply(color: string | null): void {
    const s = this.now;
    this.hide();
    if (s) this.applyTo(s, color);
  }

  /** 打开调色板之后 Obsidian 可能重建过表格：按源码位置找回来。 */
  private applyTo({ table, loc, target }: Session, color: string | null): void {
    const live = table.isConnected ? table : this.plugin.tracker.elementFor(loc);
    if (live) this.plugin.style.color(live, target, color); else notify('unresolved');
  }

  private async eyedrop(): Promise<void> {
    const s = this.now;
    if (!s) return;
    this.hide();
    const cells = cellsIn(s.table, s.target);
    const box = (cells[s.target.kind === 'cols' ? 1 : 0] ?? cells[0] ?? s.table).getBoundingClientRect();
    const bg = cells[0] ? winOf(s.table).getComputedStyle(cells[0]).backgroundColor : 'transparent';
    const color = await pickColor(s.scope, { x: box.left + box.width / 2, y: box.top + box.height / 2, color: cells[0]?.dataset.ttBg ? paintOf(cells[0].dataset.ttBg) ?? bg : bg });
    if (!color) return;
    this.plugin.store.rememberColor(color);
    this.applyTo(s, color);
  }

  hide(): void {
    const s = this.now;
    if (!s) return;
    this.endPreview();
    this.now = null;
    s.pop.classList.remove('is-visible');
    if (s.focus?.isConnected && s.pop.contains(s.scope.doc.activeElement)) s.focus.focus({ preventScroll: true });
  }

  /* ---------------- 键盘 ---------------- */

  private items(): HTMLElement[] {
    return Array.from(this.now?.pop.querySelectorAll<HTMLElement>('[role="button"], input') ?? []);
  }

  onKey(e: KeyboardEvent): void {
    const s = this.now;
    if (!s) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.hide(); return; }
    const el = elementOf(e.target) as HTMLElement | null;
    if (!el || !s.pop.contains(el)) return;
    const typing = el.tagName === 'INPUT';
    if (!typing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); el.click(); return; }
    const sideways = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    if (sideways && typing) return; // 在输入框里移动光标
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey) ? 1
      : e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'Tab' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const items = this.items();
    items[(items.indexOf(el) + step + items.length) % items.length]?.focus({ preventScroll: true });
  }

  forget(doc: Document): void {
    if (this.now?.scope.doc === doc) this.now = null;
  }
}
