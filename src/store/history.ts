import type { StringKey } from '../i18n';
import type { TableRef } from '../markdown/edit';
import type { Align } from '../model/options';
import type { DataStore } from './data-store';
import type { TableEntry } from './entry';
import { reanchorRows } from './follow';
import type { RowShift, TableStore } from './table-store';

type Aligns = readonly (Align | null)[];
/** 列对齐同时写在 Markdown 的分隔行里：撤销时要把那里也改回去。 */
export interface AlignChange { path: string; table: TableRef; from: Aligns; to: Aligns }

/** 一步操作：说明文字，以及相关笔记在操作前的设置（JSON；null 表示当时没有设置）。 */
export interface Step { label: StringKey; notes: Map<string, string | null>; aligns?: AlignChange }

/** 撤销 / 重做了一步：涉及的笔记，以及还要对笔记做的改动。 */
export interface Travelled { paths: string[]; aligns: AlignChange | null }

const LIMIT = 20;

/**
 * 表格设置（颜色、样式、列宽等存在 data.json 里的内容）的撤销与重做。
 * 直接改笔记内容的操作（合并、排序…）不走这里，用编辑器自己的 Ctrl/Cmd+Z。
 */
export class History {
  private past: Step[] = [];
  private future: Step[] = [];
  private open: Step | null = null;

  constructor(
    private readonly store: DataStore,
    private readonly tables: () => TableStore,
    private readonly onCommit: (step: Step) => void,
  ) {}

  /** 用户操作修改设置之前调用。同一轮事件里改了多处，算一步。 */
  begin(notes: string | readonly string[], label: StringKey, aligns?: AlignChange): void {
    if (!this.open) {
      const step: Step = { label, notes: new Map(), aligns };
      this.open = step;
      window.setTimeout(() => this.commit(step), 0);
    }
    for (const p of typeof notes === 'string' ? [notes] : notes) {
      if (!this.open.notes.has(p)) this.open.notes.set(p, this.snapshot(p));
    }
  }

  private commit(step: Step): void {
    if (this.open === step) this.open = null;
    if (!Array.from(step.notes).some(([p, before]) => this.snapshot(p) !== before)) return; // 实际没变
    this.past.push(step);
    if (this.past.length > LIMIT) this.past.shift();
    this.future = [];
    this.onCommit(step);
  }

  private snapshot(path: string): string | null {
    const list = this.store.tables[path];
    return list ? JSON.stringify(list) : null;
  }

  get canRedo(): boolean { return this.future.length > 0; }
  isLatest(step: Step): boolean { return this.past[this.past.length - 1] === step; }

  /** 撤销 / 重做一步。没有可撤销 / 重做的返回 null。 */
  undo(): Travelled | null { return this.travel(this.past, this.future); }
  redo(): Travelled | null { return this.travel(this.future, this.past); }

  private travel(from: Step[], to: Step[]): Travelled | null {
    const step = from.pop();
    if (!step) return null;
    const paths = Array.from(step.notes.keys());
    // step.aligns 记的是「当时从 from 改成 to」：现在要反过来改
    const aligns = step.aligns && { ...step.aligns, from: step.aligns.to, to: step.aligns.from };
    to.push({ label: step.label, notes: new Map(paths.map((p) => [p, this.snapshot(p)])), aligns });
    for (const [p, json] of step.notes) this.restore(p, json);
    this.store.requestSave(paths);
    return { paths, aligns: aligns ?? null };
  }

  private restore(path: string, json: string | null): void {
    const now = this.store.tables[path] ?? [];
    if (json === null) { delete this.store.tables[path]; return; }
    const list = JSON.parse(json) as TableEntry[]; // 快照由 snapshot() 生成，结构可信
    for (const e of list) {
      const same = now.find((x) => x.sig === e.sig && x.occ === e.occ);
      if (same) this.tables().inherit(e, same);
    }
    this.store.tables[path] = list;
  }

  private get steps(): Step[] { return [...this.past, ...this.future]; }

  /** 行增删或改了字：快照里的行级设置也搬到新的行上，之后再撤销才不会落到别的行。 */
  shift({ path, entry, before, after }: RowShift): void {
    for (const step of this.steps) {
      const json = step.notes.get(path);
      if (!json) continue;
      const list = JSON.parse(json) as TableEntry[];
      const e = list.find((x) => x.sig === entry.sig && x.occ === entry.occ);
      if (e && reanchorRows(e, before, after)) step.notes.set(path, JSON.stringify(list));
    }
  }

  /** 笔记改了名字或位置：快照跟着走，否则撤销会把设置写回已经不存在的路径。 */
  rename(moved: ReadonlyMap<string, string>): void {
    for (const step of this.steps) {
      const path = step.aligns && moved.get(step.aligns.path);
      if (step.aligns && path !== undefined) step.aligns = { ...step.aligns, path };
      for (const [from, to] of moved) {
        const json = step.notes.get(from);
        if (json === undefined) continue;
        step.notes.delete(from);
        step.notes.set(to, json);
      }
    }
  }

  /** 笔记内容被改写（合并、排序、转置…）后，这篇笔记之前的步骤不再适用。 */
  drop(path: string): void {
    this.past = this.past.filter((s) => !s.notes.has(path));
    this.future = this.future.filter((s) => !s.notes.has(path));
  }

  /** 设置被其他设备更新：快照对应的是更新前的内容，全部作废。 */
  clear(): void {
    this.past = [];
    this.future = [];
  }
}
