import { LITERAL_DOLLAR, MATH_RE, cellPlain } from './inline';
import { mergeModel, type MergeModel } from './merges';
import { tableCells, type SourceTable } from './parse';

/* 表格 → 其他格式。 */

export const EXPORT_FORMATS = ['csv', 'tsv', 'html', 'latex'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

type Grid = readonly (readonly string[])[];

/** 纯文字网格；被合并盖住的格子是空字符串。 */
function plainGrid(tb: SourceTable, merges: MergeModel, markDollar = false): string[][] {
  return tableCells(tb).map((r, i) => r.map((c, j) => (merges.at(i, j)?.owner === false ? '' : cellPlain(c, { markDollar }))));
}

const toCSV = (grid: Grid) => grid
  .map((r) => r.map((c) => (/[",\n\r]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join(','))
  .join('\n');

const toTSV = (grid: Grid) => grid
  .map((r) => r.map((c) => c.replace(/[\t\r\n]+/g, ' ')).join('\t'))
  .join('\n');

const HTML_ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHTML = (s: string) => s.replace(/[&<>"]/g, (ch) => HTML_ESCAPES[ch] ?? ch);

function toHTML(grid: Grid, tb: SourceTable, merges: MergeModel): string {
  const cell = (c: string, i: number, j: number, tag: string) => {
    const m = merges.at(i, j);
    if (m && !m.owner) return '';
    const align = tb.aligns[j];
    const cs = m ? m.region.c1 - m.region.c0 + 1 : 1;
    const rs = m ? m.region.r1 - m.region.r0 + 1 : 1;
    const attrs = (align ? ` style="text-align: ${align}"` : '') + (cs > 1 ? ` colspan="${cs}"` : '') + (rs > 1 ? ` rowspan="${rs}"` : '');
    return `<${tag}${attrs}>${escapeHTML(c).replace(/\n/g, '<br>')}</${tag}>`;
  };
  const row = (r: readonly string[], i: number, tag: string) => `<tr>${r.map((c, j) => cell(c, i, j, tag)).join('')}</tr>`;
  const [head = [], ...body] = grid;
  return `<table><thead>${row(head, 0, 'th')}</thead><tbody>${body.map((r, k) => row(r, k + 1, 'td')).join('')}</tbody></table>`;
}

const LATEX_ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_',
  '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
};
const MATH_SPLIT_RE = new RegExp(`(${MATH_RE.source})`);

/** 公式原样保留，其余字符转义。 */
function latexCell(s: string): string {
  return s
    .split(MATH_SPLIT_RE)
    .map((part, i) => (i % 2 ? part : part.replace(/[\\&%$#_{}~^]/g, (ch) => LATEX_ESCAPES[ch] ?? ch).replace(/\n/g, ' ')))
    .join('')
    .split(LITERAL_DOLLAR).join('\\$');
}

function toLaTeX(grid: Grid, tb: SourceTable, merges: MergeModel): string {
  const letter = (j: number) => ({ left: 'l', center: 'c', right: 'r' })[tb.aligns[j] ?? 'left'];
  const multirow = merges.regions.some((g) => g.r1 > g.r0);
  const cell = (c: string, i: number, j: number): string | null => {
    const m = merges.at(i, j);
    if (!m) return latexCell(c);
    const g = m.region;
    if (j !== g.c0) return null; // 横向被盖住：由 \multicolumn 占位
    let inner = m.owner ? latexCell(c) : '';
    if (m.owner && g.r1 > g.r0) inner = `\\multirow{${g.r1 - g.r0 + 1}}{*}{${inner}}`;
    // 列有明确的对齐就沿用，没有时按惯例居中
    return g.c1 > g.c0 ? `\\multicolumn{${g.c1 - g.c0 + 1}}{${tb.aligns[j] ? letter(j) : 'c'}}{${inner}}` : inner;
  };
  const rows = grid.map((r, i) => '    ' + r.map((c, j) => cell(c, i, j)).filter((x) => x !== null).join(' & ') + ' \\\\');
  return [
    '% \\usepackage{booktabs}' + (multirow ? '\n% \\usepackage{multirow}' : ''),
    '\\begin{table}[htbp]',
    '  \\centering',
    `  \\begin{tabular}{${tb.header.map((_, j) => letter(j)).join('')}}`,
    '    \\toprule',
    rows[0],
    '    \\midrule',
    ...rows.slice(1),
    '    \\bottomrule',
    '  \\end{tabular}',
    '\\end{table}',
  ].join('\n');
}

export interface Exported {
  /** 放进剪贴板的纯文字。 */
  text: string;
  /** 富文本（粘贴到 Word 时用），只有 HTML 格式有。 */
  html?: string;
}

export function exportTable(tb: SourceTable, format: ExportFormat): Exported {
  const merges = mergeModel(tableCells(tb));
  const grid = plainGrid(tb, merges, format === 'latex');
  switch (format) {
    case 'csv': return { text: toCSV(grid) };
    case 'tsv': return { text: toTSV(grid) };
    case 'latex': return { text: toLaTeX(grid, tb, merges) };
    case 'html': return { text: toTSV(grid), html: toHTML(grid, tb, merges) };
  }
}
