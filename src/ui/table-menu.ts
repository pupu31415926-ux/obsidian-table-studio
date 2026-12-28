import { Menu, Platform, type MenuItem } from 'obsidian';
import { t, type StringKey } from '../i18n';
import type TableStudioPlugin from '../main';
import { EXPORT_FORMATS, type ExportFormat } from '../markdown/export';
import type { MergePlan } from '../markdown/merge-plan';
import { mergeModel } from '../markdown/merges';
import { tableCells } from '../markdown/parse';
import type { SortDir } from '../markdown/values';
import {
  ALIGNS, DENSITIES, DENSITY_KEYS, PLACE_KEYS, STYLES, STYLE_KEYS, VIZ_KINDS, type Place, type VizKind,
} from '../model/options';
import { numericColumns } from '../render/viz';
import type { TableEntry } from '../store/entry';
import { colKeysOf } from '../store/keys';
import type { Located } from '../tables/resolver';
import { cellTarget, columnName, columnTarget, rowTarget, selectionTarget, type Target } from '../tables/targets';
import type { Point } from './color-popover';
import { iconName } from './icons';
import { notify, orUnresolved } from '../notices';

/** 官方类型里没有列出的子菜单接口。没有它的版本，改成关掉当前菜单后在原处打开下一级。 */
type SubmenuItem = MenuItem & { setSubmenu?: () => Menu };

const COPY_KEYS: Readonly<Record<ExportFormat, StringKey>> = { csv: 'copyCsv', tsv: 'copyTsv', html: 'copyHtml', latex: 'copyLatex' };
const VIZ_LABELS: Readonly<Record<VizKind, StringKey>> = { bar: 'vizBar', heat: 'vizHeat' };
const INSERT_COUNTS = [1, 2, 3, 5, 10];

/** 打开菜单时表格的情况，各级菜单都用它。 */
interface Context { table: HTMLTableElement; loc: Located; entry: TableEntry | null; pos: Point }

/** ⋯ 菜单、列边框的右键菜单，以及它们的下一级。 */
export class TableMenu {
  constructor(private readonly plugin: TableStudioPlugin) {}

  /* ---------------- 菜单项 ---------------- */

  private add(menu: Menu, title: string, icon: string | null, run: () => void, checked = false): MenuItem {
    let made!: MenuItem;
    menu.addItem((item) => {
      made = item.setTitle(title).setChecked(checked).onClick(run);
      if (icon) item.setIcon(icon);
    });
    return made;
  }

  /** 只作说明、不能点的一项。 */
  private note(menu: Menu, title: string): void {
    menu.addItem((item) => { item.setTitle(title).setDisabled(true); });
  }

  /** 带下一级的菜单项。 */
  private sub(menu: Menu, title: string, icon: string | null, ctx: Context, build: (menu: Menu) => void): void {
    menu.addItem((item: SubmenuItem) => {
      item.setTitle(title);
      if (icon) item.setIcon(icon);
      if (Platform.isDesktop && item.setSubmenu) { build(item.setSubmenu()); return; }
      item.onClick(() => ctx.table.win.setTimeout(() => this.popup(ctx, build), 0));
    });
  }

  private popup({ table, pos }: Pick<Context, 'table' | 'pos'>, build: (menu: Menu) => void): void {
    const menu = new Menu();
    build(menu);
    menu.showAtPosition(pos, table.doc); // 指明在哪个窗口：表格可能在弹出窗口里
  }

  private contextOf(table: HTMLTableElement, pos: Point): Context | null {
    const loc = table.isConnected ? orUnresolved(this.plugin.tracker.locate(table)) : null;
    return loc && { table, loc, entry: this.plugin.tables.find(loc), pos };
  }

  /* ---------------- ⋯ 菜单 ---------------- */

  /** anchor 是按钮（或表格）的位置，菜单出现在它下面。 */
  open(table: HTMLTableElement, anchor: { left: number; bottom: number }): void {
    const ctx = this.contextOf(table, { x: Math.round(anchor.left), y: Math.round(anchor.bottom + 4) });
    if (ctx) this.popup(ctx, (menu) => this.buildMain(menu, ctx));
  }

  private buildMain(menu: Menu, ctx: Context): void {
    const { table, loc, entry } = ctx;
    const { style, edit, store } = this.plugin;
    const s = store.settings;
    const headerRow = entry?.headerRow ?? s.headerRow;
    const headerCol = entry?.headerCol ?? s.headerColDefault;
    const diag = !!entry?.diag;
    const freezeRow = !!entry?.freezeRow;
    const freezeCol = !!entry?.freezeCol;

    this.add(menu, t('headerRow'), 'panel-top', () => style.set(table, { headerRow: !headerRow }), headerRow);
    this.add(menu, t('headerCol'), 'panel-left', () => style.set(table, { headerCol: !headerCol }), headerCol);
    this.add(menu, t('diagHeader'), 'slash', () => {
      style.set(table, { diag: diag ? undefined : true });
      if (!diag && !/[/\\／＼]/.test(loc.table.header[0] ?? '')) notify('diagHint', undefined, 8000);
    }, diag);
    this.sub(menu, t('styleMenu'), 'paintbrush', ctx, (m) => this.buildStyle(m, ctx));
    this.sub(menu, t('densitySub'), iconName('rows'), ctx, (m) => {
      const now = entry ? entry.density ?? s.density : 'd';
      for (const d of DENSITIES) this.add(m, t(DENSITY_KEYS[d]), null, () => style.set(table, { density: d }), d === now);
    });
    this.sub(menu, t('placeMenu'), 'align-center-horizontal', ctx, (m) => this.buildPlace(m, ctx));
    this.sub(menu, t('breakoutMenu'), 'move-horizontal', ctx, (m) => this.buildBreakout(m, ctx));

    menu.addSeparator();
    this.add(menu, t('freezeRow'), 'pin', () => style.set(table, { freezeRow: freezeRow ? undefined : true }), freezeRow);
    this.add(menu, t('freezeCol'), 'pin', () => style.set(table, { freezeCol: freezeCol ? undefined : true }), freezeCol);

    menu.addSeparator();
    this.sub(menu, t('alignMenu'), 'align-left', ctx, (m) => this.buildAlign(m, ctx));
    this.buildColor(menu, ctx);
    this.sub(menu, t('wrapMenu'), 'wrap-text', ctx, (m) => this.buildWrap(m, ctx));
    this.sub(menu, t('vizMenu'), iconName('bars'), ctx, (m) => this.buildViz(m, ctx, numericColumns(loc.table)));
    this.sub(menu, t('sortMenu'), 'arrow-up-down', ctx, (m) => this.buildSort(m, ctx));
    this.add(menu, t('transpose'), 'repeat', () => { void edit.transpose(loc); });
    this.buildRows(menu, ctx);
    if (mergeModel(tableCells(loc.table)).regions.length) this.add(menu, t('unmergeAll'), 'ungroup', () => { void edit.unmerge(table, null); });

    menu.addSeparator();
    this.sub(menu, t('copyMenu'), 'copy', ctx, (m) => {
      for (const f of EXPORT_FORMATS) this.add(m, t(COPY_KEYS[f]), null, () => { void edit.copyAs(table, f); });
    });
    this.sub(menu, t('lookMenu'), 'copy-check', ctx, (m) => {
      this.add(m, t('lookCopy'), 'copy', () => style.copyLook(table));
      this.add(m, t('lookPaste'), 'clipboard-paste', () => style.pasteLook(table)).setDisabled(!style.hasLook);
      this.add(m, t('lookAll'), 'files', () => { void style.applyLookToNote(table); });
    });

    menu.addSeparator();
    this.buildWidths(menu, table, !!entry?.widths);
    if (entry) this.add(menu, t('clearTable'), 'eraser', () => style.reset(loc));
  }

  private buildStyle(menu: Menu, { table, entry }: Context): void {
    const { style, store } = this.plugin;
    this.add(menu, t('stFollow', { v: t(STYLE_KEYS[store.settings.style]) }), null, () => style.set(table, { style: undefined }), !entry?.style);
    menu.addSeparator();
    for (const x of STYLES) this.add(menu, t(STYLE_KEYS[x]), null, () => style.set(table, { style: x }), entry?.style === x);
  }

  private buildPlace(menu: Menu, { table, entry }: Context): void {
    const { style, store, decorator } = this.plugin;
    const item = (place: Place, title: string, icon: string) => this.add(menu, title, icon, () => style.set(table, { place }), entry?.place === place);
    const wide = decorator.wantsBreakout(entry);
    this.add(menu, t('stFollow', { v: t(PLACE_KEYS[store.settings.place]) }), null, () => style.set(table, { place: undefined }), !entry?.place);
    menu.addSeparator();
    // 允许超出行宽时，靠左 / 居中 / 靠右是相对正文而言，另外可以靠编辑栏左右
    item('left', t(wide ? 'placeTextLeft' : 'left'), 'align-left');
    item('center', t(wide ? 'placeTextCenter' : 'center'), 'align-center');
    item('right', t(wide ? 'placeTextRight' : 'right'), 'align-right');
    menu.addSeparator();
    if (wide) {
      item('pane-left', t('placePaneLeft'), 'align-start-vertical');
      item('pane-right', t('placePaneRight'), 'align-end-vertical');
    } else this.note(menu, t('placePaneHint'));
  }

  private buildBreakout(menu: Menu, { table, entry }: Context): void {
    const { style, store } = this.plugin;
    const own = entry?.breakout;
    const set = (breakout: boolean | undefined) => () => style.set(table, { breakout });
    this.add(menu, t('boFollow', { v: t(store.settings.breakout ? 'boOn' : 'boOff') }), null, set(undefined), own === undefined);
    menu.addSeparator();
    this.add(menu, t('boOn'), 'move-horizontal', set(true), own === true);
    this.add(menu, t('boOff'), 'fold-horizontal', set(false), own === false);
  }

  /* ---------------- 对齐、颜色、换行、数据条 ---------------- */

  /** 可以操作的对象：选中的行 / 列 / 格子，以及当前格子所在的列、行和它本身。 */
  private targets(table: HTMLTableElement): Target[] {
    const picked = selectionTarget(table);
    const at = this.plugin.current.in(table);
    return [
      ...(picked && picked.kind !== 'table' ? [picked] : []),
      ...(at ? [columnTarget(table, at.col), rowTarget(at.row), cellTarget(at.row, at.col)] : []),
    ];
  }

  private buildAlign(menu: Menu, { table }: Context): void {
    const all: Target[] = [...this.targets(table), { kind: 'table', label: t('alignTable') }];
    all.forEach((target, i) => {
      if (i) menu.addSeparator();
      const title = (action: string) => t('targetAction', { target: target.label, action });
      for (const a of ALIGNS) this.add(menu, title(t(a)), `align-${a}`, () => this.plugin.align(table, target, a));
      if (target.kind === 'rows' || target.kind === 'cells') this.add(menu, title(t('clearAlign')), 'eraser', () => this.plugin.align(table, target, null));
    });
  }

  /** 只有一个对象时直接打开调色板，否则先选对象。 */
  private buildColor(menu: Menu, ctx: Context): void {
    const { table, pos } = ctx;
    const targets = this.targets(table);
    const open = (target: Target) => () => table.win.setTimeout(() => this.plugin.colorPopover.open(table, target, pos), 0);
    const [only] = targets;
    if (!only) this.add(menu, t('colorMenu'), 'palette', () => notify('needCell'));
    else if (targets.length === 1) this.add(menu, t('colorMenu'), 'palette', open(only));
    else {
      const icons = { cols: iconName('columns'), rows: iconName('rows'), cells: 'square', table: 'table' };
      this.sub(menu, t('colorMenu'), 'palette', ctx, (m) => {
        for (const target of targets) this.add(m, `${target.label}…`, icons[target.kind], open(target));
      });
    }
  }

  private isWrapped({ table, entry, loc }: Context, col: number): boolean {
    return this.plugin.decorator.isWrapped(entry, colKeysOf(loc.table)[col], this.plugin.widths.isSized(table));
  }

  private buildWrap(menu: Menu, ctx: Context): void {
    ctx.loc.table.header.forEach((_, col) => {
      const on = this.isWrapped(ctx, col);
      this.add(menu, columnTarget(ctx.table, col).label, null, () => this.plugin.style.setColumns(ctx.table, 'colWrap', [col], !on), on);
    });
  }

  private buildViz(menu: Menu, ctx: Context, cols: readonly number[]): void {
    const { table, loc, entry } = ctx;
    if (!cols.length) { this.note(menu, t('vizNoNumbers')); return; }
    const keys = colKeysOf(loc.table);
    cols.forEach((col, i) => {
      if (i) menu.addSeparator();
      const now = entry?.colViz?.[keys[col] ?? ''];
      const title = (action: string) => (cols.length > 1 ? t('targetAction', { target: columnTarget(table, col).label, action }) : action);
      // 再点一次已经选中的就是取消
      for (const v of VIZ_KINDS) {
        this.add(menu, title(t(VIZ_LABELS[v])), v === 'bar' ? iconName('bars') : 'flame', () => this.plugin.style.setColumns(table, 'colViz', [col], v === now ? null : v), v === now);
      }
      if (now) this.add(menu, title(t('vizNone')), 'eraser', () => this.plugin.style.setColumns(table, 'colViz', [col], null));
    });
  }

  /* ---------------- 排序、行 ---------------- */

  private buildSort(menu: Menu, ctx: Context): void {
    const { table, loc } = ctx;
    const by = (col: number, dir: SortDir) => () => { void this.plugin.edit.sortTable(table, col, dir); };
    const col = this.plugin.current.in(table)?.col ?? 0;
    const name = columnName(table, col);
    this.add(menu, t('sortAscCol', { n: col + 1, name }), 'arrow-up-narrow-wide', by(col, 'asc'));
    this.add(menu, t('sortDescCol', { n: col + 1, name }), 'arrow-down-wide-narrow', by(col, 'desc'));
    if (loc.table.cols < 2) return;
    menu.addSeparator();
    loc.table.header.forEach((_, j) => {
      if (j === col) return;
      this.sub(menu, t('sortByCol', { n: j + 1, name: columnName(table, j) }), null, ctx, (m) => {
        this.add(m, t('sortAsc'), 'arrow-up-narrow-wide', by(j, 'asc'));
        this.add(m, t('sortDesc'), 'arrow-down-wide-narrow', by(j, 'desc'));
      });
    });
  }

  /** 复制当前行 / 选中的行，在下方插入多行。 */
  private buildRows(menu: Menu, ctx: Context): void {
    const { table, loc } = ctx;
    const { edit, current } = this.plugin;
    const picked = selectionTarget(table);
    const at = current.in(table);
    const rows = picked?.kind === 'rows' ? picked.idx : at ? [at.row] : [];
    const data = rows.filter((i) => i >= 1);
    const title = picked?.kind === 'rows' ? t('dupRowsN', { n: data.length }) : t('dupRow');
    this.add(menu, title, 'copy-plus', () => { void edit.duplicate(table, data); }).setDisabled(!data.length);
    const after = rows[rows.length - 1] ?? loc.table.rows.length;
    this.sub(menu, t('insertRows'), 'list-plus', ctx, (m) => {
      for (const n of INSERT_COUNTS) this.add(m, t('nRows', { n }), null, () => { void edit.insert(table, after, n); });
    });
  }

  /** 合并。其他格子里也有内容时，先问要不要保留。 */
  merge(table: HTMLTableElement, plan: MergePlan, pos: Point): void {
    const { edit } = this.plugin;
    if (!plan.hasOther) { void edit.merge(table, plan.rect, 'keep'); return; }
    this.popup({ table, pos }, (menu) => {
      this.note(menu, t('mergeAsk'));
      this.add(menu, t('mergeKeepFirst'), 'square', () => { void edit.merge(table, plan.rect, 'keep'); });
      this.add(menu, t('mergeJoin'), 'text', () => { void edit.merge(table, plan.rect, 'join'); });
    });
  }

  /* ---------------- 列宽、列边框右键菜单 ---------------- */

  private buildWidths(menu: Menu, table: HTMLTableElement, canReset: boolean): void {
    const { style } = this.plugin;
    this.add(menu, t('fitAll'), 'table', () => style.fit(table));
    this.add(menu, t('distribute'), iconName('columns'), () => style.distribute(table));
    if (canReset) this.add(menu, t('resetWidths'), 'rotate-ccw', () => style.setWidths(table, undefined));
  }

  /** 右键列边框：这一列相关的操作。 */
  openForBorder(e: MouseEvent, el: Element | null): void {
    const { plugin } = this;
    const hit = plugin.resizer.hitTest(e, el);
    const ctx = hit && this.contextOf(hit.table, { x: e.clientX, y: e.clientY });
    if (!hit || !ctx) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    const { table, col } = hit;
    this.popup(ctx, (menu) => {
      const wrapped = this.isWrapped(ctx, col);
      this.add(menu, t('fitCol'), 'arrow-left-right', () => plugin.style.fit(table, [col]));
      this.add(menu, t('wrapThisCol'), 'wrap-text', () => plugin.style.setColumns(table, 'colWrap', [col], !wrapped), wrapped);
      this.add(menu, t('colorThisCol'), 'palette', () => table.win.setTimeout(() => plugin.colorPopover.open(table, columnTarget(table, col), ctx.pos), 0));
      if (numericColumns(ctx.loc.table).includes(col)) this.sub(menu, t('vizThisCol'), iconName('bars'), ctx, (m) => this.buildViz(m, ctx, [col]));
      menu.addSeparator();
      this.add(menu, t('sortThisAsc'), 'arrow-up-narrow-wide', () => { void plugin.edit.sortTable(table, col, 'asc'); });
      this.add(menu, t('sortThisDesc'), 'arrow-down-wide-narrow', () => { void plugin.edit.sortTable(table, col, 'desc'); });
      menu.addSeparator();
      this.buildWidths(menu, table, !!ctx.entry?.widths);
    });
  }
}
