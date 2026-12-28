import { setIcon } from 'obsidian';
import { cellPos } from '../dom';
import { t } from '../i18n';
import type TableStudioPlugin from '../main';
import { planMerge, type MergePlan } from '../markdown/merge-plan';
import { formatNumber, statsOf } from '../markdown/values';
import { ALIGNS } from '../model/options';
import { selectedCells, selectionTarget, shapeOf, type CellRef, type Shape, type Target } from '../tables/targets';
import type { Point } from './color-popover';
import { iconName } from './icons';
import { keepFocus } from './window-scope';

const ANY_SELECTED = 'table.tt-managed :is(.is-selected, [aria-selected="true"])';

function countLabel(s: Shape): string {
  switch (s.kind) {
    case 'table': return t('tbTable');
    case 'cols': return t('tbCols', { n: s.idx.length });
    case 'rows': return t('tbRows', { n: s.idx.length });
    case 'cells': return t('tbCells', { n: s.cells.length });
  }
}

/** 实时预览里选中多个格子时出现的工具条：对齐、背景色、合并、行操作和统计。 */
export class SelectionBar {
  private timer = 0;
  private shown: HTMLElement | null = null;

  constructor(private readonly plugin: TableStudioPlugin) {}

  /** 松开鼠标或按键之后看看选中了什么。等一小会儿，Obsidian 要先更新选区。 */
  checkSoon(): void {
    if (!this.timer) this.timer = window.setTimeout(() => { this.timer = 0; this.check(); }, 40);
  }

  check(): void {
    for (const { doc } of this.plugin.scopes()) {
      // 每次松开按键都会来这里，绝大多数时候没有选中任何格子
      const table = doc.querySelector(ANY_SELECTED)?.closest('table');
      const cells = table && this.plugin.resolver.isEnabled(table) ? selectedCells(table) : [];
      if (table && cells.length >= 2) { this.show(table, cells); return; }
    }
    this.hide();
  }

  private show(table: HTMLTableElement, cells: readonly HTMLTableCellElement[]): void {
    const scope = this.plugin.scopeOf(table.doc);
    const target = selectionTarget(table);
    if (!scope || !target) return;
    const bar = scope.float('tt-sel-bar', (el) => { keepFocus(el); el.setAttr('role', 'toolbar'); });
    bar.empty();
    bar.setAttr('aria-label', t('selToolbar'));
    this.build(bar, table, cells, target);
    bar.classList.add('is-visible');
    this.shown = bar;

    const boxes = cells.map((c) => c.getBoundingClientRect());
    const top = boxes.reduce((v, r) => Math.min(v, r.top), Infinity);
    const bottom = boxes.reduce((v, r) => Math.max(v, r.bottom), -Infinity);
    const left = boxes.reduce((v, r) => Math.min(v, r.left), Infinity);
    const right = boxes.reduce((v, r) => Math.max(v, r.right), -Infinity);
    const { offsetWidth: w, offsetHeight: h } = bar;
    const { innerWidth, innerHeight } = scope.win;
    // 放在选区上方居中，放不下就放下面；始终不超出窗口
    const x = Math.max(4, Math.min((left + right - w) / 2, innerWidth - w - 4));
    const y = top - h - 8 >= 4 ? top - h - 8 : Math.min(bottom + 8, innerHeight - h - 4);
    bar.setCssStyles({ transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)` });
  }

  private build(bar: HTMLElement, table: HTMLTableElement, cells: readonly HTMLTableCellElement[], target: Target): void {
    const { plugin } = this;
    const shape = shapeOf(table, cells);
    bar.createSpan({ cls: 'tt-sel-label', text: countLabel(shape) });

    for (const a of ALIGNS) this.button(bar, `align-${a}`, t(a), () => plugin.align(table, target, a));
    if (shape.kind === 'rows' || shape.kind === 'cells') this.button(bar, 'eraser', t('clearAlign'), () => plugin.align(table, target, null));
    this.button(bar, 'palette', t('tbColor'), (at) => table.win.setTimeout(() => plugin.colorPopover.open(table, target, at), 0));

    const loc = plugin.resolver.resolve(table);
    const plan = loc && planMerge(loc.table, cells.map((c): CellRef => { const { row, col } = cellPos(c); return [row, col]; }));
    if (plan) this.buildMerge(bar, table, plan);

    if (shape.kind === 'rows') {
      const data = shape.idx.filter((i) => i >= 1);
      const last = shape.idx[shape.idx.length - 1] ?? 0;
      if (data.length) this.button(bar, 'copy-plus', t('dupRowsN', { n: data.length }), () => { void plugin.edit.duplicate(table, data); });
      this.button(bar, 'list-plus', t('insertRowsN', { n: shape.idx.length }), () => { void plugin.edit.insert(table, last, shape.idx.length); });
    }
    if (plugin.store.settings.selStats) this.buildStats(bar, cells);
  }

  private buildMerge(bar: HTMLElement, table: HTMLTableElement, plan: MergePlan): void {
    const { menu, edit } = this.plugin;
    if (plan.canMerge) this.button(bar, iconName('merge'), t('mergeCells'), (at) => menu.merge(table, plan, at)).classList.add('tt-sel-merge');
    else if (plan.reason) {
      const b = this.button(bar, iconName('merge'), t(plan.reason), null);
      b.classList.add('tt-sel-merge', 'is-disabled');
      b.setAttr('aria-disabled', 'true');
    }
    if (plan.canUnmerge) this.button(bar, iconName('split'), t('unmergeCells'), () => { void edit.unmerge(table, plan.rect); });
  }

  private buildStats(bar: HTMLElement, cells: readonly HTMLTableCellElement[]): void {
    const st = statsOf(cells.filter((c) => !c.hasAttribute('data-tt-mh')).map((c) => c.textContent));
    const num = (n: number) => formatNumber(n, st.pct);
    const parts = [`${t('sCount')} ${st.count}`];
    if (st.nums) parts.push(`${t('sSum')} ${num(st.sum)}`, `${t('sAvg')} ${num(st.avg)}`, `${t('sMin')} ${num(st.min)}`, `${t('sMax')} ${num(st.max)}`);
    bar.createSpan({ cls: 'tt-sel-stats', text: parts.join(' · ') });
  }

  /** run 收到按钮下方的位置，用来打开下一级菜单。为 null 时按钮只显示说明。 */
  private button(bar: HTMLElement, icon: string, title: string, run: ((below: Point) => void) | null): HTMLElement {
    const b = bar.createEl('button', { cls: 'tt-sel-btn clickable-icon', attr: { 'aria-label': title } });
    setIcon(b, icon);
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!run) return;
      const r = b.getBoundingClientRect();
      this.hide();
      run({ x: Math.round(r.left), y: Math.round(r.bottom + 4) });
    });
    return b;
  }

  hide(): void {
    this.shown?.classList.remove('is-visible');
    this.shown = null;
  }

  forget(doc: Document): void {
    if (this.shown?.doc === doc) this.shown = null;
  }
}
