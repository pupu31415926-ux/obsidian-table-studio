// Row / column settings follow their rows, list tables keep their indentation, exports keep every character.
const Module = require('module'); const o = Module._load;
Module._load = function (r, ...a) { if (r === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, Notice: class {}, Menu: class {}, TFile: class {}, MarkdownView: class {} }; return o.call(this, r, ...a); };
const m = require(process.argv[2]).__test;
let fails = 0;
const eq = (a, b, msg) => { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) { fails++; console.log('FAIL', msg, '\n  got ', A, '\n  want', B); } else console.log('PASS', msg); };
const edit = (md, tf) => m.applyTableEdit(md, m.parseTables(md)[0], tf).newText;

// --- tables inside lists and quotes keep their place when rewritten
const li = '- item\n\n  | a | b |\n  | --- | --- |\n  | 2 | y |\n  | 1 | x |\n';
eq(edit(li, m.alignTransform([1], 'center')), li.replace('| --- | --- |', '| --- | :---: |'), 'list: aligning a column keeps the indentation');
eq(edit(li, m.sortTransform(0, 'asc')), '- item\n\n  | a | b |\n  | --- | --- |\n  | 1 | x |\n  | 2 | y |\n', 'list: sorting keeps the indentation of every row');
eq(edit(li, m.insertRowsTransform(1, [['', '']])).split('\n')[5], '  |  |  |', 'list: inserted rows are indented too');
eq(edit('- a\n\n\t| a | b |\n\t|---|---|\n\t| 1 | 2 |\n', m.transposeTransform).split('\n').slice(2, 5), ['\t| a | 1 |', '\t| --- | --- |', '\t| b | 2 |'], 'list: tabs work as well');
eq(edit('> - q\n>\n>   | a | b |\n>   |---|---|\n>   | 1 | 2 |\n', m.alignTransform([0], 'right')).split('\n').slice(2, 5), ['>   | a | b |', '>   | ---: | --- |', '>   | 1 | 2 |'], 'list inside a quote: both prefixes kept');

// --- code fences
const T = '\n| a | b |\n|---|---|\n| 1 | 2 |\n';
eq(m.parseTables('```inline``` text' + '\n' + T).length, 1, '```code``` on one line does not hide the tables below it');
eq(m.parseTables('> ```\n> open' + '\n' + T).length, 1, 'a code block in a quote ends with the quote');
eq(m.parseTables('```js\n' + T + '\n```\n' + T).length, 1, 'tables in real code blocks are still ignored');
eq(m.parseTables('~~~ a`b\n' + T + '\n~~~\n').length, 0, '~~~ blocks may have backticks after them');
eq(m.parseTables('```\n> ```\n' + T + '\n```\n').length, 0, 'a quoted ``` inside a code block does not end it');

// --- plain text for export and sorting
const p = (s) => m.cellPlain(s);
eq([p('3 < 5 and 7 > 2'), p('<b>x</b> y'), p('<https://a.b/c>')], ['3 < 5 and 7 > 2', 'x y', 'https://a.b/c'], 'comparisons survive, HTML tags are removed, autolinks keep the address');
eq([p('\\$100'), p('\\*a\\*'), p('`a__b__` \\`')], ['$100', '*a*', 'a__b__ `'], 'escaped characters lose the backslash, code is kept as written');
eq([p('$a_1^{**}$ **b**'), p('*i* _j_ snake_case_x 2 * 3'), p('a == b, ==hi==')], ['$a_1^{**}$ b', 'i j snake_case_x 2 * 3', 'a == b, hi'], 'formulas kept, only real formatting marks removed');
eq([p('[w](https://e.org/a_(b))'), p('![[img.png|100]]'), p('[[a|别名]]')], ['w', 'img.png', '别名'], 'links with brackets, image sizes, aliases');
eq(m.toLaTeX(m.tableGrid(m.parseTables('| p | q |\n|---|---|\n| \\$5-a\\$ | $x_1$ 50% |\n')[0], { markDollar: true }), [], null).split('\n')[7], '    \\$5-a\\$ & $x_1$ 50\\% \\\\', 'LaTeX: \\$ stays a dollar sign, formulas stay formulas');
eq(m.toLaTeX([['h'], ['$5 and $6']], [], null).split('\n')[7], '    \\$5 and \\$6 \\\\', 'LaTeX: two prices in one cell are not a formula');
eq(['100 元', '1 200 €', '−5', '₩3,000', '$-7', '12 kg'].map((x) => { const n = m.parseNumber(x); return n && n.n; }), [100, 1200, -5, 3000, -7, null], 'numbers: trailing currency, minus sign, won');
eq([m.diagParts('Qty \\(pcs)'), m.diagParts('**项目**/月份')], [{ a: 'Qty', b: '(pcs)' }, { a: '项目', b: '月份' }], 'diagonal header still splits on a backslash');

// --- which row became which
eq(m.matchRows(['#', 'a', 'b', 'c'], ['#', 'a', 'c']), [0, 1, null, 2], 'row deleted');
eq(m.matchRows(['#', 'a', 'b'], ['#', 'n', 'a', 'b']), [0, 2, 3], 'row inserted');
eq(m.matchRows(['#', '|', '|', '|'], ['#', 'x|', '|', '|']), [0, 1, 2, 3], 'typing into the first of several empty rows');
eq(m.matchRows(['#', '|', '|', '|'], ['#', 'x|', '|', 'y|']), [0, 1, 2, 3], 'filling two empty rows at once');
eq(m.matchRows(['#', 'a', 'b', 'a', 'c'], ['#', 'c', 'a', 'a', 'b']), [0, 2, 4, 3, 1], 'sorting (with equal rows) follows the content');
eq(m.matchRows(['#', 'a', 'b', 'c', 'd'], ['#', 'n', 'a', 'B!', 'c', 'd']), [0, 2, 3, 4, 5], 'one row edited and one inserted in the same step');

// --- records follow, deleted rows come back with Ctrl+Z
const rec = () => ({ rowColors: [{ k: 'b', i: 2, v: 'red', s: 1 }], cellAlign: [{ k: 'a', i: 1, c: 'x', ci: 0, v: 'right', s: 2 }] });
let e = rec();
m.reanchorRows(e, ['#header', 'a', 'b', 'c'], ['#header', 'a', 'c']);
eq([m.rowRecordFor(e.rowColors, ['#header', 'a', 'c'], 2), e.cellAlign[0].i], [null, 1], 'deleting a colored row does not color the next one');
m.reanchorRows(e, ['#header', 'a', 'c'], ['#header', 'a', 'b', 'c']);
eq([e.rowColors[0].k, e.rowColors[0].i, e.rowColors[0].v], ['b', 2, 'red'], 'bringing the row back brings its color back');
e = rec();
m.reanchorRows(e, ['#header', 'a', 'b'], ['#header', 'a', 'edited']);
m.reanchorRows(e, ['#header', 'a', 'edited'], ['#header', 'new', 'a', 'edited']);
eq([e.rowColors[0].k, e.rowColors[0].i, e.cellAlign[0].i], ['edited', 3, 2], 'edit a colored row, then insert above it');
eq(m.reanchorRows(e, ['#header', 'new', 'a', 'edited'], ['#header', 'new', 'a', 'edited']), false, 'nothing changed: nothing to save');
e = { cellColors: [{ k: 'r', i: 1, c: 'b', ci: 1, v: 'red', s: 1 }, { k: 'r', i: 1, c: 'c', ci: 2, v: 'blue', s: 2 }] };
m.reanchorCols(e, ['a', 'b', 'c'], ['a', 'c']);
eq(['a', 'c'].map((_, j) => { const x = m.cellRecordFor(e.cellColors, ['#header', 'r'], ['a', 'c'], 1, j); return x && x.v; }), [null, 'blue'], 'deleting a column does not move its cell colors to the next column');
m.reanchorCols(e, ['a', 'c'], ['c', 'a']);
eq(m.cellRecordFor(e.cellColors, ['#header', 'r'], ['c', 'a'], 1, 0).v, 'blue', 'moving a column moves its cell colors');

eq(m.mapWidths(['a', 'b'], [10, 20], ['b', 'b\u00011']), [10, 20], 'a header that for a moment equals another one keeps its own column settings');
eq(m.remapNameKeyed({ a: 'red', b: 'blue' }, ['a', 'b'], ['b', 'b\u00011']), { b: 'red', 'b\u00011': 'blue' }, 'same for colors');

// --- the fast lookup gives exactly the same answers as the simple one
{
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  let bad = 0;
  for (let round = 0; round < 300; round++) {
    const keys = ['#header']; for (let i = 0; i < 6; i++) keys.push('k' + rnd(9) + '-' + i % (1 + rnd(3)));
    const uniq = Array.from(new Set(keys)); const names = ['x', 'y', 'z'];
    const list = []; for (let i = 0; i < rnd(8); i++) list.push({ k: 'k' + rnd(9) + '-' + rnd(3), i: rnd(8) - 1, c: ['x', 'y', 'z', 'gone'][rnd(4)], ci: rnd(4) - 1, v: 'v' + i });
    const ri = m.rowRecordIndex(list, uniq), ci = m.cellRecordIndex(list, uniq, names);
    for (let i = 0; i < uniq.length + 1; i++) {
      if (ri(i) !== m.rowRecordFor(list, uniq, i)) bad++;
      for (let j = 0; i < uniq.length && j < 3; j++) if (ci(i, j) !== m.cellRecordFor(list, uniq, names, i, j)) bad++;
    }
  }
  eq(bad, 0, 'indexed lookup matches the one-by-one lookup in 300 random tables');
}

// --- only changed lines are replaced in the editor
{
  const apply = (oldL, x) => { if (!x) return oldL.join('\n'); const before = oldL.slice(0, x.from.line - 5).concat(oldL[x.from.line - 5].slice(0, x.from.ch)).join('\n'); const after = [oldL[x.to.line - 5].slice(x.to.ch)].concat(oldL.slice(x.to.line - 4)).join('\n'); return before + x.text + after; };
  const A = ['h', 's', 'a', 'b', 'c'];
  const cases = { align: ['h', 'S', 'a', 'b', 'c'], insert: ['h', 's', 'a', 'n', 'm', 'b', 'c'], append: ['h', 's', 'a', 'b', 'c', 'n'], sort: ['h', 's', 'c', 'b', 'a'], remove: ['h', 's', 'c'], same: A.slice(), all: ['1', '2'], duplicate: ['h', 's', 'a', 'a', 'b', 'c'] };
  eq(Object.keys(cases).filter((k) => apply(A, m.minimalEdit(A, cases[k], 5)) !== cases[k].join('\n')), [], 'minimal edits give the same text as replacing the whole table');
  eq(m.minimalEdit(A, cases.align, 5), { from: { line: 6, ch: 0 }, to: { line: 6, ch: 1 }, text: 'S' }, 'aligning a column touches only the separator line');
}
console.log(fails ? fails + ' FAILED' : 'follow/export unit tests passed');
process.exit(fails ? 1 : 0);
