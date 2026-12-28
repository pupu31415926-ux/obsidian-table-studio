import type { SourceTable } from '../markdown/parse';
import type { Align, Density, Place, TableStyle, VizKind } from '../model/options';

/* 一张表格在 data.json 里的设置记录，以及行 / 列 / 单元格三层设置的查找规则。 */

/** 带先后序号的值：行、列、单元格的颜色或对齐相交时，最后设置的那个生效。没有序号的视为最早。 */
export interface Stamped<T extends string = string> { v: T; s?: number }

/** 行级记录。k 是行键，i 是行号（表格坐标，0 = 标题行）；i = -1 表示那一行目前不在表格里。 */
export interface RowRecord extends Stamped { k: string; i: number }

/** 单元格记录：行级记录再加上列键 c 和列号 ci（ci = -1 表示那一列目前不在表格里）。 */
export interface CellRecord extends RowRecord { c: string; ci: number }

/** 外观：可以整套复制到别的表格上的设置。 */
export interface TableLook {
  headerRow?: boolean;
  headerCol?: boolean;
  density?: Density;
  style?: TableStyle;
  place?: Place;
  breakout?: boolean;
  freezeRow?: boolean;
  freezeCol?: boolean;
}

/** 按列名保存的设置。 */
export interface ColumnFields {
  colWrap?: Record<string, boolean>;
  colColors?: Record<string, Stamped>;
  colAlign?: Record<string, Stamped<Align>>;
  colViz?: Record<string, VizKind>;
}

export interface RowFields {
  rowColors?: RowRecord[];
  rowAlign?: RowRecord[];
}

export interface CellFields {
  cellColors?: CellRecord[];
  cellAlign?: CellRecord[];
}

export interface EntryFields extends TableLook, ColumnFields, RowFields, CellFields {
  widths?: (number | null)[];
  diag?: boolean;
  /** 用户动过这张表：即使后来都改回了「跟随设置」，也继续使用调整过的表格的行距。 */
  touched?: boolean;
}

/** 用来认出「是哪张表」的部分。 */
export interface EntryIdentity { sig: string; occ: number; dups: number; ord: number; names: string[] }

export interface TableEntry extends EntryFields, EntryIdentity {}

export const COLUMN_FIELDS = ['colWrap', 'colColors', 'colAlign', 'colViz'] as const satisfies readonly (keyof ColumnFields)[];
export const ROW_FIELDS = ['rowColors', 'rowAlign'] as const satisfies readonly (keyof RowFields)[];
export const CELL_FIELDS = ['cellColors', 'cellAlign'] as const satisfies readonly (keyof CellFields)[];
export const LOOK_FIELDS = [
  'headerRow', 'headerCol', 'density', 'style', 'place', 'breakout', 'freezeRow', 'freezeCol',
] as const satisfies readonly (keyof TableLook)[];

/** 记录里什么设置都没有了，可以删掉。 */
export function isBlank(e: EntryFields): boolean {
  if (e.touched || e.diag || e.freezeRow || e.freezeCol || e.density || e.style || e.place) return false;
  if (e.headerRow !== undefined || e.headerCol !== undefined || e.breakout !== undefined) return false;
  return !e.widths?.some((w) => w !== null) && !hasRowRecords(e) && !COLUMN_FIELDS.some((f) => e[f]);
}

export const hasRowRecords = (e: EntryFields) => [...ROW_FIELDS, ...CELL_FIELDS].some((f) => e[f]?.length);

export function identityOf(tb: SourceTable): EntryIdentity {
  return { sig: tb.sig, occ: tb.occ, dups: tb.dups, ord: tb.ord, names: tb.names.slice() };
}

/** 记录 e 是否就是表格 tb：表头相同；表头相同的表格有好几张时，还要求是笔记里的同一个位置。 */
export function isSameTable(e: EntryIdentity, tb: SourceTable): boolean {
  if (e.sig !== tb.sig || e.occ !== tb.occ) return false;
  return (e.dups === 1 && tb.dups === 1) || e.ord === tb.ord;
}

/**
 * 行级记录的查找表：先建索引，给整张表上样式时不用每个格子都把记录从头找一遍。
 * 行键匹配优先；其次是行键已经对不上的记录按位置匹配。都取第一条。
 */
export function rowLookup(list: readonly RowRecord[] | undefined, keys: readonly string[]): (row: number) => RowRecord | null {
  if (!list?.length) return () => null;
  const known = new Set(keys);
  const byKey = new Map<string, RowRecord>();
  const byPos = new Map<number, RowRecord>();
  for (const x of list) {
    if (!byKey.has(x.k)) byKey.set(x.k, x);
    if (!known.has(x.k) && !byPos.has(x.i)) byPos.set(x.i, x);
  }
  return (row) => {
    const k = keys[row];
    return k === undefined ? null : byKey.get(k) ?? byPos.get(row) ?? null;
  };
}

/** 单元格记录的查找表，规则同上：行键 + 列键都对上的优先，其次按位置。 */
export function cellLookup(
  list: readonly CellRecord[] | undefined, rows: readonly string[], cols: readonly string[],
): (row: number, col: number) => CellRecord | null {
  if (!list?.length) return () => null;
  const knownRows = new Set(rows);
  const knownCols = new Set(cols);
  const byKey = new Map<string, CellRecord>();
  const byPos = new Map<string, CellRecord>();
  for (const x of list) {
    const k = x.k + '\u0002' + x.c;
    if (!byKey.has(k)) byKey.set(k, x);
    const p = `${x.i},${x.ci}`;
    if (!(knownRows.has(x.k) && knownCols.has(x.c)) && !byPos.has(p)) byPos.set(p, x);
  }
  return (row, col) => {
    const k = rows[row];
    const c = cols[col];
    return k === undefined || c === undefined ? null : byKey.get(k + '\u0002' + c) ?? byPos.get(`${row},${col}`) ?? null;
  };
}

/** 列、行、单元格三层里取最后设置的值；序号相同时单元格 > 行 > 列。 */
export function latest(col: Stamped | null | undefined, row: Stamped | null, cell: Stamped | null): string | null {
  let best: Stamped | null = null;
  for (const x of [col, row, cell]) if (x && (x.s ?? 0) >= (best?.s ?? 0)) best = x;
  return best?.v ?? null;
}
