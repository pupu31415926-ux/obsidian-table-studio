import type { Align } from '../model/options';
import { mdToPlain } from './inline';
import { quoteDepth, splitRow, stripQuote } from './row';

/** 笔记源码里的一张表格。行号从 0 开始；「表格坐标」里第 0 行是标题行，第 1 行是第一行数据。 */
export interface SourceTable {
  /** 标题行、最后一行在笔记里的行号。 */
  start: number;
  end: number;
  cols: number;
  header: string[];
  /** 数据行。格子数可能比表头多或少，和源码一致。 */
  rows: string[][];
  aligns: (Align | null)[];
  /** 是笔记里的第几张表。 */
  ord: number;
  /** 表头文字（归一化），以及用它拼成的签名。 */
  names: string[];
  sig: string;
  /** 表头去掉所有格式和标点后的文字，用来和页面上渲染出来的表格比对。 */
  loose: string;
  /** 表头相同的表格里，这是第几张、共几张。 */
  occ: number;
  dups: number;
}

export function normName(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** 只留文字和数字，用于比对渲染前后的表头。 */
export function looseText(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

const SEP_RE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const isSeparator = (s: string) => s.includes('|') && SEP_RE.test(s);

/** 不以 | 开头、却开始了另一种块的行（标题、列表、代码块）：哪怕里面有竖线，也不属于上面的表格。 */
const BLOCK_START_RE = /^\s*(?:#{1,6}(?:\s|$)|(?:[-*+]|\d{1,9}[.)])\s|`{3}|~{3})/;
const HEADING_RE = /^ {0,3}#{1,6}(?:\s|$)/;

function columnAlign(sep: string): Align | null {
  const l = sep.startsWith(':');
  const r = sep.endsWith(':');
  if (l && r) return 'center';
  return r ? 'right' : l ? 'left' : null;
}

function skipFrontmatter(lines: readonly string[]): number {
  if (lines[0]?.replace(/^\uFEFF/, '') !== '---') return 0;
  const close = lines.findIndex((l, i) => i > 0 && (l === '---' || l === '...'));
  return close === -1 ? 0 : close + 1;
}

type Draft = Pick<SourceTable, 'start' | 'end' | 'cols' | 'header' | 'rows' | 'aligns'>;

function findTables(lines: readonly string[]): Draft[] {
  const out: Draft[] = [];
  let fence: { mark: string; depth: number } | null = null;
  for (let i = skipFrontmatter(lines); i < lines.length; i++) {
    const raw = lines[i] ?? '';
    const depth = quoteDepth(raw);
    const line = stripQuote(raw);
    // 引用块结束时，里面没写结尾的代码块也跟着结束
    if (fence && depth >= fence.depth) {
      const mark = /^\s*(`{3,}|~{3,})\s*$/.exec(fence.depth ? line : raw)?.[1];
      if (mark?.startsWith(fence.mark)) fence = null;
      continue;
    }
    // 反引号围栏后面不能再有反引号：```这样``` 写在一行里的是行内代码，不是代码块
    const open = /^\s*(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(line);
    fence = open ? { mark: open[1] ?? open[2] ?? '', depth } : null;
    if (fence || !line.includes('|') || HEADING_RE.test(line)) continue;

    const sep = lines[i + 1];
    if (sep === undefined || quoteDepth(sep) !== depth || !isSeparator(stripQuote(sep))) continue;
    const header = splitRow(line);
    const seps = splitRow(stripQuote(sep));
    if (header.length !== seps.length) continue;

    let end = i + 1;
    for (let next = lines[end + 1]; next !== undefined; next = lines[end + 1]) {
      const l = stripQuote(next);
      if (!l.includes('|') || quoteDepth(next) !== depth || BLOCK_START_RE.test(l)) break;
      end++;
    }
    const rows = lines.slice(i + 2, end + 1).map((l) => splitRow(stripQuote(l)));
    out.push({ start: i, end, header, cols: header.length, rows, aligns: seps.map(columnAlign) });
    i = end;
  }
  return out;
}

export function parseTables(text: string): SourceTable[] {
  const seen = new Map<string, number>();
  const tables = findTables(text.split(/\r?\n/)).map((d, ord): SourceTable => {
    const names = d.header.map(normName);
    const sig = names.join('|');
    const occ = seen.get(sig) ?? 0;
    seen.set(sig, occ + 1);
    return { ...d, ord, names, sig, loose: d.header.map((h) => looseText(mdToPlain(h))).join('|'), occ, dups: 1 };
  });
  for (const tb of tables) tb.dups = seen.get(tb.sig) ?? 1;
  return tables;
}

/** 最近解析过的一篇笔记。同一次操作里会多次用到同一份内容，不必每次重新解析。 */
let last: { text: string; tables: SourceTable[] } | null = null;
export function parseCached(text: string): SourceTable[] {
  if (last?.text !== text) last = { text, tables: parseTables(text) };
  return last.tables;
}

/** 某一行所在的表格。slack：允许偏几行（编辑器给出的位置偶尔落在表格前后一行）。 */
export function tableAtLine(tables: readonly SourceTable[], line: number, slack = 0): SourceTable | null {
  const near = (d: number) => tables.find((x) => line >= x.start - d && line <= x.end + d);
  return near(0) ?? (slack ? near(slack) : undefined) ?? null;
}

/** 标题行 + 各数据行的文字，补齐或截到表头的列数。 */
export function tableCells(tb: SourceTable): string[][] {
  return [tb.header, ...tb.rows].map((r) => Array.from({ length: tb.cols }, (_, j) => r[j] ?? ''));
}
