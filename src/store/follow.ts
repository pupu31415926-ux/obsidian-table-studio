import type { SourceTable } from '../markdown/parse';
import {
  CELL_FIELDS, COLUMN_FIELDS, ROW_FIELDS, identityOf,
  type CellRecord, type EntryFields, type RowRecord, type TableEntry,
} from './entry';
import { bareKey, colKeysOf, rowKeysOf, uniqueKeys } from './keys';

/*
 * 表格内容变化后，让颜色、对齐、列宽跟着原来的行和列走。
 * 行没有 ID，只能靠内容认：比较改动前后的行键，推断哪一行变成了哪一行。
 */

/**
 * 改动前后怎么对应：返回「旧下标 → 新下标」，被删掉的是 null。
 * 先去掉前后没变的部分，中间依次按：只是换了顺序 → 按内容；独一无二的 → 按内容；数量相同 → 逐个改了字。
 */
export function matchLines(before: readonly string[], after: readonly string[]): (number | null)[] {
  const map = new Array<number | null>(before.length).fill(null);
  let s = 0;
  while (s < before.length && s < after.length && before[s] === after[s]) { map[s] = s; s++; }
  let ea = before.length;
  let eb = after.length;
  while (ea > s && eb > s && before[ea - 1] === after[eb - 1]) { ea--; eb--; map[ea] = eb; }

  const positions = (list: readonly string[], end: number) => {
    const m = new Map<string, number[]>();
    for (let i = s; i < end; i++) {
      const k = list[i] ?? '';
      const at = m.get(k);
      if (at) at.push(i); else m.set(k, [i]);
    }
    return m;
  };
  const old = positions(before, ea);
  const now = positions(after, eb);
  const free = new Set<number>();
  for (let j = s; j < eb; j++) free.add(j);
  const pair = (i: number, j: number) => { map[i] = j; free.delete(j); };

  const reordered = ea === eb && Array.from(old).every(([k, at]) => now.get(k)?.length === at.length);
  for (const [k, at] of old) {
    const to = now.get(k);
    if (to && (reordered || (at.length === 1 && to.length === 1))) at.forEach((i, n) => pair(i, to[n] ?? s));
  }

  const unmatched = () => { const out: number[] = []; for (let i = s; i < ea; i++) if (map[i] === null) out.push(i); return out; };
  let rest = unmatched();
  if (rest.length !== free.size) {
    // 既改了字又增删了行：内容相同的（比如几行空行）按先后对应，再看夹在两个已对应的行之间的
    for (const i of rest) {
      const j = now.get(before[i] ?? '')?.find((x) => free.has(x));
      if (j !== undefined) pair(i, j);
    }
    for (const i of unmatched()) {
      const j = (i > 0 ? map[i - 1] ?? -2 : -1) + 1;
      const next = i + 1 < before.length ? map[i + 1] : after.length;
      if (free.has(j) && next === j + 1) pair(i, j);
    }
    return map;
  }
  const slots = Array.from(free);
  rest = unmatched();
  rest.forEach((i, n) => pair(i, slots[n] ?? s));
  return map;
}

/** 行被删掉后，它的记录最多保留多少条（撤销删除时还能恢复）。 */
const MAX_LOST = 40;

interface Moved<T> { list: T[]; changed: boolean }

function followRows<T extends RowRecord>(list: readonly T[], before: readonly string[], after: readonly string[], map: readonly (number | null)[]): Moved<T> {
  const oldKeys = uniqueKeys(before);
  const newKeys = uniqueKeys(after);
  const oldAt = new Map(oldKeys.map((k, i) => [k, i]));
  const newAt = new Map(newKeys.map((k, i) => [k, i]));
  const slot = (x: T, i: number) => `${i}\u0002${'c' in x ? String(x.c) : ''}`;
  const taken = new Set(list.flatMap((x) => { const i = oldAt.get(x.k); return i === undefined ? [] : [slot(x, i)]; }));

  const out: T[] = [];
  const lost: T[] = [];
  for (const x of list) {
    // 它原来在哪一行：行键对得上就按行键，否则按位置（前提是那个位置没有别的记录）
    let from = oldAt.get(x.k);
    if (from === undefined && x.i >= 0 && x.i < oldKeys.length && !taken.has(slot(x, x.i))) {
      from = x.i;
      taken.add(slot(x, from));
    }
    const to = from === undefined ? newAt.get(x.k) : map[from] ?? undefined;
    const key = to === undefined ? undefined : newKeys[to];
    if (to !== undefined && key !== undefined) {
      out.push(x.k === key && x.i === to ? x : { ...x, k: key, i: to });
    } else if (!newAt.has(x.k)) {
      // 行被删了：留着记录但不再占位置，Ctrl+Z 恢复那一行时还能认回来
      const y = x.i === -1 ? x : { ...x, i: -1 };
      lost.push(y);
      out.push(y);
    }
  }
  const drop = new Set(lost.slice(0, Math.max(0, lost.length - MAX_LOST)));
  const next = drop.size ? out.filter((x) => !drop.has(x)) : out;
  return { list: next, changed: next.length !== list.length || next.some((x, n) => x !== list[n]) };
}

/** 各行从 before 变成了 after（都不带重复序号）：更新行级和单元格级记录。返回有没有变化。 */
export function reanchorRows(e: EntryFields, before: readonly string[], after: readonly string[]): boolean {
  const map = matchLines(before, after);
  let changed = false;
  for (const f of ROW_FIELDS) {
    const list = e[f];
    if (!list?.length) continue;
    const r = followRows(list, before, after, map);
    if (r.changed) { changed = true; if (r.list.length) e[f] = r.list; else delete e[f]; }
  }
  for (const f of CELL_FIELDS) {
    const list = e[f];
    if (!list?.length) continue;
    const r = followRows(list, before, after, map);
    if (r.changed) { changed = true; if (r.list.length) e[f] = r.list; else delete e[f]; }
  }
  return changed;
}

/** 列的对应：「新列 → 旧列」，新加的列是 null。改名途中暂时和别的列同名，也不会认错。 */
function matchColumns(oldNames: readonly string[], newNames: readonly string[]): (number | null)[] {
  const out = new Array<number | null>(newNames.length).fill(null);
  matchLines(oldNames.map(bareKey), newNames.map(bareKey)).forEach((to, from) => { if (to !== null) out[to] = from; });
  return out;
}

/** 把各列的宽度搬到新的列顺序上。 */
export function mapWidths(oldNames: readonly string[], widths: readonly (number | null)[], newNames: readonly string[]): (number | null)[] {
  return matchColumns(oldNames, newNames).map((from) => (from === null ? null : widths[from] ?? null));
}

/** 表头改名、增删或移动列之后，把按列名保存的设置搬到新的列名上。 */
export function reanchorColumns(e: EntryFields, oldNames: readonly string[], newNames: readonly string[]): void {
  const oldKeys = uniqueKeys(oldNames);
  const newKeys = uniqueKeys(newNames);
  const from = matchColumns(oldNames, newNames);

  if (e.widths) e.widths = mapWidths(oldNames, e.widths, newNames);
  const remap = <T>(obj: Record<string, T>): Record<string, T> | undefined => {
    const out: Record<string, T> = {};
    newKeys.forEach((k, j) => {
      const source = from[j];
      const v = obj[source === null || source === undefined ? k : oldKeys[source] ?? k];
      if (v !== undefined) out[k] = v;
    });
    return Object.keys(out).length ? out : undefined;
  };
  if (e.colWrap) e.colWrap = remap(e.colWrap);
  if (e.colColors) e.colColors = remap(e.colColors);
  if (e.colAlign) e.colAlign = remap(e.colAlign);
  if (e.colViz) e.colViz = remap(e.colViz);

  for (const f of CELL_FIELDS) {
    const next = e[f]?.flatMap((x): CellRecord[] => {
      let old = oldKeys.indexOf(x.c);
      if (old === -1 && x.ci >= 0 && x.ci < oldKeys.length) old = x.ci;
      if (old === -1) return [x];
      const to = from.indexOf(old);
      const key = newKeys[to];
      if (key !== undefined) return [{ ...x, c: key, ci: to }];
      // 列被删了：留着记录但不再占位置；新表里有同名列时直接丢掉，免得套到别的列上
      return newKeys.includes(x.c) ? [] : [{ ...x, ci: -1 }];
    });
    if (next?.length) e[f] = next; else delete e[f];
  }
}

/**
 * 插件自己改写表格（合并、排序、插行、复制行）之后，把设置搬到新表格上。
 * 这时确切知道每一行的来源，不用猜：rowSource[新行号] = 旧行号，-1 表示新插入的空行。
 * 复制出来的行会带上原行的颜色和对齐，像 Excel 复制行时连格式一起复制。
 * 列不增不减也不移动，按位置对应：合并标题行会改掉列名。
 */
export function migrateEntry(e: TableEntry, oldT: SourceTable, newT: SourceTable, rowSource: readonly number[]): void {
  const oldKeys = rowKeysOf(oldT);
  const newKeys = rowKeysOf(newT);
  const oldCols = colKeysOf(oldT);
  const newCols = colKeysOf(newT);
  const place = <T extends RowRecord>(list: readonly T[]): T[] => list.flatMap((x) => {
    const known = oldKeys.indexOf(x.k);
    const from = known === -1 ? x.i : known;
    if (from < 0) return [];
    return rowSource.flatMap((src, to) => {
      const k = newKeys[to];
      return src === from && k !== undefined ? [{ ...x, k, i: to }] : [];
    });
  });
  for (const f of ROW_FIELDS) { const next = place(e[f] ?? []); if (next.length) e[f] = next; else delete e[f]; }
  for (const f of CELL_FIELDS) {
    const next = place(e[f] ?? []).flatMap((x) => {
      const known = oldCols.indexOf(x.c);
      const ci = known === -1 ? x.ci : known;
      const c = newCols[ci];
      return c === undefined ? [] : [{ ...x, c, ci }];
    });
    if (next.length) e[f] = next; else delete e[f];
  }
  for (const f of COLUMN_FIELDS) {
    const map = e[f];
    if (!map) continue;
    const next = Object.fromEntries(oldCols.flatMap((k, j) => { const c = newCols[j]; return k in map && c !== undefined ? [[c, map[k]]] : []; }));
    if (Object.keys(next).length) Object.assign(e, { [f]: next }); else delete e[f];
  }
  Object.assign(e, identityOf(newT));
}

/** 两组列名有多像：相同的列名占较多那一边的比例。 */
export function nameSimilarity(a: readonly string[], b: readonly string[]): number {
  const pool = a.slice();
  let hit = 0;
  for (const n of b) {
    const k = pool.indexOf(n);
    if (k >= 0) { hit++; pool.splice(k, 1); }
  }
  return hit / Math.max(a.length, b.length, 1);
}
