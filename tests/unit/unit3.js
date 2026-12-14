const Module = require('module'); const o = Module._load;
Module._load = function (r, ...a) { if (r === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {} }; return o.call(this, r, ...a); };
const T = require(process.argv[2]).__test; const assert = require('assert');
const md = '| 参数 | 公式 | 备注 |\n| :-- | :-: | --: |\n| 半径_r | $r_1 = 2$ | **重要**, 见 "说明" |\n| 链接 | [[a\\|别名]] | 50% & #1<br>第二行 |\n';
const tb = T.parseTables(md)[0];
assert.deepStrictEqual(tb.aligns, ['left', 'center', 'right']);
const g = T.tableGrid(tb);
assert.deepStrictEqual(g[1], ['半径_r', '$r_1 = 2$', '重要, 见 "说明"']);
assert.deepStrictEqual(g[2], ['链接', '别名', '50% & #1\n第二行']);
const csv = T.toCSV(g).split('\n');
assert.strictEqual(csv[1], '半径_r,$r_1 = 2$,"重要, 见 ""说明"""');
assert.ok(T.toTSV(g).split('\n')[2] === '链接\t别名\t50% & #1 第二行');
const html = T.toHTML(g, tb.aligns);
assert.ok(html.startsWith('<table><thead><tr><th style="text-align: left">参数</th><th style="text-align: center">'));
assert.ok(html.includes('50% &amp; #1<br>第二行'));
const tex = T.toLaTeX(g, tb.aligns);
assert.ok(tex.includes('\\begin{tabular}{lcr}') && tex.includes('\\toprule') && tex.includes('\\bottomrule'));
assert.ok(tex.includes('半径\\_r & $r_1 = 2$ & 重要, 见 "说明" \\\\'), 'math kept, underscore escaped');
assert.ok(tex.includes('50\\% \\& \\#1 第二行'));
// name-keyed remap after header rename
assert.deepStrictEqual(T.remapNameKeyed({ b: 'red', c: false }, ['a', 'b', 'c'], ['a', 'b2', 'c']), { b2: 'red', c: false });
assert.deepStrictEqual(T.remapNameKeyed({ c: 'blue' }, ['a', 'b', 'c'], ['c', 'a', 'b']), { c: 'blue' });
// language mapping
const m = T.mapLang;
assert.deepStrictEqual(['zh', 'zh-TW', 'zh-HK', 'ja', 'ko', 'de', 'fr', 'es', 'pt', 'pt-BR', 'ru', 'it', ''].map(m),
  ['zh', 'zh-TW', 'zh-TW', 'ja', 'ko', 'de', 'fr', 'es', 'pt-BR', 'pt-BR', 'ru', 'en', 'en']);
console.log('export/lang tests passed');
