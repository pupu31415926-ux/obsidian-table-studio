const Module = require('module'); const o = Module._load;
Module._load = function (r, ...a) { if (r === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {} }; return o.call(this, r, ...a); };
const T = require(process.argv[2]).__test; const assert = require('assert');
const md = 'intro\n\n| 参数 | 符号 | 值 |\n| --- | :-: | --- |\n| 半径 | r | 120 |\n| 链接 | [[a\\|b]] | 2 |\n\ntail';
// column align
let res = T.applyTableEdit(md, T.parseTables(md)[0], T.alignTransform([0, 2], 'right'));
assert.strictEqual(res.newText.split('\n')[3], '| ---: | :-: | ---: |');
assert.ok(res.newText.includes('| 链接 | [[a\\|b]] | 2 |'), 'other rows untouched');
// transpose
res = T.applyTableEdit(md, T.parseTables(md)[0], T.transposeTransform);
const lines = res.newText.split('\n');
assert.deepStrictEqual(lines.slice(2, 6), ['| 参数 | 半径 | 链接 |', '| --- | --- | --- |', '| 符号 | r | [[a\\|b]] |', '| 值 | 120 | 2 |']);
assert.strictEqual(lines[6], '', 'blank line after table kept'); assert.strictEqual(lines[7], 'tail');
// transpose twice = original content (alignment reset)
const back = T.applyTableEdit(res.newText, T.parseTables(res.newText)[0], T.transposeTransform).newText;
assert.deepStrictEqual(T.parseTables(back)[0].rows, T.parseTables(md)[0].rows);
// callout prefix + CRLF
const co = '> [!note]\r\n> | a | b |\r\n> |---|---|\r\n> | 1 | 2 |\r\n';
res = T.applyTableEdit(co, T.parseTables(co)[0], T.transposeTransform);
assert.strictEqual(res.newText, '> [!note]\r\n> | a | 1 |\r\n> | --- | --- |\r\n> | b | 2 |\r\n');
// ragged rows padded
const rg = '| a | b | c |\n|-|-|-|\n| 1 |\n';
res = T.applyTableEdit(rg, T.parseTables(rg)[0], T.transposeTransform);
assert.deepStrictEqual(res.newText.split('\n').slice(0, 4), ['| a | 1 |', '| --- | --- |', '| b |  |', '| c |  |']);
// row alignment lookup by content, survives inserting a row above
const t0 = T.parseTables(md)[0];
const keys0 = T.tableRowKeys(t0);
const entry = { rowAlign: [{ k: keys0[2], i: 2, a: 'center' }] };
const md2 = md.replace('| 半径 | r | 120 |', '| 新行 | x | 0 |\n| 半径 | r | 120 |');
const keys2 = T.tableRowKeys(T.parseTables(md2)[0]);
assert.strictEqual(T.rowAlignFor(entry, keys2, 3), 'center'); assert.strictEqual(T.rowAlignFor(entry, keys2, 2), null);
// store: patch non-width fields, empty entries removed
const plugin = { data: { tables: {} }, requestSave() {} }; const S = new T.WidthStore(plugin);
const tabs = T.parseTables(md);
S.patch('n.md', tabs[0], tabs, { headerCol: true });
assert.strictEqual(S.widthsFor(S.find('n.md', tabs[0], tabs), tabs[0]), null, 'no widths');
S.patch('n.md', tabs[0], tabs, { headerCol: undefined });
assert.deepStrictEqual(plugin.data.tables, {}, 'empty entry removed');
console.log('transform/store tests passed');
