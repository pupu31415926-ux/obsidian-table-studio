import { test } from 'node:test';
import { ok } from 'node:assert/strict';
import { duplicateRows, editTableIn, hasVerticalMerge, insertBlankRows, mergeCells, minimalChange, setAligns, sortOrder, sortRows, transposeTable, unmergeCells } from '../../src/markdown/edit';
import { planMerge } from '../../src/markdown/merge-plan';
import { growRect, mergeModel, type Rect } from '../../src/markdown/merges';
import { parseTables, tableCells } from '../../src/markdown/parse';
import { edit, eq, first, firstCells, lines } from './helpers';

const BASE = '| A | B | C |\n| --- | --- | --- |\n| a1 | b1 | c1 |\n| a2 | b2 | c2 |\n| a3 | b3 | c3 |';
const TWO_BY_TWO: Rect = { r0: 1, c0: 0, r1: 2, c1: 1 };
const MERGED = edit(BASE, mergeCells(TWO_BY_TWO, 'keep'));
const regions = (md: string) => mergeModel(tableCells(first(md))).regions;

test('lists and quotes keep their prefix when a table is rewritten', () => {
  const list = '- item\n\n  | a | b |\n  | --- | --- |\n  | 2 | y |\n  | 1 | x |\n';
  eq(edit(list, setAligns([null, 'center'])), list.replace('| --- | --- |', '| --- | :---: |'));
  eq(edit(list, sortRows(0, 'asc')), '- item\n\n  | a | b |\n  | --- | --- |\n  | 1 | x |\n  | 2 | y |\n');
  eq(lines(edit(list, insertBlankRows(1, 1)), 5, 6), ['  |  |  |']);
  eq(lines(edit('- a\n\n\t| a | b |\n\t|---|---|\n\t| 1 | 2 |\n', transposeTable), 2, 5), ['\t| a | 1 |', '\t| --- | --- |', '\t| b | 2 |']);
  eq(edit('> [!note]\r\n> | a | b |\r\n> |---|---|\r\n> | 1 | 2 |\r\n', transposeTable), '> [!note]\r\n> | a | 1 |\r\n> | --- | --- |\r\n> | b | 2 |\r\n', 'CRLF stays CRLF');
});

test('alignment rewrites only the columns that change', () => {
  const md = '| a | b | c |\n|:--|-----|:-:|\n| 1 | 2 | 3 |';
  eq(lines(edit(md, setAligns(['left', 'right', 'center'])), 1, 2), ['| :-- | ---: | :-: |']);
  eq(lines(edit(md, setAligns(['left', null, null])), 1, 2), ['| :-- | ----- | --- |']);
});

test('merging and unmerging', () => {
  eq(lines(MERGED, 2), ['| a1 | < | c1 |', '| ^ | ^ | c2 |', '| a3 | b3 | c3 |']);
  eq(regions(MERGED), [TWO_BY_TWO], 'reads back as the same region');
  eq(lines(edit(BASE, mergeCells(TWO_BY_TWO, 'join')), 2, 3), ['| a1 b1 a2 b2 | < | c1 |']);
  eq(lines(edit(MERGED, unmergeCells({ r0: 2, c0: 1, r1: 2, c1: 1 })), 2), ['| a1 |  | c1 |', '|  |  | c2 |', '| a3 | b3 | c3 |']);
  const grown = growRect(mergeModel(tableCells(first(MERGED))), { r0: 2, c0: 1, r1: 3, c1: 2 });
  eq(grown, { r0: 1, c0: 0, r1: 3, c1: 2 });
  eq(lines(edit(MERGED, mergeCells(grown, 'keep')), 2), ['| a1 | < | < |', '| ^ | ^ | ^ |', '| ^ | ^ | ^ |'], 'an existing merge is absorbed');
  eq(lines(edit('| A | B |\n| - | - |\n| x\\|y | z |', mergeCells({ r0: 1, c0: 0, r1: 1, c1: 1 }, 'keep')), 2), ['| x\\|y | < |']);
});

test('merge marks that cannot be drawn stay ordinary text', () => {
  eq(regions('| A | B |\n| - | - |\n| ^ | x |\n| < | y |'), []);
  eq(regions('| A | B | C |\n| - | - | - |\n| a | < | c |\n| d | ^ | f |'), []);
  eq(regions('| A | < | C |\n| - | - | - |\n| a | b | c |'), [{ r0: 0, c0: 0, r1: 0, c1: 1 }]);
});

test('what can be merged', () => {
  const plan = (md: string, ...cells: [number, number][]) => { const p = planMerge(first(md), cells); return p && [p.canMerge, p.reason, p.canUnmerge, p.hasOther]; };
  eq(plan(BASE, [1, 0], [1, 1]), [true, null, false, true]);
  eq(plan('| A | B |\n| - | - |\n| x |  |', [1, 0], [1, 1]), [true, null, false, false], 'nothing would be lost: no question asked');
  eq(plan(BASE, [1, 0], [1, 1], [2, 0]), [false, 'mergeNotRect', false, true]);
  eq(plan(BASE, [0, 0], [1, 0]), [false, 'mergeHeader', false, true]);
  eq(plan(MERGED, [1, 0]), [false, null, true, false], 'one merged cell can only be split');
  eq(plan(MERGED, [1, 0], [1, 2], [2, 2])?.[0], true, 'covered cells do not have to be selected');
});

const FRUIT = '| 名称 | 数量 | 日期 |\n| --- | --- | --- |\n| 香蕉 | 1,200 | 2024/3/5 |\n| 苹果 | 30 | 2023-12-01 |\n|  |  |  |\n| 橙子 | -5 | 2024年1月2日 |\n| apple | 7.5 | |';

test('sorting', () => {
  eq(firstCells(edit(FRUIT, sortRows(1, 'asc'))), ['橙子', 'apple', '苹果', '香蕉', ''], 'by value, empty last');
  eq(sortOrder(first(FRUIT), 1, 'asc'), [3, 4, 1, 0, 2]);
  eq(firstCells(edit(FRUIT, sortRows(1, 'desc'))), ['香蕉', '苹果', 'apple', '橙子', ''], 'empty last in both directions');
  eq(firstCells(edit(FRUIT, sortRows(2, 'asc'))), ['苹果', '橙子', '香蕉', '', 'apple'], 'mixed date formats');
  eq(firstCells(edit(FRUIT, sortRows(0, 'asc'))), ['橙子', '苹果', '香蕉', 'apple', ''], 'Chinese by pinyin, then Latin');
  eq([hasVerticalMerge(first(MERGED)), hasVerticalMerge(first(BASE))], [true, false]);
});

test('rows keep every character when they move, even cells beyond the header', () => {
  const md = '| a | b |\n|---|---|\n|  2  | $|x|$ | left over |\n| 1|y|';
  eq(edit(md, sortRows(0, 'asc')), '| a | b |\n|---|---|\n| 1|y|\n|  2  | $|x|$ | left over |');
  eq(lines(edit(md, insertBlankRows(1, 1)), 2, 3), ['|  2  | $|x|$ | left over |']);
  eq(lines(edit(md, mergeCells({ r0: 1, c0: 0, r1: 1, c1: 1 }, 'keep')), 2, 3), ['| 2 | < |x|$ | left over |']);
  ok(edit(md, transposeTable).includes('left over'));
});

test('inserting and duplicating rows', () => {
  eq(lines(edit(MERGED, insertBlankRows(1, 2)), 2), ['| a1 | < | c1 |', '| ^ | ^ | c2 |', '|  |  |  |', '|  |  |  |', '| a3 | b3 | c3 |'], 'never splits a merge');
  eq(lines(edit(MERGED, duplicateRows([2])), 4, 5), ['|  |  | c2 |'], 'the copy does not join the merge above');
  eq(lines(edit(BASE, duplicateRows([1, 3])), 2), ['| a1 | b1 | c1 |', '| a2 | b2 | c2 |', '| a3 | b3 | c3 |', '| a1 | b1 | c1 |', '| a3 | b3 | c3 |']);
});

test('transposing', () => {
  eq(edit('| a | b | c |\n|-|-|-|\n| 1 |', transposeTable), '| a | 1 |\n| --- | --- |\n| b |  |\n| c |  |', 'short rows');
  eq(edit(edit(BASE, transposeTable), transposeTable), BASE, 'twice gives the original');
  eq(lines(edit('| a | b | c |\n|-|-|-|\n| 1 | 2 | < |', transposeTable), 2), ['| b | 2 |', '| c | ^ |'], 'merge marks turn with the table');
  eq(lines(edit('| a | b |\n|-|-|\n| 1 | < |', transposeTable), 2), ['| b |  |'], 'but nothing can merge into the header');
});

test('an edit finds its table again after the note changed', () => {
  const ref = parseTables(BASE)[0];
  eq(editTableIn('text\n\n' + BASE, ref, (l) => [...l])?.table.start, 2);
  eq(editTableIn('no table here', ref, (l) => [...l]), null);
});

test('only the changed lines are replaced in the editor', () => {
  const old = ['h', 's', 'a', 'b', 'c'];
  const apply = (next: string[]) => {
    const c = minimalChange(old, next, 5);
    if (!c) return old.join('\n');
    const at = (p: { line: number; ch: number }) => old.slice(0, p.line - 5).join('\n').length + (p.line > 5 ? 1 : 0) + p.ch;
    const s = old.join('\n');
    return s.slice(0, at(c.from)) + c.text + s.slice(at(c.to));
  };
  for (const next of [['h', 'S', 'a', 'b', 'c'], ['h', 's', 'a', 'n', 'm', 'b', 'c'], ['h', 's', 'a', 'b', 'c', 'n'], ['h', 's', 'c', 'b', 'a'], ['h', 's', 'c'], old, ['1', '2'], ['h', 's', 'a', 'a', 'b', 'c']]) {
    eq(apply(next), next.join('\n'));
  }
  eq(minimalChange(old, ['h', 'S', 'a', 'b', 'c'], 5), { from: { line: 6, ch: 0 }, to: { line: 6, ch: 1 }, text: 'S' });
  eq(minimalChange(old, old, 5), null);
});
