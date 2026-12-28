import type { SourceTable } from '../markdown/parse';
import type { DataStore } from './data-store';
import { prune } from './data';
import { hasRowRecords, identityOf, isBlank, isSameTable, type EntryFields, type TableEntry } from './entry';
import { mapWidths, nameSimilarity, reanchorColumns, reanchorRows } from './follow';
import { bareRowKeys } from './keys';

/** 行键的变化。撤销记录也要跟着搬，见 History。 */
export interface RowShift { path: string; entry: TableEntry; before: readonly string[]; after: readonly string[] }

interface Snapshot { rows: readonly string[]; total: number }

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** 笔记里的一张表，连同它所在笔记的全部表格（判断「是不是同一张」需要看其他表格）。 */
export interface TableLocation { path: string; table: SourceTable; tables: readonly SourceTable[] }

/**
 * 表格设置的查找和更新。
 *
 * 表格在笔记里没有 ID，靠「笔记路径 + 表头 + 同表头的第几张」识别。表头改了、列增删或移动了，
 * 再按列名相似度认回来。
 */
export class TableStore {
  /** 记录 → 上次见到这张表时的样子：各行的键、笔记里共几张表。用来判断哪一行变成了哪一行。 */
  private readonly seen = new WeakMap<TableEntry, Snapshot>();

  constructor(private readonly store: DataStore, private readonly onShift: (s: RowShift) => void) {}

  find({ path, table, tables }: TableLocation): TableEntry | null {
    const list = this.store.tables[path];
    if (!list?.length) return null;
    const same = list.find((x) => isSameTable(x, table));
    if (same) {
      if (same.ord !== table.ord) { same.ord = table.ord; this.store.requestSave(path); }
      return same;
    }
    // 找一个「失去主人」的记录（笔记里已没有表格和它完全对应），且列名一半以上相同：
    // 通常是改了表头、增删或移动了列。
    let best: TableEntry | null = null;
    let bestScore = 0;
    for (const x of list) {
      if (tables.some((y) => isSameTable(x, y)) || !this.isPlausible(x, table, tables.length)) continue;
      const score = nameSimilarity(x.names, table.names);
      if (score < 0.5) continue;
      const bonus = (x.occ === table.occ ? 0.02 : 0) + (x.ord === table.ord ? 0.01 : 0);
      if (score + bonus > bestScore) { best = x; bestScore = score + bonus; }
    }
    if (best) this.adopt(path, best, table);
    return best;
  }

  /**
   * 表头对不上时，这张表有没有可能就是记录 e 的那张。这次打开后见过那张表的，要求它还在原来的位置，
   * 或者至少一半的行没变；免得编辑到一半（表格暂时不完整）时，设置被旁边相似的表格拿走。
   */
  private isPlausible(e: TableEntry, tb: SourceTable, total: number): boolean {
    const last = this.seen.get(e);
    if (!last || (last.total === total && e.ord === tb.ord)) return true;
    const now = new Set(bareRowKeys(tb).slice(1));
    const body = last.rows.slice(1);
    return body.length > 0 && body.filter((k) => now.has(k)).length >= body.length / 2;
  }

  /** 把记录 e 认作表格 tb：按列名把各项设置搬到新的表头上。 */
  private adopt(path: string, e: TableEntry, tb: SourceTable): void {
    reanchorColumns(e, e.names, tb.names);
    prune(Object.assign(e, identityOf(tb)));
    this.store.requestSave(path);
  }

  hasSeen(e: TableEntry): boolean { return this.seen.has(e); }

  remember(e: TableEntry, tb: SourceTable, total: number): void {
    this.seen.set(e, { rows: bareRowKeys(tb), total });
  }

  /** 记录对象换了新的（撤销 / 重做从快照恢复），它对应的还是同一张表。 */
  inherit(to: TableEntry, from: TableEntry): void {
    const s = this.seen.get(from);
    if (s) this.seen.set(to, s);
  }

  /** 表格内容可能变了：让行级、单元格级记录跟到新的位置。table 必须来自最新的笔记内容。返回有没有变化。 */
  sync(path: string, e: TableEntry, tb: SourceTable, total: number): boolean {
    const now = bareRowKeys(tb);
    const old = this.seen.get(e)?.rows;
    this.seen.set(e, { rows: now, total });
    if (!hasRowRecords(e) || (old && sameList(old, now))) return false;
    const changed = reanchorRows(e, old ?? now, now);
    if (changed) this.store.requestSave(path, true);
    if (old) this.onShift({ path, entry: e, before: old, after: now });
    return changed;
  }

  /**
   * 笔记改动后调用：逐张表格对上记录。tables 必须来自最新的笔记内容。
   * 表头也改了时，只有表格数量没变、还在原来的位置上才认。返回有没有变化。
   */
  track(path: string, tables: readonly SourceTable[]): boolean {
    const list = this.store.tables[path] ?? [];
    let changed = false;
    for (const e of list) {
      // 表头相同的表格有好几张时按「第几张」对应：上面插入了别的表格，序号会变，但张数和先后不变
      let tb = tables.find((x) => isSameTable(e, x))
        ?? tables.find((x) => x.sig === e.sig && x.occ === e.occ && x.dups === e.dups);
      if (tb) {
        if (e.ord !== tb.ord) { e.ord = tb.ord; this.store.requestSave(path); }
      } else {
        // 同表头的表格多了或少了一张：说不准是哪张，不乱认
        if (tables.some((x) => x.sig === e.sig)) continue;
        tb = this.renamedTable(e, list, tables);
        if (!tb) continue;
        this.adopt(path, e, tb);
        changed = true;
      }
      if (this.sync(path, e, tb, tables.length)) changed = true;
    }
    return changed;
  }

  private renamedTable(e: TableEntry, list: readonly TableEntry[], tables: readonly SourceTable[]): SourceTable | undefined {
    const last = this.seen.get(e);
    const tb = last?.total === tables.length ? tables[e.ord] : undefined;
    if (!last || !tb || list.some((x) => isSameTable(x, tb))) return undefined;
    const sameBody = last.rows.length > 1 && sameList(last.rows, bareRowKeys(tb));
    return nameSimilarity(e.names, tb.names) >= 0.5 || (sameBody && e.names.length === tb.cols) ? tb : undefined;
  }

  widthsFor(e: TableEntry, tb: SourceTable): (number | null)[] | null {
    if (!e.widths?.some((w) => w !== null)) return null;
    return sameList(e.names, tb.names) ? e.widths.slice() : mapWidths(e.names, e.widths, tb.names);
  }

  /** 修改一张表的设置。fields 里值为 undefined 的项会被删除；全部删光时整条记录也删掉。 */
  patch(loc: TableLocation, fields: EntryFields): void {
    const { path, table } = loc;
    const found = this.find(loc);
    const e: TableEntry = found ?? { ...identityOf(table) };
    Object.assign(e, identityOf(table), fields);
    if (e.widths) e.widths = e.widths.map((w) => (w === null ? null : Math.round(w)));
    prune(e);
    const others = (this.store.tables[path] ?? []).filter((x) => x !== e && !isSameTable(x, table));
    this.write(path, isBlank(e) ? others : [...others, e]);
    // 已有的快照来自最新内容，不用这里可能较旧的 table（阅读视图）覆盖
    if (!this.seen.has(e)) this.remember(e, table, loc.tables.length);
  }

  remove(path: string, e: TableEntry): void {
    this.write(path, (this.store.tables[path] ?? []).filter((x) => x !== e));
  }

  private write(path: string, list: TableEntry[]): void {
    if (list.length) this.store.tables[path] = list; else delete this.store.tables[path];
    this.store.requestSave(path);
  }

  count(): number {
    return Object.values(this.store.tables).reduce((n, l) => n + l.length, 0);
  }
}
