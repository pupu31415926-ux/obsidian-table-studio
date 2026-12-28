import { test } from 'node:test';
import { ok } from 'node:assert/strict';
import { insertBlankRows, duplicateRows, mergeCells } from '../../src/markdown/edit';
import { cellLookup, identityOf, rowLookup, latest, type CellRecord, type EntryFields, type RowRecord, type TableEntry } from '../../src/store/entry';
import { mapWidths, matchLines, migrateEntry, nameSimilarity, reanchorColumns, reanchorRows } from '../../src/store/follow';
import { bareKey, bareRowKeys, colKeysOf, rowKeysOf, uniqueKeys, upgradeKey } from '../../src/store/keys';
import { edit, eq, first } from './helpers';

test('which row became which', () => {
  eq(matchLines(['#', 'a', 'b', 'c'], ['#', 'a', 'c']), [0, 1, null, 2]);
  eq(matchLines(['#', 'a', 'b'], ['#', 'n', 'a', 'b']), [0, 2, 3]);
  eq(matchLines(['#', '|', '|', '|'], ['#', 'x|', '|', '|']), [0, 1, 2, 3], 'typing into the first of several empty rows');
  eq(matchLines(['#', '|', '|', '|'], ['#', 'x|', '|', 'y|']), [0, 1, 2, 3], 'filling two empty rows at once');
  eq(matchLines(['#', 'a', 'b', 'a', 'c'], ['#', 'c', 'a', 'a', 'b']), [0, 2, 4, 3, 1], 'sorting with equal rows');
  eq(matchLines(['#', 'a', 'b', 'c', 'd'], ['#', 'n', 'a', 'B!', 'c', 'd']), [0, 2, 3, 4, 5], 'one row edited and one inserted');
});

test('records follow their rows; undoing a deletion brings the color back', () => {
  const make = (): EntryFields => ({ rowColors: [{ k: 'b', i: 2, v: 'red', s: 1 }], cellAlign: [{ k: 'a', i: 1, c: 'x', ci: 0, v: 'right', s: 2 }] });
  let e = make();
  reanchorRows(e, ['#h', 'a', 'b', 'c'], ['#h', 'a', 'c']);
  eq(rowLookup(e.rowColors, ['#h', 'a', 'c'])(2), null, 'the next row is not colored');
  reanchorRows(e, ['#h', 'a', 'c'], ['#h', 'a', 'b', 'c']);
  eq(e.rowColors![0], { k: 'b', i: 2, v: 'red', s: 1 });
  e = make();
  reanchorRows(e, ['#h', 'a', 'b'], ['#h', 'a', 'edited']);
  reanchorRows(e, ['#h', 'a', 'edited'], ['#h', 'new', 'a', 'edited']);
  eq([e.rowColors![0].k, e.rowColors![0].i, e.cellAlign![0].i], ['edited', 3, 2]);
  eq(reanchorRows(e, ['#h', 'new', 'a', 'edited'], ['#h', 'new', 'a', 'edited']), false, 'nothing to save');
});

test('column settings follow renamed, moved, added and removed columns', () => {
  eq(mapWidths(['a', 'b', 'c'], [10, 20, 30], ['a', 'x', 'b', 'c']), [10, null, 20, 30]);
  eq(mapWidths(['a', 'b', 'c'], [10, 20, 30], ['c', 'a', 'b']), [30, 10, 20]);
  eq(mapWidths(['a', 'b'], [10, 20], ['a', 'renamed']), [10, 20]);
  eq(mapWidths(['a', 'b'], [10, 20], ['b', 'b']), [10, 20], 'a header that for a moment equals another one');
  const e: EntryFields = {
    colColors: { a: { v: 'red' }, b: { v: 'blue' } }, colViz: { b: 'bar' },
    cellColors: [{ k: 'r', i: 1, c: 'b', ci: 1, v: 'red', s: 1 }, { k: 'r', i: 1, c: 'c', ci: 2, v: 'blue', s: 2 }],
  };
  reanchorColumns(e, ['a', 'b', 'c'], ['a', 'c']);
  eq(e.colColors, { a: { v: 'red' } });
  eq(['a', 'c'].map((_, j) => cellLookup(e.cellColors, ['#h', 'r'], ['a', 'c'])(1, j)?.v ?? null), [null, 'blue']);
  reanchorColumns(e, ['a', 'c'], ['c', 'a']);
  eq(cellLookup(e.cellColors, ['#h', 'r'], ['c', 'a'])(1, 0)?.v, 'blue');
});

test('settings move with the rows the plugin itself moves', () => {
  const BASE = '| A | B | C |\n| --- | --- | --- |\n| a1 | b1 | c1 |\n| a2 | b2 | c2 |';
  const old = first(BASE);
  const entry = (f: EntryFields): TableEntry => ({ ...identityOf(old), ...f });
  const red: RowRecord = { k: rowKeysOf(old)[1], i: 1, v: 'red', s: 1 };

  const merged = first(edit(BASE, mergeCells({ r0: 1, c0: 0, r1: 1, c1: 1 }, 'keep')));
  const e = entry({ rowColors: [red], cellColors: [{ ...red, c: 'a', ci: 0, v: 'blue' }], colWrap: { b: false } });
  migrateEntry(e, old, merged, [0, 1, 2]);
  eq([rowLookup(e.rowColors, rowKeysOf(merged))(1)?.v, cellLookup(e.cellColors, rowKeysOf(merged), colKeysOf(merged))(1, 0)?.v], ['red', 'blue']);

  const header = first(edit(BASE, mergeCells({ r0: 0, c0: 1, r1: 0, c1: 2 }, 'keep')));
  const h = entry({ colWrap: { b: false, c: true }, colColors: { c: { v: 'green', s: 3 } }, cellColors: [{ ...red, c: 'c', ci: 2 }] });
  migrateEntry(h, old, header, [0, 1, 2]);
  eq([h.colWrap, h.colColors, h.names, h.cellColors![0].c], [{ b: false, '<': true }, { '<': { v: 'green', s: 3 } }, ['a', 'b', '<'], '<'], 'merging header cells renames a column: settings stay by position');

  const twice = first(edit(BASE, duplicateRows([1])));
  const d = entry({ rowColors: [red] });
  migrateEntry(d, old, twice, [0, 1, 1, 2]);
  eq(d.rowColors!.map((x) => x.i), [1, 2], 'a copied row keeps the color, like in Excel');

  const more = first(edit(BASE, insertBlankRows(0, 1)));
  const n = entry({ rowColors: [red] });
  migrateEntry(n, old, more, [0, -1, 1, 2]);
  eq(n.rowColors!.map((x) => x.i), [2]);
});

test('row keys: short rows as they are, long rows as a hash', () => {
  const long = 'x'.repeat(500);
  const t = first(`| a | b |\n|---|---|\n| short | 1 |\n| ${long} | 1 |\n| ${long} | 2 |\n| ${long} | 1 |`);
  const keys = rowKeysOf(t);
  ok(keys.every((k) => k.length < 64), 'data.json does not grow with the text of the table');
  eq(new Set(keys).size, keys.length, 'all different, equal rows are numbered');
  eq(bareRowKeys(t)[2], bareRowKeys(t)[4], 'equal rows have the same bare key');
  eq(upgradeKey(`${long}|1`), bareRowKeys(t)[2], 'keys written by 1.x still match');
  eq(upgradeKey(`${long}|1\u00012`), bareRowKeys(t)[2] + '\u00012');
  eq(upgradeKey(keys[2]), keys[2]);
  eq([bareKey('a\u00013'), bareKey('a'), uniqueKeys(['a', 'a', 'b', 'a'])], ['a', 'a', ['a', 'a\u00011', 'b', 'a\u00012']]);
});

test('indexed lookup gives the same answer as reading the list from the top', () => {
  let seed = 7;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const slow = (list: CellRecord[], rows: string[], cols: string[], i: number, j: number) => list.find((x) => x.k === rows[i] && x.c === cols[j])
    ?? list.find((x) => x.i === i && x.ci === j && !(rows.includes(x.k) && cols.includes(x.c))) ?? null;
  const slowRow = (list: RowRecord[], rows: string[], i: number) => list.find((x) => x.k === rows[i]) ?? list.find((x) => x.i === i && !rows.includes(x.k)) ?? null;
  for (let round = 0; round < 300; round++) {
    const rows = Array.from(new Set(['#h', ...Array.from({ length: 6 }, (_, i) => `k${rnd(9)}-${i % (1 + rnd(3))}`)]));
    const cols = ['x', 'y', 'z'];
    const list = Array.from({ length: rnd(8) }, (_, i): CellRecord => ({ k: `k${rnd(9)}-${rnd(3)}`, i: rnd(8) - 1, c: ['x', 'y', 'z', 'gone'][rnd(4)], ci: rnd(4) - 1, v: `v${i}` }));
    const row = rowLookup(list, rows);
    const cell = cellLookup(list, rows, cols);
    rows.forEach((_, i) => { eq(row(i), slowRow(list, rows, i)); cols.forEach((__, j) => eq(cell(i, j), slow(list, rows, cols, i, j))); });
  }
});

test('the setting made last wins; without numbers, cell > row > column', () => {
  eq(latest({ v: 'c', s: 3 }, { v: 'r', s: 2 }, { v: 'x', s: 1 }), 'c');
  eq(latest({ v: 'c' }, { v: 'r' }, { v: 'x' }), 'x');
  eq(latest(null, null, null), null);
  eq([nameSimilarity(['a', 'b'], ['a', 'x']), nameSimilarity(['a', 'a'], ['a'])], [0.5, 0.5]);
});
