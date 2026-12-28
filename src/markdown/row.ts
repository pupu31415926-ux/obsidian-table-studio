/*
 * 一行 Markdown 表格的读写。所有按「格子」定位的逻辑都以 cellSpans 为准，
 * 解析、光标定位、改写用的是同一套规则，不会各算各的。
 *
 * 竖线怎么分列必须和 Obsidian 完全一致：只有 \| 是转义，行内代码、公式、双链里没转义的 | 一样会分列
 * （官方帮助要求在表格里写 [[笔记\|别名]]）。这里如果「聪明地」保护它们，算出来的列就会和页面上的对不上。
 */

const QUOTE_RE = /^(?:[ \t]*>)+[ \t]?/;

export function stripQuote(line: string): string {
  return line.replace(QUOTE_RE, '');
}

/** 引用嵌套了几层（行首有几个 >）。 */
export function quoteDepth(line: string): number {
  const m = QUOTE_RE.exec(line);
  return m ? m[0].split('>').length - 1 : 0;
}

/** 一行开头的引用前缀 + 缩进。列表里的表格靠缩进留在列表中，改写时必须原样保留。 */
export function linePrefix(line: string): string {
  const quote = QUOTE_RE.exec(line)?.[0] ?? '';
  const indent = /^[ \t]*/.exec(line.slice(quote.length))?.[0] ?? '';
  return quote + indent;
}

/** 一个格子在行里的位置：两条竖线之间的部分，包括两边的空格。 */
export interface CellSpan { from: number; to: number }

export function cellSpans(line: string): CellSpan[] {
  const end = line.trimEnd().length;
  let from = linePrefix(line).length;
  if (line[from] === '|') from++;
  const spans: CellSpan[] = [];
  for (let i = from; i < end; i++) {
    if (line[i] === '\\' && line[i + 1] === '|') { i++; continue; }
    if (line[i] === '|') { spans.push({ from, to: i }); from = i + 1; }
  }
  // 行尾竖线后面没有内容，不算一格
  if (from < end || !spans.length) spans.push({ from, to: Math.max(from, end) });
  return spans;
}

const unescapeCell = (s: string) => s.replace(/\\\|/g, '|');
const escapeCell = (s: string) => s.replace(/\|/g, '\\|');

export function splitRow(line: string): string[] {
  return cellSpans(line).map((s) => unescapeCell(line.slice(s.from, s.to)).trim());
}

/** cells 是没有转义的文字。 */
export function buildRow(cells: readonly string[]): string {
  return '| ' + cells.map(escapeCell).join(' | ') + ' |';
}

/** 光标位置在第几格。 */
export function cellIndexAt(line: string, ch: number): number {
  const spans = cellSpans(line);
  const i = spans.findIndex((s) => ch <= s.to);
  return i === -1 ? spans.length - 1 : i;
}

/** 第 j 格内容开始的位置（跳过前面的空格）。 */
export function cellStartCh(line: string, j: number): number {
  const s = cellSpans(line)[j];
  if (!s) return line.length;
  let p = s.from;
  while (p < s.to && line[p] === ' ') p++;
  return p;
}

/**
 * 只改一行里的某些格子，其余部分（手工对齐的空格、比表头多出来的格子）一个字都不动。
 * line 不带引用前缀；行比要改的格子短时补上缺的格子。
 */
export function replaceCells(line: string, values: ReadonlyMap<number, string>): string {
  if (!values.size) return line;
  let src = line.trimEnd();
  if (!src.trimStart().startsWith('|')) src = '| ' + src.trimStart();
  if (!src.endsWith('|') || src.endsWith('\\|')) src += ' |';
  const spans = cellSpans(src);
  let out = '';
  let pos = 0;
  spans.forEach((s, j) => {
    const v = values.get(j);
    if (v === undefined) return;
    out += src.slice(pos, s.from) + ' ' + escapeCell(v) + ' ';
    pos = s.to;
  });
  out += src.slice(pos);
  for (let j = spans.length; j <= Math.max(...values.keys()); j++) out += ' ' + escapeCell(values.get(j) ?? '') + ' |';
  return out;
}
