import type { MarkdownPostProcessorContext, TFile } from 'obsidian';
import { cellOf, cellPos, winOf, type AnyWindow } from '../dom';
import { mergeModel } from '../markdown/merges';
import { parseCached, parseTables, tableCells } from '../markdown/parse';
import type { Decorator } from '../render/decorator';
import { WATCHED_ATTRS } from '../render/decorator';
import type { TableEntry } from '../store/entry';
import type { DataStore } from '../store/data-store';
import type { TableLocation, TableStore } from '../store/table-store';
import { NOTE_SELECTOR, looseHeader, type Located, type TableResolver } from './resolver';

const TRACK_DELAY = 300;
/** 一秒内反复上样式超过这个次数，多半是和别的插件互相改来改去：先停手。 */
const MAX_PER_SECOND = 30;
const MIN_WATCH_LIMIT = 64;

export interface TrackerHost {
  store: DataStore;
  tables: TableStore;
  resolver: TableResolver;
  decorator: Decorator;
  windows(): Iterable<AnyWindow>;
  /** 正在拖列宽或预览颜色的表格：暂时不要动它。 */
  isBusy(table: HTMLTableElement): boolean;
}

/**
 * 发现页面上的表格，并让它们的样子和保存的设置保持一致。
 *
 * 触发的来源有三种：页面上出现了新表格；表格被 Obsidian 重新渲染；设置或笔记内容变了。
 * 它们都只是把表格放进当前窗口的队列，下一帧统一处理，同一张表不会在一帧里处理多次。
 */
export class TableTracker {
  /** 页面上的表格属于哪篇笔记、哪个表头。设置改动后只刷新相关的表格。 */
  private readonly refs = new WeakMap<HTMLTableElement, { file: TFile | null; sig: string }>();
  /** 每个窗口各排各的：被遮住或最小化的窗口不出帧，不能拖住其他窗口。 */
  private readonly queues = new Map<AnyWindow, { frame: number; tables: Set<HTMLTableElement> }>();
  private readonly stale = new WeakSet<HTMLTableElement>();
  private readonly watched = new Map<HTMLTableElement, MutationObserver>();
  private watchLimit = MIN_WATCH_LIMIT;
  private readonly rate = new WeakMap<HTMLTableElement, { since: number; n: number }>();
  /** 刚改过、等着处理的笔记 → 行列是否已经提前对应过（见 trackEditor）。 */
  private readonly edited = new Map<string, boolean>();
  private trackTimer = 0;

  constructor(private readonly host: TrackerHost) {}

  /* ---------------- 发现表格 ---------------- */

  /** 阅读视图（以及嵌入、悬停预览、导出）渲染出一段内容。 */
  postProcess(el: HTMLElement, ctx: MarkdownPostProcessorContext): void | Promise<void> {
    const { resolver } = this.host;
    const tables = el.findAll('table') as HTMLTableElement[];
    if (!tables.length) return;
    const section = ctx.getSectionInfo(el);
    // 导出 PDF：Obsidian 在一个还没放进页面的容器里渲染整篇笔记，等所有后处理器返回的 Promise 完成后就打印。
    // 所以要当场把样式加好，并返回 Promise 让它等。
    if (!section && !el.isConnected) return this.decorateOffscreen(tables, ctx.sourcePath);
    const sources = section ? parseCached(section.text).filter((x) => x.start >= section.lineStart && x.start <= section.lineEnd) : [];
    tables.forEach((tb, k) => {
      if (resolver.isForeign(tb)) return;
      const src = sources[k];
      resolver.setOrigin(tb, ctx.sourcePath, section && src ? { text: section.text, line: src.start } : null);
      this.queue(tb);
    });
  }

  private async decorateOffscreen(all: HTMLTableElement[], path: string): Promise<void> {
    const { store, resolver, tables, decorator } = this.host;
    if (!store.settings.enableReading) return;
    const text = await resolver.read(path);
    if (text === null) return;
    const sources = parseTables(text);
    const used = new Set<unknown>();
    for (const tb of all) {
      if (resolver.isForeign(tb) || !tb.rows[0]) continue;
      const header = looseHeader(tb);
      // 表头相同的表格按出现顺序依次对应
      const src = sources.find((x) => x.loose === header && !used.has(x));
      const loc = src ? { path, table: src, tables: sources } : null;
      used.add(src);
      resolver.setOrigin(tb, path, src ? { text, line: src.start } : null); // 放进页面后会再检查一次
      try {
        decorator.apply(tb, loc && tables.find(loc), loc);
      } catch (e) {
        console.warn('[table-studio] could not style a table for export', e); // 一张表出错不能让整个导出失败
      }
    }
  }

  /** 页面上新增了节点。 */
  added(records: readonly MutationRecord[]): void {
    for (const r of records) {
      for (const n of Array.from(r.addedNodes)) {
        if (n.nodeType !== 1) continue;
        const el = n as Element;
        if (el.classList.contains('tt-float')) continue;
        const table = el.closest('table');
        if (table) this.queue(table);
        else for (const tb of Array.from(el.getElementsByTagName('table'))) this.queue(tb);
      }
    }
  }

  private tablesIn(win: AnyWindow): HTMLTableElement[] {
    return Array.from(win.document.querySelectorAll('table')).filter((tb) => tb.closest(NOTE_SELECTOR));
  }

  /** 切换笔记、布局变化后检查一遍。样子没变的表格会直接跳过。 */
  scan(): void {
    this.host.resolver.forgetClosedViews();
    for (const win of this.host.windows()) for (const tb of this.tablesIn(win)) this.queue(tb);
  }

  /* ---------------- 队列 ---------------- */

  queue(table: HTMLTableElement): void {
    const win = winOf(table);
    let q = this.queues.get(win);
    if (!q) {
      const fresh = { frame: 0, tables: new Set<HTMLTableElement>() };
      fresh.frame = win.requestAnimationFrame(() => {
        this.queues.delete(win);
        for (const tb of fresh.tables) this.process(tb, false);
        if (this.watched.size > this.watchLimit) this.pruneWatched();
      });
      this.queues.set(win, fresh);
      q = fresh;
    }
    q.tables.add(table);
  }

  /** 重新上样式。 */
  private refresh(want: (tb: HTMLTableElement) => boolean): void {
    this.pruneWatched();
    for (const win of this.host.windows()) {
      for (const tb of this.tablesIn(win)) if (want(tb)) { this.stale.add(tb); this.queue(tb); }
    }
  }

  refreshAll(): void { this.refresh(() => true); }

  /** 只刷新某几篇笔记里的表格（还没认出来的也一起，免得漏掉）。 */
  refreshNotes(paths: readonly string[]): void {
    this.refresh((tb) => { const r = this.refs.get(tb); return !r?.file || paths.includes(r.file.path); });
  }

  /** 改了一张表的设置：table 当场处理，显示同一张表的其他地方（另一个分栏、嵌入等）排队刷新。 */
  refreshTable(loc: Located, table: HTMLTableElement): void {
    this.process(table, true);
    this.refreshTwins(loc, table);
  }

  private refreshTwins(loc: Located, table: HTMLTableElement): void {
    this.refresh((tb) => {
      const r = this.refs.get(tb);
      return tb !== table && (!r || (r.file?.path === loc.path && r.sig === loc.table.sig));
    });
  }

  /* ---------------- 处理一张表 ---------------- */

  /** 找到对应的源码，并让已有的行级设置跟上最新内容（接下来可能要按行号改设置）。 */
  locate(table: HTMLTableElement): Located | null {
    const { resolver, tables } = this.host;
    const loc = resolver.resolve(table);
    if (loc?.view && resolver.editorView(loc.path) === loc.view) {
      const e = tables.find(loc);
      if (e && tables.sync(loc.path, e, loc.table, loc.tables.length)) this.refreshTwins(loc, table);
    }
    return loc;
  }

  entryOf(loc: Located): TableEntry | null {
    return this.host.tables.find(loc);
  }

  /** 页面上哪个元素是这张表。同一张表可能显示在好几处，优先找 inside 里面的。 */
  elementFor(loc: TableLocation, inside?: HTMLElement): HTMLTableElement | null {
    const { resolver } = this.host;
    const isIt = (tb: HTMLTableElement) => {
      const x = resolver.isEnabled(tb) ? resolver.resolve(tb) : null;
      return x?.path === loc.path && x.table.start === loc.table.start;
    };
    const near = Array.from(inside?.querySelectorAll('table') ?? []).find(isIt);
    if (near) return near;
    for (const win of this.host.windows()) { const tb = this.tablesIn(win).find(isIt); if (tb) return tb; }
    return null;
  }

  process(table: HTMLTableElement, force: boolean): void {
    const { resolver, tables, decorator } = this.host;
    if (!table.isConnected || this.host.isBusy(table)) return;
    if (!resolver.isEnabled(table)) {
      if (table.classList.contains('tt-managed')) this.clear(table);
      return;
    }
    if (!force && !this.stale.has(table) && this.refs.has(table) && decorator.isIntact(table)) {
      this.watch(table); // 滚出屏幕时停了监视、现在又滚回来的
      return;
    }
    if (!force && this.isThrashing(table)) { this.unwatch(table); return; }

    const loc = this.locate(table);
    if (loc) this.trackEditor(loc.path);
    else void resolver.resolveLater(table, () => this.process(table, true));
    const entry = loc && tables.find(loc);
    if (loc) {
      this.refs.set(table, { file: resolver.fileAt(loc.path), sig: loc.table.sig });
      // 实时预览在 locate 里已经跟上最新内容；阅读视图可能还是旧内容，只在第一次见到时记下
      if (entry && !tables.hasSeen(entry)) tables.sync(loc.path, entry, loc.table, loc.tables.length);
    }
    decorator.apply(table, entry, loc);
    this.stale.delete(table);
    this.watch(table);
    this.watched.get(table)?.takeRecords(); // 刚才的改动是插件自己做的，不用再触发一轮检查
  }

  private isThrashing(table: HTMLTableElement): boolean {
    const now = Date.now();
    const r = this.rate.get(table);
    if (!r || now - r.since > 1000) { this.rate.set(table, { since: now, n: 1 }); return false; }
    return ++r.n > MAX_PER_SECOND;
  }

  private clear(table: HTMLTableElement): void {
    this.unwatch(table);
    this.refs.delete(table);
    this.host.decorator.clear(table);
  }

  /* ---------------- 监视表格自身的变化 ---------------- */

  /** Obsidian 重新渲染单元格时可能重置 class / style，发现被改动就重新应用。 */
  private watch(table: HTMLTableElement): void {
    if (this.watched.has(table)) return;
    const mo = new (winOf(table).MutationObserver)((records) => {
      // 选中格子时 Obsidian 会频繁改格子的 class；插件只在表格本身上加 class，其他的不用管
      if (records.some((r) => r.attributeName !== 'class' || r.target === table)) this.queue(table);
    });
    mo.observe(table, { attributes: true, subtree: true, attributeFilter: WATCHED_ATTRS });
    this.watched.set(table, mo);
  }

  private unwatch(table: HTMLTableElement): void {
    this.watched.get(table)?.disconnect();
    this.watched.delete(table);
  }

  /** 已经不在页面上的表格（切换笔记、重新渲染后留下的）不再监视，否则会一直占着内存。 */
  private pruneWatched(): void {
    for (const tb of Array.from(this.watched.keys())) if (!tb.isConnected) this.unwatch(tb);
    this.watchLimit = Math.max(MIN_WATCH_LIMIT, this.watched.size * 2);
  }

  /* ---------------- 笔记内容变化 ---------------- */

  /** 笔记内容变了：稍后把行、单元格的颜色和对齐对应到新的行上。 */
  noteEdited(path: string): void {
    this.edited.set(path, false);
    if (!this.trackTimer) this.trackTimer = window.setTimeout(() => { this.trackTimer = 0; void this.trackNotes(); }, TRACK_DELAY);
  }

  private async trackNotes(): Promise<void> {
    const paths = Array.from(this.edited.keys());
    this.edited.clear();
    for (const path of paths) {
      const text = await this.host.resolver.currentText(path);
      if (text === null) continue;
      if (this.host.tables.track(path, parseTables(text))) this.refreshNotes([path]);
      for (const win of this.host.windows()) {
        for (const tb of this.tablesIn(win)) if (this.refs.get(tb)?.file?.path === path) this.recheck(tb);
      }
    }
  }

  /** 正要给表格上样式、而这篇笔记刚在编辑器里改过：马上对应，不等定时器（分屏时阅读视图可能先刷新）。 */
  private trackEditor(path: string): void {
    const view = this.edited.get(path) === false && this.host.resolver.editorView(path);
    if (!view) return;
    this.edited.set(path, true);
    if (this.host.tables.track(path, parseTables(view.editor.getValue()))) this.refreshNotes([path]);
  }

  /** 手打了合并标记、改了数据条那一列的数字：Obsidian 不会重建表格，要自己发现并更新。 */
  recheck(table: HTMLTableElement): void {
    const loc = table.isConnected && this.refs.has(table) ? this.locate(table) : null;
    if (!loc || !this.host.decorator.isOutdated(table, loc, this.entryOf(loc))) return;
    // 正在编辑的格子不能被合并藏起来（可能只是打了个 <），等光标离开再说
    const focused = cellOf(table.doc.activeElement);
    if (focused && table.contains(focused) && !focused.hasAttribute('data-tt-mh')) {
      const { row, col } = cellPos(focused);
      if (mergeModel(tableCells(loc.table)).at(row, col)?.owner === false) return;
    }
    this.process(table, true);
  }

  /* ---------------- 清理 ---------------- */

  /** 窗口关闭：里面的表格不会再变成「不在页面上」，要主动放手。 */
  release(win: AnyWindow): void {
    const q = this.queues.get(win);
    if (q) win.cancelAnimationFrame(q.frame);
    this.queues.delete(win);
    for (const tb of Array.from(this.watched.keys())) if (tb.doc === win.document) this.unwatch(tb);
  }

  /** 停用插件：把所有表格恢复原样。 */
  stop(): void {
    window.clearTimeout(this.trackTimer);
    for (const win of this.host.windows()) {
      this.release(win);
      for (const tb of Array.from(win.document.querySelectorAll('table'))) if (tb.classList.contains('tt-managed')) this.clear(tb);
    }
    for (const tb of Array.from(this.watched.keys())) this.unwatch(tb);
  }
}
