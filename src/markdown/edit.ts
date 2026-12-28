import type { Align } from '../model/options';
import { MERGE_LEFT, MERGE_UP, intersects, isMergeUp, mergeModel, type Rect } from './merges';
import { parseTables, tableCells, type SourceTable } from './parse';
import { buildRow, linePrefix, replaceCells, splitRow } from './row';
import { compareKeys, sortKey, type SortDir } from './values';

/*
 * 改写笔记里的表格。
 *
 * 原则：没有要改的内容，一个字都不动。排序、插入行搬动的是原来的整行文字；合并只替换相关的格子。
 * 有的行比表头多出几格（比如公式里有没转义的 |），Obsidian 不显示它们，但那是用户写的内容，不能弄丢。
 */

/** 改写表格的函数。lines 是去掉引用前缀和缩进的整张表：[标题行, 分隔行, ...数据行]。 */
export type TableEdit = (lines: readonly string[], tb: SourceTable) => string[];

const SEPARATORS: Readonly<Record<Align, string>> = { left: ':---', center: ':---:', right: '---:' };

/** 表格坐标的行号 → lines 里的下标（跳过分隔行）。 */
const lineOf = (row: number) => (row === 0 ? 0 : row + 1);
const dataLines = (lines: readonly string[]) => lines.slice(2);

/** 设置各列的对齐方式（标准 Markdown，写在分隔行里）。没变的列保持原来的写法。 */
export function setAligns(aligns: readonly (Align | null)[]): TableEdit {
  return (lines, tb) => {
    const now = splitRow(lines[1] ?? '');
    const sep = tb.aligns.map((a, j) => {
      const to = aligns[j] ?? null;
      return to === a ? now[j] ?? '---' : to ? SEPARATORS[to] : '---';
    });
    return lines.map((l, i) => (i === 1 ? buildRow(sep) : l));
  };
}

/** 行列互换：第一行 ↔ 第一列。对齐重置为默认。 */
export const transposeTable: TableEdit = (lines) => {
  const grid = [lines[0] ?? '', ...dataLines(lines)].map(splitRow);
  // 多出来的格子也转过去（表头留空），不丢内容
  const width = Math.max(...grid.map((r) => r.length));
  // 合并标记跟着转置：< ↔ ^
  const swap = (v: string) => (v === MERGE_LEFT ? MERGE_UP : v === MERGE_UP ? MERGE_LEFT : v);
  const out = Array.from({ length: width }, (_, j) => grid.map((r) => swap(r[j] ?? '')));
  // 第一行数据里的 ^ 会并进标题行（HTML 不允许），改成空格子
  if (out[1]) out[1] = out[1].map((v) => (isMergeUp(v) ? '' : v));
  const [head = [], ...body] = out;
  return [buildRow(head), buildRow(head.map(() => '---')), ...body.map(buildRow)];
};

/** 按行号 → 列号 → 新内容，改写若干格子。 */
function patchCells(lines: readonly string[], changes: ReadonlyMap<number, ReadonlyMap<number, string>>): string[] {
  const out = lines.slice();
  for (const [row, cells] of changes) {
    const at = lineOf(row);
    out[at] = replaceCells(out[at] ?? '', cells);
  }
  return out;
}

class CellChanges {
  readonly map = new Map<number, Map<number, string>>();
  set(row: number, col: number, v: string): void {
    const cells = this.map.get(row);
    if (cells) cells.set(col, v); else this.map.set(row, new Map([[col, v]]));
  }
}

export type MergeMode = 'keep' | 'join';

/** 合并矩形。keep：只保留左上角的内容；join：把所有内容用空格连起来。 */
export function mergeCells(rect: Rect, mode: MergeMode): TableEdit {
  return (lines, tb) => {
    const grid = tableCells(tb);
    const model = mergeModel(grid);
    const text = (i: number, j: number) => {
      const m = model.at(i, j);
      return m && !m.owner ? '' : (grid[i]?.[j] ?? '').trim();
    };
    const changes = new CellChanges();
    const parts: string[] = [];
    for (let i = rect.r0; i <= rect.r1; i++) {
      for (let j = rect.c0; j <= rect.c1; j++) {
        const v = text(i, j);
        if (v) parts.push(v);
        changes.set(i, j, i === rect.r0 ? MERGE_LEFT : MERGE_UP);
      }
    }
    changes.set(rect.r0, rect.c0, mode === 'join' ? parts.join(' ') : text(rect.r0, rect.c0));
    return patchCells(lines, changes.map);
  };
}

/** 取消与 rect 相交的所有合并：被盖住的格子清空。rect 为 null 时取消整张表的合并。 */
export function unmergeCells(rect: Rect | null): TableEdit {
  return (lines, tb) => {
    const changes = new CellChanges();
    for (const g of mergeModel(tableCells(tb)).regions) {
      if (rect && !intersects(g, rect)) continue;
      for (let i = g.r0; i <= g.r1; i++) {
        for (let j = g.c0; j <= g.c1; j++) if (i !== g.r0 || j !== g.c0) changes.set(i, j, '');
      }
    }
    return patchCells(lines, changes.map);
  };
}

export function hasVerticalMerge(tb: SourceTable): boolean {
  return mergeModel(tableCells(tb)).regions.some((g) => g.r1 > g.r0);
}

/** 按第 col 列排序后的数据行顺序：新位置 → 原来是第几行数据。相同的值保持原来的先后。 */
export function sortOrder(tb: SourceTable, col: number, dir: SortDir): number[] {
  return tb.rows
    .map((r, k) => ({ k, key: sortKey(r[col] ?? '') }))
    .sort((x, y) => compareKeys(x.key, y.key, dir) || x.k - y.k)
    .map((x) => x.k);
}

export function sortRows(col: number, dir: SortDir): TableEdit {
  return (lines, tb) => {
    const rows = dataLines(lines);
    return [...lines.slice(0, 2), ...sortOrder(tb, col, dir).map((k) => rows[k] ?? '')];
  };
}

/** 真正能插入的位置：落在跨行合并区域中间时，往下挪到区域结束，避免把合并拆开。 */
export function insertPoint(tb: SourceTable, after: number): number {
  let at = Math.max(0, Math.min(after, tb.rows.length));
  while (tb.rows[at]?.some(isMergeUp)) at++;
  return at;
}

const insertLines = (lines: readonly string[], at: number, add: readonly string[]) => [
  ...lines.slice(0, at + 2), ...add, ...lines.slice(at + 2),
];

/** 在第 after 行（表格坐标，0 = 标题行）下面插入 n 个空行。 */
export function insertBlankRows(after: number, n: number): TableEdit {
  return (lines, tb) => insertLines(lines, insertPoint(tb, after), Array.from({ length: n }, () => buildRow(new Array<string>(tb.cols).fill(''))));
}

/** 把若干数据行（表格坐标，升序）复制一份，插在最后一行下面。 */
export function duplicateRows(rows: readonly number[]): TableEdit {
  return (lines, tb) => {
    const copies = rows.map((r) => lines[lineOf(r)] ?? '');
    // 复制出来的第一行如果以 ^ 开头，会并进上面的行：改成空格子
    const marks = new Map<number, string>();
    tb.rows[(rows[0] ?? 1) - 1]?.forEach((v, j) => { if (isMergeUp(v)) marks.set(j, ''); });
    if (copies[0] !== undefined) copies[0] = replaceCells(copies[0], marks);
    return insertLines(lines, insertPoint(tb, rows[rows.length - 1] ?? 0), copies);
  };
}

export interface EditResult {
  /** 改之前的表格。 */
  table: SourceTable;
  /** 新的整张表（带引用前缀和缩进）。 */
  lines: string[];
  /** 改完后的整篇笔记。 */
  text: string;
}

export type TableRef = Pick<SourceTable, 'sig' | 'occ' | 'start'>;

/** 在整篇笔记里找到表格 ref 并改写。找不到返回 null。 */
export function editTableIn(text: string, ref: TableRef, edit: TableEdit): EditResult | null {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const tables = parseTables(text);
  const table = tables.find((x) => x.sig === ref.sig && x.occ === ref.occ && x.start === ref.start)
    ?? tables.find((x) => x.sig === ref.sig && x.occ === ref.occ)
    ?? tables.find((x) => x.start === ref.start);
  if (!table) return null;
  const old = lines.slice(table.start, table.end + 1);
  const prefix = linePrefix(old[0] ?? '');
  const next = edit(old.map((l) => l.slice(linePrefix(l).length)), table).map((l) => prefix + l);
  return { table, lines: next, text: [...lines.slice(0, table.start), ...next, ...lines.slice(table.end + 1)].join(eol) };
}

export interface LinePos { line: number; ch: number }
export interface TextChange { from: LinePos; to: LinePos; text: string }

/** 只替换真正变了的那几行：光标和没变的行都不受影响。没有变化时返回 null。 */
export function minimalChange(old: readonly string[], next: readonly string[], start: number): TextChange | null {
  const lineEnd = (n: number): LinePos => ({ line: start + n, ch: old[n]?.length ?? 0 });
  const n = Math.min(old.length, next.length);
  let a = 0;
  while (a < n && old[a] === next[a]) a++;
  if (a === old.length && a === next.length) return null;
  let b = 0;
  while (b < n - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
  const mid = next.slice(a, next.length - b);
  const last = old.length - b - 1;
  // 只插入了新行（标题行不会变，所以前面一定有相同的行）：接在上一行末尾
  if (last < a && a > 0) return { from: lineEnd(a - 1), to: lineEnd(a - 1), text: '\n' + mid.join('\n') };
  // 只删除了行，或开头就不同：整张表替换
  if (last < a || !mid.length) return { from: { line: start, ch: 0 }, to: lineEnd(old.length - 1), text: next.join('\n') };
  return { from: { line: start + a, ch: 0 }, to: lineEnd(last), text: mid.join('\n') };
}
