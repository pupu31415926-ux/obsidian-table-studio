import { test } from 'node:test';
import { cellPlain, diagonalParts } from '../../src/markdown/inline';
import { formatNumber, parseDate, parseNumber, statsOf } from '../../src/markdown/values';
import { eq } from './helpers';

test('numbers', () => {
  const n = (s: string) => parseNumber(s)?.n ?? null;
  eq(['¥1,234.5', '１２３', '100 元', '1 200 €', '−5', '₩3,000', '$-7', '-$7', '.5', '+3'].map(n), [1234.5, 123, 100, 1200, -5, 3000, -7, -7, 0.5, 3]);
  eq(['1.5e3', '2E-2', '-1e2'].map(n), [1500, 0.02, -100], 'scientific notation');
  eq(['(1,234.50)', '($500)', '(12.5%)'].map(n), [-1234.5, -500, -0.125], 'accounting negatives');
  eq(['(1)', '(2)'].map(n), [null, null], 'plain (1), (2) are list numbers, not negatives');
  eq(['12abc', '1,23', '12 kg', '1.2.3', 'e5', '', '1e999'].map(n), [null, null, null, null, null, null, null]);
  eq(parseNumber('45%'), { n: 0.45, pct: true });
});

test('dates', () => {
  eq(['2024-03-05', '2024/3/5', '2024.3.5', '2024年3月5日'].map(parseDate), new Array(4).fill(Date.UTC(2024, 2, 5)));
  eq(parseDate('2024-03-05 14:30'), Date.UTC(2024, 2, 5, 14, 30));
  eq(['2024-02-30', '2024-13-01', '2023-02-29', '2024-03-05 25:00', '2024-00-10'].map(parseDate), [null, null, null, null, null], 'dates that do not exist');
  eq(parseDate('2024-02-29'), Date.UTC(2024, 1, 29));
});

test('statistics', () => {
  const s = statsOf(['10', '20.5', '', 'abc', '1,000', '-0.5']);
  eq([s.count, s.nums, s.sum, s.min, s.max], [5, 4, 1030, -0.5, 1000]);
  eq(formatNumber(statsOf(['10%', '20%']).sum, true), '30%');
  eq(formatNumber(statsOf(['0.1', '0.2']).sum, false), '0.3', 'no floating point noise');
});

test('plain text keeps what the reader sees', () => {
  const p = (s: string) => cellPlain(s);
  eq([p('3 < 5 and 7 > 2'), p('<b>x</b> y'), p('<https://a.b/c>')], ['3 < 5 and 7 > 2', 'x y', 'https://a.b/c']);
  eq([p('\\$100'), p('\\*a\\*'), p('`a__b__` \\`')], ['$100', '*a*', 'a__b__ `']);
  eq([p('$a_1^{**}$ **b**'), p('*i* _j_ snake_case_x 2 * 3'), p('a == b, ==hi==')], ['$a_1^{**}$ b', 'i j snake_case_x 2 * 3', 'a == b, hi']);
  eq([p('[w](https://e.org/a_(b))'), p('![[img.png|100]]'), p('[[a|别名]]')], ['w', 'img.png', '别名']);
});

test('diagonal header text', () => {
  eq(['项目/月份', 'Item \\ Month', '**项目**／月份', 'Qty \\(pcs)', '标题'].map(diagonalParts), [
    { lower: '项目', upper: '月份' }, { lower: 'Item', upper: 'Month' }, { lower: '项目', upper: '月份' }, { lower: 'Qty', upper: '(pcs)' }, { lower: '', upper: '标题' },
  ]);
});
