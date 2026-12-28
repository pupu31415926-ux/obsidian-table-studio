import { MarkdownView, Plugin } from 'obsidian';
import { EditActions } from './actions/edit-actions';
import { StyleActions } from './actions/style-actions';
import { addCommands, tableAtCursor } from './commands';
import { visibleBox, type AnyWindow } from './dom';
import { setLang, t } from './i18n';
import type { Align } from './model/options';
import { ColumnWidths } from './render/column-widths';
import { Decorator } from './render/decorator';
import { Placement } from './render/placement';
import { SettingsTab } from './settings-tab';
import { DataStore } from './store/data-store';
import { History, type Step, type Travelled } from './store/history';
import { TableStore } from './store/table-store';
import { TableResolver } from './tables/resolver';
import { CurrentCell, type Target } from './tables/targets';
import { TableTracker } from './tables/tracker';
import { ColorPopover } from './ui/color-popover';
import { ColumnResizer } from './ui/column-resizer';
import { Crosshair } from './ui/crosshair';
import { MergedCursor } from './ui/merged-cursor';
import { ActionNotice, notify } from './notices';
import { SelectionBar } from './ui/selection-bar';
import { TableButton } from './ui/table-button';
import { TableMenu } from './ui/table-menu';
import { WindowScope } from './ui/window-scope';

/**
 * 插件入口：把各部分接起来，并把 Obsidian 的事件转给它们。
 * 各部分的分工见 docs/architecture.md。
 */
export default class TableStudioPlugin extends Plugin {
  private readonly prefs = () => this.store.settings;
  private readonly windows = new Map<AnyWindow, WindowScope>();
  private readonly notice = new ActionNotice();

  // 数据
  readonly store = new DataStore(this);
  readonly tables: TableStore = new TableStore(this.store, (shift) => this.history.shift(shift));
  readonly history = new History(this.store, () => this.tables, (step) => this.offerUndo(step));

  // 页面上的表格
  readonly resolver = new TableResolver(this.app, this.prefs);
  readonly widths = new ColumnWidths(this.prefs);
  readonly placement = new Placement(this.prefs, (el) => this.scopeOf(el.doc)?.observeSize(el));
  readonly decorator = new Decorator(this.prefs, () => this.tables, this.widths, this.placement);
  readonly tracker: TableTracker = new TableTracker({
    store: this.store,
    tables: this.tables,
    resolver: this.resolver,
    decorator: this.decorator,
    windows: () => this.windows.keys(),
    isBusy: (table) => this.resizer.isDragging(table) || this.colorPopover.isPreviewing(table),
  });

  // 操作
  readonly style = new StyleActions(this);
  readonly edit = new EditActions(this.app, this);
  readonly current = new CurrentCell(this.resolver);

  // 界面
  readonly resizer: ColumnResizer = new ColumnResizer(this);
  readonly tableButton: TableButton = new TableButton(this);
  readonly selectionBar: SelectionBar = new SelectionBar(this);
  readonly colorPopover: ColorPopover = new ColorPopover(this);
  readonly menu: TableMenu = new TableMenu(this);
  readonly crosshair: Crosshair = new Crosshair(this);
  readonly mergedCursor = new MergedCursor(this.app, this.resolver, this.decorator);

  override async onload(): Promise<void> {
    await this.store.load();
    setLang(this.store.settings.language);
    this.registerMarkdownPostProcessor((el, ctx) => this.tracker.postProcess(el, ctx));
    this.addSettingTab(new SettingsTab(this));
    addCommands(this);

    const { workspace, vault } = this.app;
    this.registerEvent(workspace.on('editor-change', (_editor, info) => {
      if (info instanceof MarkdownView) this.resolver.noteEdited(info);
      if (info.file) this.noteChanged(info.file.path);
    }));
    this.registerEvent(vault.on('modify', (file) => this.noteChanged(file.path)));
    this.registerEvent(vault.on('rename', (file, from) => this.history.rename(this.store.noteRenamed(from, file.path))));
    this.registerEvent(vault.on('delete', (file) => this.store.noteRemoved(file.path)));
    this.registerEvent(workspace.on('editor-menu', (menu, editor, info) => {
      const at = tableAtCursor(this.resolver, editor, info);
      const table = at && this.tracker.elementFor(at.loc, info instanceof MarkdownView ? info.containerEl : undefined);
      if (!table) return;
      menu.addItem((item) => item.setTitle(t('tableMenu')).setIcon('table').setSection('table').onClick(() => {
        this.current.set(table, at.loc, at.row, at.col);
        table.win.setTimeout(() => this.openMenuAt(table), 0);
      }));
    }));
    // 退出 Obsidian 时还有没存盘的设置：等它存完
    this.registerEvent(workspace.on('quit', (tasks) => { if (this.store.hasPendingSave) tasks.addPromise(this.store.save()); }));

    workspace.onLayoutReady(() => {
      this.attach(window);
      this.registerEvent(workspace.on('window-open', (_leaf, win) => this.attach(win)));
      this.registerEvent(workspace.on('window-close', (_leaf, win) => this.detach(win)));
      this.registerEvent(workspace.on('layout-change', () => this.tracker.scan()));
      this.registerEvent(workspace.on('file-open', () => this.tracker.scan()));
      // 启动时每篇笔记都会触发一次 create，所以等布局就绪再监听
      this.registerEvent(vault.on('create', (file) => { if (this.store.noteCreated(file.path)) this.tracker.refreshNotes([file.path]); }));
      this.tracker.scan();
    });
  }

  override onunload(): void {
    this.colorPopover.hide();
    this.crosshair.clear();
    this.resizer.cancel();
    this.notice.hide();
    this.tracker.stop();
    for (const win of this.windows.keys()) this.placement.release(win);
    this.windows.clear();
    if (this.store.hasPendingSave) void this.store.save();
  }

  /* ---------------- 窗口 ---------------- */

  private attach(raw: Window): void {
    const win = raw as AnyWindow;
    if (!this.windows.has(win)) this.windows.set(win, this.addChild(new WindowScope(this, win)));
  }

  /** 弹出窗口关闭：属于它的一切都放手，否则整个页面会一直留在内存里。 */
  private detach(raw: Window): void {
    const win = raw as AnyWindow;
    const scope = this.windows.get(win);
    if (!scope) return;
    const { doc } = scope;
    for (const part of [this.current, this.resizer, this.tableButton, this.selectionBar, this.colorPopover, this.crosshair]) part.forget(doc);
    this.tracker.release(win);
    this.placement.release(win);
    this.windows.delete(win);
    this.removeChild(scope);
    this.resolver.forgetClosedViews();
  }

  scopes(): Iterable<WindowScope> { return this.windows.values(); }
  /** 用 defaultView 而不是 Obsidian 的 win：后者对 document 本身总是返回主窗口。 */
  scopeOf(doc: Document): WindowScope | null { return this.windows.get(doc.defaultView as AnyWindow) ?? null; }

  /* ---------------- 数据 ---------------- */

  private noteChanged(path: string): void {
    if (this.store.tables[path]) this.tracker.noteEdited(path); // 没有保存过表格设置的笔记不用管
  }

  /** data.json 被其他设备（Obsidian Sync、iCloud、Git…）更新了。 */
  override async onExternalSettingsChange(): Promise<void> {
    if (!await this.store.mergeExternal()) return;
    this.history.clear(); // 撤销记录对应的是更新前的内容
    this.notice.hide();
    this.languageChanged();
    this.tracker.refreshAll();
  }

  languageChanged(): void {
    setLang(this.store.settings.language);
    this.tableButton.hide();
    for (const scope of this.scopes()) scope.resetFloats(); // 上面有文字的浮层，下次用到时按新语言重建
  }

  /* ---------------- 撤销 / 重做 ---------------- */

  private offerUndo(step: Step): void {
    if (this.store.settings.undoToast) this.notice.show(t(step.label), t('undo'), () => { if (this.history.isLatest(step)) this.undo(); });
  }

  hideNotice(): void { this.notice.hide(); }

  undo(): void {
    const done = this.travelled(this.history.undo(), 'undoEmpty');
    if (done) this.notice.show(t('undone'), t('redo'), () => this.redo());
  }

  redo(): void {
    if (this.travelled(this.history.redo(), 'redoEmpty')) notify('redone');
  }

  private travelled(step: Travelled | null, empty: 'undoEmpty' | 'redoEmpty'): boolean {
    if (!step) { notify(empty); return false; }
    this.notice.hide();
    this.tracker.refreshNotes(step.paths);
    if (step.aligns) void this.edit.align(step.aligns);
    return true;
  }

  /* ---------------- 几处共用的操作 ---------------- */

  align(table: HTMLTableElement, target: Target, align: Align | null): void {
    const change = this.style.align(table, target, align);
    if (change) void this.edit.align(change);
  }

  /** 在表格可见部分的左上角打开表格菜单（命令、编辑器右键菜单）。 */
  openMenuAt(table: HTMLTableElement): void {
    const { table: box, view } = visibleBox(table);
    this.menu.open(table, { left: box.left, bottom: Math.max(view.top, box.top) });
  }
}
