const Module = require('module');
const orig = Module._load;
Module._load = function (req, ...a) { if (req === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {} }; return orig.call(this, req, ...a); };
const T = require(process.argv[2]).__test;
const assert = require('assert');

const md = `---
title: x
---
# Hi
| Name | Age | Note |
| --- | :-: | --- |
| a | 1 | [[link\\|alias]] |
| b | 2 | x |

\`\`\`
| not | table |
| --- | --- |
\`\`\`

> [!note]
> | A | B |
> |---|---|
> | 1 | 2 |

| Name | Age | Note |
|---|---|---|
| dup | 3 | y |
`;
const ts = T.parseTables(md);
assert.strictEqual(ts.length, 3, 'three tables');
assert.deepStrictEqual(ts[0].header, ['Name', 'Age', 'Note']);
assert.strictEqual(ts[0].start, 4); assert.strictEqual(ts[0].end, 7);
assert.deepStrictEqual(ts[1].header, ['A', 'B']);
assert.strictEqual(ts[2].occ, 1); assert.strictEqual(ts[0].occ, 0);
assert.deepStrictEqual(T.splitRow('| a | [[x\\|y]] | c |'), ['a', '[[x|y]]', 'c']);
assert.strictEqual(T.looseText(T.mdToPlain('[[note|别名]]')), '别名');
assert.deepStrictEqual(T.mapWidths(['a','b','c'], [10,20,30], ['a','x','b','c']), [10, null, 20, 30]);
assert.deepStrictEqual(T.mapWidths(['a','b','c'], [10,20,30], ['c','a','b']), [30, 10, 20]);
assert.deepStrictEqual(T.mapWidths(['a','b'], [10,20], ['a','renamed']), [10, 20]);

// store behaviour
let saves = 0;
const plugin = { data: { tables: {} }, requestSave() { saves++; } };
const S = new T.WidthStore(plugin); S.upsert = (p,t,ts,w)=>S.patch(p,t,ts,{widths:w});
S.upsert('f.md', ts[0], ts, [100, 50, 200]);
assert.ok(S.find('f.md', ts[0], ts));
assert.strictEqual(S.find('f.md', ts[2], ts), null, 'duplicate header table is separate');
// rename a header -> should still match via orphan fallback
const md2 = md.replace('| Name | Age | Note |\n| --- |', '| Name | Years | Note |\n| --- |');
const ts2 = T.parseTables(md2);
const e = S.find('f.md', ts2[0], ts2);
assert.ok(e, 'renamed header still found'); assert.deepStrictEqual(S.widthsFor(e, ts2[0]), [100, 50, 200]);
// insert unrelated table above with same column count -> must not steal widths
const md3 = '| x | y | z |\n|-|-|-|\n|1|2|3|\n\n' + md2;
const ts3 = T.parseTables(md3);
assert.strictEqual(S.find('f.md', ts3[0], ts3), null, 'new table above does not inherit');
assert.ok(S.find('f.md', ts3[1], ts3), 'original still found');
// add a column
const md4 = md2.replace('| Name | Years | Note |\n| --- | :-: | --- |', '| Name | Years | Extra | Note |\n| --- | :-: | --- | --- |');
const ts4 = T.parseTables(md4);
const e4 = S.find('f.md', ts4[0], ts4);
assert.deepStrictEqual(S.widthsFor(e4, ts4[0]), [100, 50, null, 200]);
console.log('unit tests passed');
// duplicates: both dup tables sized separately, then a table inserted above -> each keeps its own widths
{
  const plugin = { data: { tables: {} }, requestSave() {} };
  const S = new T.WidthStore(plugin); S.upsert = (p,t,ts,w)=>S.patch(p,t,ts,{widths:w});
  const d = '| a | b |\n|-|-|\n|1|2|\n\n| a | b |\n|-|-|\n|3|4|\n';
  let t = T.parseTables(d);
  S.upsert('d.md', t[0], t, [111, 112]); S.upsert('d.md', t[1], t, [221, 222]);
  t = T.parseTables('| q |\n|-|\n|z|\n\n' + d);
  assert.deepStrictEqual(S.find('d.md', t[1], t).widths, [111, 112]);
  assert.deepStrictEqual(S.find('d.md', t[2], t).widths, [221, 222]);
  assert.strictEqual(S.find('d.md', t[0], t), null);
  console.log('duplicate-table tests passed');
}
