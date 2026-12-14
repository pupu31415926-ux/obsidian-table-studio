const Module = require('module'); const o = Module._load;
Module._load = function (r, ...a) { if (r === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, Notice: class {}, Menu: class {}, TFile: class {}, MarkdownView: class {} }; return o.call(this, r, ...a); };
const m = require(process.argv[2]).__test;
let fails = 0;
const eq = (a, b, msg) => { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) { fails++; console.log('FAIL', msg, '\n  got ', A, '\n  want', B); } else console.log('PASS', msg); };
const edit = (md, tf) => m.applyTableEdit(md, m.parseTables(md)[0], tf).newText;
const regions = (md) => m.mergeModel(m.rawGrid(m.parseTables(md)[0])).regions;

// --- parsing
eq(regions('| A | B |\n| - | - |\n| ^ | x |\n| < | y |'), [], '^ into the header row and < in the first column stay literal');
eq(regions('| A | B | C |\n| - | - | - |\n| a | < | c |\n| d | ^ | f |'), [], 'non-rectangular group (owner a, cells (1,1),(2,1)) is ignored');
eq(regions('| A | < | C |\n| - | - | - |\n| a | b | c |'), [{ r0: 0, c0: 0, r1: 0, c1: 1 }], 'header cells can merge horizontally');

// --- merge / unmerge
const base = '| A | B | C |\n| --- | --- | --- |\n| a1 | b1 | c1 |\n| a2 | b2 | c2 |\n| a3 | b3 | c3 |';
eq(edit(base, m.mergeTransform({ r0: 1, c0: 0, r1: 2, c1: 1 }, 'keep')).split('\n').slice(2),
  ['| a1 | < | c1 |', '| ^ | ^ | c2 |', '| a3 | b3 | c3 |'], 'merge 2x2 keeping top-left: first row <, rows below ^');
eq(edit(base, m.mergeTransform({ r0: 1, c0: 0, r1: 2, c1: 1 }, 'join')).split('\n')[2], '| a1 b1 a2 b2 | < | c1 |', 'merge joining content in reading order');
const merged = edit(base, m.mergeTransform({ r0: 1, c0: 0, r1: 2, c1: 1 }, 'keep'));
eq(regions(merged), [{ r0: 1, c0: 0, r1: 2, c1: 1 }], 'merged text parses back to the same region');
eq(edit(merged, m.unmergeTransform({ r0: 2, c0: 1, r1: 2, c1: 1 })).split('\n').slice(2), ['| a1 |  | c1 |', '|  |  | c2 |', '| a3 | b3 | c3 |'], 'unmerge from any cell of the region clears covered cells');
const grown = m.growRect(m.mergeModel(m.rawGrid(m.parseTables(merged)[0])), { r0: 2, c0: 1, r1: 3, c1: 2 });
eq(grown, { r0: 1, c0: 0, r1: 3, c1: 2 }, 'selection touching a merged region grows to include all of it');
eq(edit(merged, m.mergeTransform(grown, 'keep')).split('\n').slice(2), ['| a1 | < | < |', '| ^ | ^ | ^ |', '| ^ | ^ | ^ |'], 'merging over an existing merge absorbs it');
eq(edit('| A | B |\n| - | - |\n| x\\|y | z |', m.mergeTransform({ r0: 1, c0: 0, r1: 1, c1: 1 }, 'keep')).split('\n')[2], '| x\\|y | < |', 'escaped pipes survive a merge');

// --- sort
const sm = '| 名称 | 数量 | 日期 |\n| --- | --- | --- |\n| 香蕉 | 1,200 | 2024/3/5 |\n| 苹果 | 30 | 2023-12-01 |\n|  |  |  |\n| 橙子 | -5 | 2024年1月2日 |\n| apple | 7.5 | |';
const order = [];
eq(edit(sm, m.sortTransform(1, 'asc', order)).split('\n').slice(2).map((l) => l.split('|')[1].trim()), ['橙子', 'apple', '苹果', '香蕉', ''], 'numbers sort by value (thousands separators, negatives), empty last');
eq(order, [3, 4, 1, 0, 2], 'sort reports the new order');
eq(edit(sm, m.sortTransform(1, 'desc')).split('\n').slice(2).map((l) => l.split('|')[1].trim()), ['香蕉', '苹果', 'apple', '橙子', ''], 'descending keeps empty rows last');
eq(edit(sm, m.sortTransform(2, 'asc')).split('\n').slice(2).map((l) => l.split('|')[1].trim()), ['苹果', '橙子', '香蕉', '', 'apple'], 'dates in mixed formats sort chronologically');
eq(edit(sm, m.sortTransform(0, 'asc')).split('\n').slice(2).map((l) => l.split('|')[1].trim()), ['橙子', '苹果', '香蕉', 'apple', ''], 'Chinese sorts by pinyin (cheng < ping < xiang), then Latin');
eq(m.hasVerticalMerge(m.parseTables(merged)[0]), true, 'detects vertical merges (sorting refused)');

// --- insert / duplicate rows
const info = {};
const ins = edit(merged, m.insertRowsTransform(1, [['', '', ''], ['', '', '']], info));
eq([info.at, ins.split('\n').slice(2)], [2, ['| a1 | < | c1 |', '| ^ | ^ | c2 |', '|  |  |  |', '|  |  |  |', '| a3 | b3 | c3 |']], 'inserting inside a vertical merge moves below it instead of splitting it');
eq(edit(merged, m.insertRowsTransform(2, [['^', '^', 'c2']])).split('\n')[4], '|  |  | c2 |', 'a duplicated row starting with ^ does not join the row above');
eq(m.insertRowMap(4, 2, [1, -1]), [0, 1, 2, 1, -1, 3], 'row map after insertion');

// --- settings migration
const oldT = m.parseTables(base)[0];
const newText = edit(base, m.mergeTransform({ r0: 1, c0: 0, r1: 1, c1: 1 }, 'keep'));
const newT = m.parseTables(newText)[0];
const e = { sig: oldT.sig, names: oldT.names, rowColors: [{ k: m.tableRowKeys(oldT)[1], i: 1, v: 'red', s: 1 }],
  cellColors: [{ k: m.tableRowKeys(oldT)[1], i: 1, c: 'a', ci: 0, v: 'blue', s: 2 }], colWrap: { b: false } };
m.migrateEntry(e, oldT, newT, m.identityRows(newT));
eq(m.rowRecordFor(e.rowColors, m.tableRowKeys(newT), 1).v, 'red', 'row color follows the row after its text changes');
eq(m.cellRecordFor(e.cellColors, m.tableRowKeys(newT), m.colKeys(newT), 1, 0).v, 'blue', 'cell color follows too');
const hdr = edit(base, m.mergeTransform({ r0: 0, c0: 1, r1: 0, c1: 2 }, 'keep'));
const hT = m.parseTables(hdr)[0];
const e2 = { colWrap: { b: false, c: true }, colColors: { c: { v: 'green', s: 3 } } };
m.migrateEntry(e2, oldT, hT, m.identityRows(hT));
eq([e2.colWrap, e2.colColors, e2.names], [{ b: false, '<': true }, { '<': { v: 'green', s: 3 } }, ['a', 'b', '<']], 'merging header cells keeps per-column settings by position');
const dupT = m.parseTables(edit(base, m.insertRowsTransform(1, [['a1', 'b1', 'c1']])))[0];
const e3 = { rowColors: [{ k: m.tableRowKeys(oldT)[1], i: 1, v: 'red', s: 1 }] };
m.migrateEntry(e3, oldT, dupT, m.insertRowMap(4, 1, [1]));
eq(e3.rowColors.map((x) => x.i), [1, 2], 'duplicating a row copies its color to the copy');

// --- stats / numbers / diagonal / cursor helpers
const st = m.statsOf(['10', '20.5', '', 'abc', '1,000', '-0.5']);
eq([st.count, st.nums, st.sum, st.min, st.max], [5, 4, 1030, -0.5, 1000], 'stats: count non-empty, numbers only for sum/min/max');
eq(m.fmtNum(m.statsOf(['10%', '20%']).sum, true), '30%', 'percent cells sum as percent');
eq([m.parseNumber('¥1,234.5').n, m.parseNumber('１２３').n, m.parseNumber('12abc')], [1234.5, 123, null], 'number parsing (currency, full-width, rejects mixed text)');
eq([m.diagParts('项目/月份'), m.diagParts('Item \\ Month'), m.diagParts('标题')], [{ a: '项目', b: '月份' }, { a: 'Item', b: 'Month' }, { a: '', b: '标题' }], 'diagonal header splits on / or \\');
eq([m.cellIndexAt('| a | b\\|c | d |', 8), m.cellIndexAt('> | a | b |', 7), m.cellIndexAt('a | b', 4)], [1, 1, 1], 'cursor → cell index (escaped pipes, quotes, no leading pipe)');
eq([m.cellStartCh('| a | b\\|c | d |', 2), m.cellStartCh('> | a | b |', 1)], [13, 8], 'cell index → cursor position');
console.log(fails ? fails + ' FAILED' : 'merge/sort/rows unit tests passed');
process.exit(fails ? 1 : 0);
