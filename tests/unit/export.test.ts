import { test } from 'node:test';
import { ok } from 'node:assert/strict';
import { exportTable } from '../../src/markdown/export';
import { eq, first } from './helpers';

const MD = '| 参数 | 符号 | 说明 |\n| :-- | :-: | --: |\n| 半径_r | $r_1 = 2$ | 重要, 见 "说明" |\n| [链接](https://a.b) | [[n\\|别名]] | 50% & #1<br>第二行 |';
const as = (f: 'csv' | 'tsv' | 'html' | 'latex', md = MD) => exportTable(first(md), f);

test('CSV and TSV', () => {
  eq(as('csv').text.split('\n')[1], '半径_r,$r_1 = 2$,"重要, 见 ""说明"""');
  eq(as('tsv').text.split('\n')[2], '链接\t别名\t50% & #1 第二行');
});

test('HTML', () => {
  const { html, text } = as('html');
  ok(html!.startsWith('<table><thead><tr><th style="text-align: left">参数</th><th style="text-align: center">'));
  ok(html!.includes('50% &amp; #1<br>第二行'));
  eq(text, as('tsv').text, 'pasting as plain text gives columns');
});

test('LaTeX', () => {
  const tex = as('latex').text;
  ok(tex.includes('\\begin{tabular}{lcr}') && tex.includes('\\toprule') && tex.includes('\\bottomrule'));
  ok(tex.includes('半径\\_r & $r_1 = 2$ & 重要, 见 "说明" \\\\'), 'formulas kept, underscores escaped');
  ok(tex.includes('50\\% \\& \\#1 第二行'));
  ok(as('latex', '| p | q |\n|---|---|\n| \\$5-a\\$ | $x_1$ 50% |').text.includes('\\$5-a\\$ & $x_1$ 50\\% \\\\'));
  ok(as('latex', '| h |\n|---|\n| $5 and $6 |').text.includes('\\$5 and \\$6 \\\\'), 'two prices are not a formula');
});

test('LaTeX: merged cells keep the alignment of their column', () => {
  const cells = (sep: string) => as('latex', `| A | B | C |\n| ${sep} | --- | --- |\n| a | < | c |\n| d | ^ | f |`.replace('| d | ^ | f |', '| d | e | f |')).text;
  ok(cells('---:').includes('\\multicolumn{2}{r}{a}'));
  ok(cells(':---').includes('\\multicolumn{2}{l}{a}'));
  ok(cells('---').includes('\\multicolumn{2}{c}{a}'), 'centered when the column has no alignment of its own');
  const tall = as('latex', '| A | B |\n| - | - |\n| a | b |\n| ^ | c |').text;
  ok(tall.includes('\\multirow{2}{*}{a} & b') && tall.includes('\\usepackage{multirow}'));
});
