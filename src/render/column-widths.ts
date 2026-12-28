import { fromPx, setStyle, toPx, winOf } from '../dom';
import type { Settings } from '../store/data';
import { syncWrapper } from './wrapper';

const CELL_PROPS = ['width', 'min-width', 'max-width', '--tt-pct'];
const MIN_PX = 16;

const isPlain = (row: HTMLTableRowElement) => Array.from(row.cells).every((c) => !c.hasAttribute('data-tt-mh') && !c.hasAttribute('data-tt-span'));

/** 列宽的测量和应用。 */
export class ColumnWidths {
  constructor(private readonly settings: () => Settings) {}

  isSized(table: HTMLTableElement): boolean { return table.classList.contains('tt-sized'); }

  /**
   * 设列宽用的行：浏览器的固定列宽只看第一行，第一行没有合并就用它；
   * 第一行有合并时改用第一个没有合并的行，并让表格按内容排版（每列的最小 / 最大宽度锁死，效果一样）。
   */
  rowFor(table: HTMLTableElement): HTMLTableRowElement | null {
    const first = table.rows[0];
    if (!first || isPlain(first)) return first ?? null;
    const rows = Array.from(table.rows);
    const n = Math.max(...rows.map((x) => x.cells.length));
    return rows.find((x) => x.cells.length === n && isPlain(x)) ?? first;
  }

  /** 各列现在的宽度。 */
  measure(table: HTMLTableElement): number[] {
    const cells = Array.from(this.rowFor(table)?.cells ?? []);
    const out = cells.map((c) => (c.hasAttribute('data-tt-mh') ? this.settings().defaultWidth : Math.round(c.getBoundingClientRect().width)));
    // 每一行都有合并时：合并格子的宽度平分给它跨过的列
    cells.forEach((c, j) => {
      if (c.colSpan > 1) out.fill(Math.round((out[j] ?? 0) / c.colSpan), j, j + c.colSpan);
    });
    return out;
  }

  /** dragging：拖动过程中设宽度的行不会换，不用每一步都检查别的行。 */
  apply(table: HTMLTableElement, widths: readonly (number | null)[], dragging = false): void {
    const row = this.rowFor(table);
    if (!row) return;
    if (!dragging) {
      // 合并改变后设宽度的行可能换了：清掉别的行上次设过的宽度
      for (const tr of Array.from(table.rows)) if (tr !== row) this.clearRow(tr);
    }
    const cells = Array.from(row.cells);
    const px = cells.map((_, j) => Math.max(MIN_PX, Math.round(widths[j] ?? this.settings().defaultWidth)));
    const total = px.reduce((a, w) => a + w, 0);
    cells.forEach((c, j) => {
      const w = px[j] ?? 0;
      for (const p of ['width', 'min-width', 'max-width']) setStyle(c, p, toPx(w));
      // 打印时如果比纸宽，按这个比例缩到纸张宽度（见样式表的 @media print）
      setStyle(c, '--tt-pct', `${(w / total * 100).toFixed(4)}%`);
    });
    setStyle(table, '--tt-total', toPx(total)); // 表格总宽由样式表按它设置
    table.classList.toggle('tt-layout-auto', row !== table.rows[0]);
    table.classList.toggle('tt-sized', true); // 和 add 不同：已经有了就不写
    syncWrapper(table);
  }

  clear(table: HTMLTableElement): void {
    table.classList.remove('tt-sized', 'tt-layout-auto');
    setStyle(table, '--tt-total', null);
    for (const tr of Array.from(table.rows)) this.clearRow(tr);
    syncWrapper(table);
  }

  private clearRow(tr: HTMLTableRowElement): void {
    for (const c of Array.from(tr.cells)) {
      if (c.style.width) for (const p of CELL_PROPS) c.style.removeProperty(p);
    }
  }

  /** 列宽还在不在（Obsidian 重新渲染格子时会丢）。 */
  isIntact(table: HTMLTableElement): boolean {
    return !this.isSized(table) || Array.from(this.rowFor(table)?.cells ?? []).every((c) => c.style.width);
  }

  /**
   * 若干列内容的自然宽度（不换行时的宽度），用于「适应内容」。
   * 先读完所有样式，再一次放进页面、一次量完：逐格「放进去就量」会让浏览器反复重新排版，大表格要卡好几秒。
   */
  natural(table: HTMLTableElement, cols: readonly number[]): Map<number, number> {
    const win = winOf(table);
    const jobs: { col: number; probe: HTMLElement; extra: number }[] = [];
    const box = createDiv({ cls: 'tt-measure' }); // 先不放进页面，读样式时就不会触发重排
    for (const row of Array.from(table.rows)) {
      for (const col of cols) {
        const cell = row.cells[col];
        if (!cell || cell.colSpan > 1 || cell.hasAttribute('data-tt-mh')) continue;
        const cs = win.getComputedStyle(cell);
        const probe = box.createDiv();
        probe.setCssStyles({ font: cs.font, letterSpacing: cs.letterSpacing });
        probe.append(...Array.from(cell.childNodes, (ch) => ch.cloneNode(true)));
        let extra = fromPx(cs.paddingLeft) + fromPx(cs.paddingRight) + fromPx(cs.borderLeftWidth) + fromPx(cs.borderRightWidth);
        const inner = cell.querySelector(':scope > .table-cell-wrapper');
        if (inner) {
          const ics = win.getComputedStyle(inner);
          extra += fromPx(ics.paddingLeft) + fromPx(ics.paddingRight);
        }
        jobs.push({ col, probe, extra });
      }
    }
    table.doc.body.appendChild(box);
    const widest = new Map(cols.map((c) => [c, 0]));
    for (const { col, probe, extra } of jobs) widest.set(col, Math.max(widest.get(col) ?? 0, probe.getBoundingClientRect().width + extra));
    box.remove();
    const { minWidth, maxAutoWidth } = this.settings();
    return new Map(Array.from(widest, ([c, w]) => [c, Math.min(maxAutoWidth, Math.max(minWidth, Math.ceil(w) + 4))]));
  }
}
