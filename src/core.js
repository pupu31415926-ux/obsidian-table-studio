'use strict';

/*
 * Table Studio
 * 像 Notion 一样调整 Obsidian 的 Markdown 表格：
 *  - 拖动列边框调整列宽（双击适应内容），宽度按表格记住
 *  - 标题行 / 标题列高亮、表格样式（极简 / 三线表 / 斑马纹）
 *  - 行距与垂直对齐（只作用于调整过的表格）、冻结标题行 / 首列
 *  - 列 / 行 / 整表的文字对齐、行 / 列背景色、按列换行
 *  - 行列互换（转置）、复制为 CSV / TSV / HTML / LaTeX
 *  - 10 种界面语言
 *
 * 设计要点：
 *  - 列对齐和转置是标准 Markdown，直接改写源码；其余设置存在插件 data.json 里，不写进笔记。
 *  - 每个表格用「文件路径 + 表头内容 + 同表头出现次数」识别；改表头、增删 / 移动列时
 *    会按列名把设置对应过去。
 *  - 不往表格里插入 DOM 节点，只改 class / inline style / data 属性；
 *    按列的样式通过 data 属性里的列号 token 配合 CSS 选择器实现。
 *    指示线、⋯ 按钮、浮动工具条都是挂在 body 上的浮层。
 */

const obsidian = require('obsidian');
const { Plugin, PluginSettingTab, Setting, MarkdownView, Menu, Notice, TFile, setIcon } = obsidian;

const UNDO_LIMIT = 20;

/** 当前活动窗口的 document（笔记在新窗口打开时也对）。 */
function activeDocumentOf() {
  try { if (typeof activeDocument !== 'undefined' && activeDocument) return activeDocument; } catch (e) { /* ignore */ }
  return document;
}

/** 根据改动的字段给撤销提示选文字。 */
function undoLabelFor(fields) {
  const k = Object.keys(fields).filter((x) => x !== 'touched');
  const has = (re) => k.some((x) => re.test(x));
  if (has(/Color/)) return 'uColor';
  if (has(/Align/)) return 'uAlign';
  if (has(/Wrap/)) return 'uWrap';
  if (has(/^widths$/)) return 'uWidth';
  if (has(/^style$/)) return 'uStyle';
  if (has(/^density$/)) return 'uSpacing';
  if (has(/^header(Row|Col)$/)) return 'uHeader';
  if (has(/^freeze/)) return 'uFreeze';
  if (has(/^place$/)) return 'uPlace';
  if (has(/^breakout$/)) return 'uBreakout';
  if (has(/^diag$/)) return 'uDiag';
  return 'uTable';
}

const DEFAULT_SETTINGS = {
  language: 'auto',
  enableReading: true,
  enableLivePreview: true,
  minWidth: 48,
  defaultWidth: 160,
  maxAutoWidth: 480,
  wrap: true,
  headerRow: true,
  headerColDefault: false,
  style: 'default',
  place: 'auto',
  density: 'c',
  valign: 'middle',
  breakout: false,
  breakoutMax: 100,
  undoToast: true,
  selStats: true,
  crosshair: false,
};

const DENSITIES = ['d', 'c', 's'];
const ALIGNS = ['left', 'center', 'right'];
const STYLES = ['default', 'minimal', 'three', 'zebra', 'borderless', 'outline', 'hlines', 'vlines'];
const STYLE_KEYS = {
  default: 'stDefault', minimal: 'stMinimal', three: 'stThree', zebra: 'stZebra',
  borderless: 'stBorderless', outline: 'stOutline', hlines: 'stHlines', vlines: 'stVlines',
};
const PLACES = ['auto', 'left', 'center', 'right', 'pane-left', 'pane-right'];
const COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'];
const MAX_COLS = 32; // 按列的样式（换行 / 颜色）最多支持的列数

/*__LOCALES__*/

let LANG_SETTING = 'auto';

function mapLang(l) {
  l = (l || '').toLowerCase();
  if (/^zh[-_](tw|hk|mo|hant)/.test(l)) return 'zh-TW';
  if (l.startsWith('zh')) return 'zh';
  if (l.startsWith('pt')) return 'pt-BR';
  const two = l.slice(0, 2);
  return STRINGS[two] ? two : 'en';
}

function uiLang() {
  if (LANG_SETTING && LANG_SETTING !== 'auto' && STRINGS[LANG_SETTING]) return LANG_SETTING;
  let lang = '';
  try {
    lang = typeof obsidian.getLanguage === 'function' ? obsidian.getLanguage() : '';
  } catch (e) { lang = ''; }
  return mapLang(lang);
}

function t(key, vars) {
  const table = STRINGS[uiLang()] || STRINGS.en;
  let s = table[key] || STRINGS.en[key] || key;
  if (vars) for (const k of Object.keys(vars)) s = s.split('{' + k + '}').join(String(vars[k]));
  return s;
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const colorName = (c) => t('c' + cap(c));
const placeName = (x) => (x === 'auto' ? t('placeAuto') : x === 'pane-left' ? t('placePaneLeft') : x === 'pane-right' ? t('placePaneRight') : t(x));
const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
/** 颜色值 → CSS 颜色：内置颜色用主题变量，自定义颜色用十六进制。 */
const paintOf = (v) => (COLORS.indexOf(v) !== -1 ? 'var(--tt-' + v + ')' : isHex(v) ? v : null);

const HIT_ZONE = 5;
const DBL_CLICK_MS = 400;
const SEL_CELL = ':is(td,th):is(.is-selected,[aria-selected="true"]),'
  + ':is(td,th):has(> .table-cell-wrapper.is-selected)';

/* ====================================================================== */
/* 纯函数：解析与改写 Markdown 表格                                         */
/* ====================================================================== */

const QUOTE_RE = /^(?:[ \t]*>)+[ \t]?/;
function stripQuote(line) { return line.replace(QUOTE_RE, ''); }
function quoteDepth(line) { const m = QUOTE_RE.exec(line); return m ? m[0].split('>').length - 1 : 0; }
/** 一行开头的引用前缀 + 缩进。列表里的表格靠缩进留在列表中，改写时必须原样保留。 */
function linePrefix(line) {
  const q = (QUOTE_RE.exec(line) || [''])[0];
  return q + /^[ \t]*/.exec(line.slice(q.length))[0];
}

const SEP_RE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
function isSeparator(s) { return s.indexOf('|') !== -1 && SEP_RE.test(s); }

function splitRow(s) {
  s = s.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (ch === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function normName(s) { return s.trim().replace(/\s+/g, ' ').toLowerCase(); }
function looseText(s) { return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); }
function rowKey(cells) { return cells.map(normName).join('|'); }

function mdToPlain(s) {
  return s
    .replace(/!\[\[([^\]|]*)\|\d+(?:x\d+)?\]\]/g, '$1') // 图片尺寸不是文字
    .replace(/!?\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/!?\[\[([^\]]*)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '$1')
    .replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/g, '$1')
    .replace(/<\/?[a-zA-Z][^>]*>/g, ''); // 只去掉 HTML 标签，「3 < 5」这样的比较保留
}

function sepAlign(c) {
  const l = c.startsWith(':');
  const r = c.endsWith(':');
  if (l && r) return 'center';
  if (r) return 'right';
  if (l) return 'left';
  return null;
}

function parseTables(text) {
  const lines = text.split(/\r?\n/);
  const tables = [];
  let i = 0;
  if (lines[0] === '---') {
    for (let j = 1; j < lines.length; j++) {
      if (lines[j] === '---' || lines[j] === '...') { i = j + 1; break; }
    }
  }
  let fence = null;
  for (; i < lines.length; i++) {
    const l = stripQuote(lines[i]);
    // 引用块结束时，里面没写结尾的代码块也跟着结束
    if (fence && quoteDepth(lines[i]) >= fence.depth) {
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(fence.depth ? l : lines[i]);
      if (close && close[1][0] === fence.mark[0] && close[1].length >= fence.mark.length) fence = null;
      continue;
    }
    fence = null;
    // 反引号围栏后面不能再有反引号：```这样``` 写在一行里的是行内代码，不是代码块
    const open = /^\s*(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(l);
    if (open) { fence = { mark: open[1] || open[2], depth: quoteDepth(lines[i]) }; continue; }
    if (l.indexOf('|') === -1 || i + 1 >= lines.length) continue;
    const sep = stripQuote(lines[i + 1]);
    if (!isSeparator(sep)) continue;
    const header = splitRow(l);
    const sepCells = splitRow(sep);
    if (header.length !== sepCells.length) continue;
    let end = i + 1;
    while (end + 1 < lines.length) {
      const n = stripQuote(lines[end + 1]);
      if (!n.trim() || n.indexOf('|') === -1) break;
      end++;
    }
    const rows = [];
    for (let k = i + 2; k <= end; k++) rows.push(splitRow(stripQuote(lines[k])));
    tables.push({ start: i, end, header, cols: header.length, rows, aligns: sepCells.map(sepAlign) });
    i = end;
  }
  const seen = new Map();
  tables.forEach((tb, ord) => {
    tb.ord = ord;
    tb.names = tb.header.map(normName);
    tb.sig = tb.names.join('|');
    tb.loose = tb.header.map((h) => looseText(mdToPlain(h))).join('|');
    const n = seen.get(tb.sig) || 0;
    tb.occ = n;
    seen.set(tb.sig, n + 1);
  });
  tables.forEach((tb) => { tb.dups = seen.get(tb.sig); });
  return tables;
}

/** 重复的键加上出现序号（第一次出现保持原样），避免内容相同的行 / 同名的列互相串。 */
function uniqueKeys(arr) {
  const seen = new Map();
  return arr.map((k) => {
    const n = seen.get(k) || 0;
    seen.set(k, n + 1);
    return n ? k + '\u0001' + n : k;
  });
}

function tableRowKeys(tb) {
  return uniqueKeys(['#header'].concat(tb.rows.map(rowKey)));
}

/** 列的键：列名（同名列加序号）。用于按列的颜色 / 对齐 / 换行。 */
function colKeys(tb) {
  return uniqueKeys(tb.names);
}

function findTableAtLine(tables, line, slack) {
  let tb = tables.find((x) => line >= x.start && line <= x.end);
  if (!tb && slack) tb = tables.find((x) => line >= x.start - slack && line <= x.end + slack);
  return tb || null;
}

function sepCell(a) {
  if (a === 'center') return ':---:';
  if (a === 'right') return '---:';
  if (a === 'left') return ':---';
  return '---';
}
function buildRow(cells) { return '| ' + cells.join(' | ') + ' |'; }
function escCell(s) { return s.replace(/\|/g, '\\|'); }

/** 改写分隔行，设置若干列的对齐方式。body 是去掉引用前缀后的表格行。 */
function alignTransform(cols, a) {
  return (body, tb) => {
    const sep = splitRow(body[1]);
    while (sep.length < tb.cols) sep.push('---');
    for (const c of cols) if (c >= 0 && c < sep.length) sep[c] = sepCell(a);
    const out = body.slice();
    out[1] = buildRow(sep);
    return out;
  };
}

/** 行列互换：第一行 ↔ 第一列。对齐重置为默认。 */
function transposeTransform(body, tb) {
  const n = tb.cols;
  const grid = [splitRow(body[0])].concat(body.slice(2).map(splitRow)).map((r) => {
    const x = r.slice(0, n);
    while (x.length < n) x.push('');
    return x;
  });
  // 合并标记跟着转置：< ↔ ^。转置后会跨进标题行的 ^ 改成空格子（标题行不能和下面合并）
  const swap = (v) => {
    const x = v.trim();
    if (x === '<') return '^';
    if (x === '^') return '<';
    return v;
  };
  const cols = [];
  for (let j = 0; j < n; j++) cols.push(grid.map((r) => escCell(swap(r[j]))));
  // 新的第一行数据里的 ^ 会并进标题行（原来跨进标题行的横向合并），改成空格子
  if (cols[1]) cols[1] = cols[1].map((v) => (v.trim() === '^' ? '' : v));
  const lines = [buildRow(cols[0]), buildRow(cols[0].map(() => '---'))];
  for (let j = 1; j < n; j++) lines.push(buildRow(cols[j]));
  return lines;
}

/** 在整篇文本中找到表格 ref 并用 transform 改写。 */
function applyTableEdit(text, ref, transform) {
  const eol = text.indexOf('\r\n') !== -1 ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const tables = parseTables(text);
  const tb = tables.find((x) => x.sig === ref.sig && x.occ === ref.occ && x.start === ref.start)
    || tables.find((x) => x.sig === ref.sig && x.occ === ref.occ)
    || tables.find((x) => x.start === ref.start);
  if (!tb) return null;
  const seg = lines.slice(tb.start, tb.end + 1);
  const prefix = linePrefix(seg[0]);
  const out = transform(seg.map((l) => l.slice(linePrefix(l).length)), tb);
  const newSeg = out.map((l) => prefix + l);
  const newText = lines.slice(0, tb.start).concat(newSeg, lines.slice(tb.end + 1)).join(eol);
  return { start: tb.start, end: tb.end, replacement: newSeg.join('\n'), newText, t: tb };
}

/** 只替换真正变了的那几行，光标和没变的行都不受影响。返回 { from, to, text }（编辑器坐标），没有变化时返回 null。 */
function minimalEdit(oldLines, newLines, start) {
  const n = Math.min(oldLines.length, newLines.length);
  let a = 0;
  while (a < n && oldLines[a] === newLines[a]) a++;
  if (a === oldLines.length && a === newLines.length) return null;
  let b = 0;
  while (b < n - a && oldLines[oldLines.length - 1 - b] === newLines[newLines.length - 1 - b]) b++;
  const mid = newLines.slice(a, newLines.length - b);
  const last = oldLines.length - b - 1;
  if (last < a) {
    // 只插入了新行：接在上一行末尾
    if (!a) return { from: { line: start, ch: 0 }, to: { line: start, ch: 0 }, text: mid.join('\n') + '\n' };
    const p = { line: start + a - 1, ch: oldLines[a - 1].length };
    return { from: p, to: p, text: '\n' + mid.join('\n') };
  }
  if (!mid.length) return { from: { line: start, ch: 0 }, to: { line: start + oldLines.length - 1, ch: oldLines[oldLines.length - 1].length }, text: newLines.join('\n') };
  return { from: { line: start + a, ch: 0 }, to: { line: start + last, ch: oldLines[last].length }, text: mid.join('\n') };
}

/* ---------- 导出为其他格式 ---------- */

/** 行内公式（和 Obsidian 的规则一样）：$ 内侧不能是空格，结尾 $ 后面不能是数字，所以「$5 和 $6」不算公式。 */
const MATH_SRC = '\\$\\$[^$]+\\$\\$|\\$(?:[^\\s$\\\\]|\\\\.)(?:(?:[^$\\\\\\n]|\\\\.)*(?:[^\\s$\\\\]|\\\\.))?\\$(?!\\d)';
/** 从左到右依次认出：转义字符、行内代码、公式。它们里面的符号不是格式标记，要原样保留。 */
const VERBATIM_RE = new RegExp('\\\\([!-/:-@\\[-`{-~])|(`+)([^`]|[^`][\\s\\S]*?[^`])\\2(?!`)|' + MATH_SRC, 'g');
const LITERAL_DOLLAR = '\uE002'; // 写成 \$ 的美元符号，导出 LaTeX 时要和公式的 $ 区分开

/**
 * 单元格的 Markdown → 纯文字。opts.keepEscapes：保留反斜杠（斜线表头用 \ 分隔）；
 * opts.markDollar：\$ 换成 LITERAL_DOLLAR。
 */
function cellPlain(s, opts) {
  const o = opts || {};
  const kept = [];
  const text = s.replace(/<br\s*\/?>/gi, '\n').replace(VERBATIM_RE, (all, esc, _ticks, code) => {
    let v = all;
    if (esc != null) v = o.keepEscapes ? all : esc === '$' && o.markDollar ? LITERAL_DOLLAR : esc;
    else if (code != null) v = code;
    kept.push(v);
    return '\uE000' + (kept.length - 1) + '\uE001';
  });
  return mdToPlain(text)
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '$1')
    .replace(/(^|[^\p{L}\p{N}_])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/\*(?=[^\s*])([^*]*[^\s*])\*/g, '$1')
    .replace(/(^|[^\p{L}\p{N}_])_(?=[^\s_])([^_]*[^\s_])_(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
    .replace(/==(?=\S)([\s\S]*?\S)==/g, '$1')
    .replace(/\uE000(\d+)\uE001/g, (_, n) => kept[+n])
    .trim();
}

/** 导出用的文字网格；被合并盖住的格子是空字符串。 */
function tableGrid(tb, opts) {
  const raw = rawGrid(tb);
  const model = mergeModel(raw);
  return raw.map((r, i) => r.map((c, j) => { const a = model.at(i, j); return a && a.covered ? '' : cellPlain(c, opts); }));
}

function tableSpans(tb) {
  return mergeModel(rawGrid(tb));
}

function toCSV(grid) {
  return grid.map((r) => r.map((c) => (/[",\n\r]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join(',')).join('\n');
}

function toTSV(grid) {
  return grid.map((r) => r.map((c) => c.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
}

function escHTML(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function toHTML(grid, aligns, model) {
  const row = (r, i, tag) => '<tr>' + r.map((c, j) => {
    const m = model ? model.at(i, j) : null;
    if (m && m.covered) return '';
    let attrs = aligns[j] ? ' style="text-align: ' + aligns[j] + '"' : '';
    if (m) {
      const cs = m.reg.c1 - m.reg.c0 + 1;
      const rs = m.reg.r1 - m.reg.r0 + 1;
      if (cs > 1) attrs += ' colspan="' + cs + '"';
      if (rs > 1) attrs += ' rowspan="' + rs + '"';
    }
    return '<' + tag + attrs + '>' + escHTML(c).replace(/\n/g, '<br>') + '</' + tag + '>';
  }).join('') + '</tr>';
  const head = '<thead>' + row(grid[0], 0, 'th') + '</thead>';
  const body = '<tbody>' + grid.slice(1).map((r, k) => row(r, k + 1, 'td')).join('') + '</tbody>';
  return '<table>' + head + body + '</table>';
}

const LATEX_ESC = {
  '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_',
  '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
};

function latexCell(s) {
  // 保留 $…$ / $$…$$ 里的公式原样，其余转义
  return s.split(new RegExp('(' + MATH_SRC + ')')).map((part, i) => (
    i % 2 ? part : part.replace(/[\\&%$#_{}~^]/g, (ch) => LATEX_ESC[ch]).replace(/\n/g, ' ')
  )).join('').split(LITERAL_DOLLAR).join('\\$');
}

function toLaTeX(grid, aligns, model) {
  const col = (i) => (aligns[i] === 'center' ? 'c' : aligns[i] === 'right' ? 'r' : 'l');
  const spec = grid[0].map((_, i) => col(i)).join('');
  let multirow = false;
  const row = (r, i) => '    ' + r.map((c, j) => {
    const m = model ? model.at(i, j) : null;
    if (!m) return latexCell(c);
    const g = m.reg;
    const cs = g.c1 - g.c0 + 1;
    if (j !== g.c0) return null; // 横向被盖住：由 \multicolumn 占位
    let inner = '';
    if (m.owner) {
      inner = latexCell(c);
      if (g.r1 > g.r0) { inner = '\\multirow{' + (g.r1 - g.r0 + 1) + '}{*}{' + inner + '}'; multirow = true; }
    }
    return cs > 1 ? '\\multicolumn{' + cs + '}{' + (cs > 1 ? 'c' : col(j)) + '}{' + inner + '}' : inner;
  }).filter((x) => x !== null).join(' & ') + ' \\\\';
  const body = grid.slice(1).map((r, k) => row(r, k + 1));
  const head = row(grid[0], 0);
  return [
    '% \\usepackage{booktabs}' + (multirow ? '\n% \\usepackage{multirow}' : ''),
    '\\begin{table}[htbp]',
    '  \\centering',
    '  \\begin{tabular}{' + spec + '}',
    '    \\toprule',
    head,
    '    \\midrule',
  ].concat(body, [
    '    \\bottomrule',
    '  \\end{tabular}',
    '\\end{table}',
  ]).join('\n');
}

/* ---------- 合并单元格（Sheets Extended 写法：格子里只写 < 与左边合并，只写 ^ 与上面合并） ---------- */

const MERGE_LEFT = '<';
const MERGE_UP = '^';
const NO_MERGES = { regions: [], at: () => null };

/** 表头 + 各行的原始文字（补齐到列数）。 */
function rawGrid(tb) {
  const pad = (r) => { const x = r.slice(0, tb.cols); while (x.length < tb.cols) x.push(''); return x; };
  return [pad(tb.header)].concat(tb.rows.map(pad));
}

/**
 * 解析合并区域。返回 { regions, at(i, j) }：at 给出这个格子所在的区域（左上角是 owner，其余是被盖住的格子）。
 * 规则：< 不能在第一列；^ 不能在标题行，也不能把第一行数据并进标题行（HTML 里不能跨 thead / tbody）。
 * 拼不成完整矩形的标记按普通文字处理。
 */
function mergeModel(grid) {
  // 绝大多数表格没有合并：先扫一遍，免得给每个格子都建索引
  const isMark = (v) => { const x = (v || '').trim(); return x === MERGE_LEFT || x === MERGE_UP; };
  if (!grid.some((r) => r.some(isMark))) return NO_MERGES;
  const nR = grid.length;
  const nC = nR ? grid[0].length : 0;
  const owner = grid.map((row) => row.map(() => null));
  for (let i = 0; i < nR; i++) {
    for (let j = 0; j < nC; j++) {
      const v = (grid[i][j] || '').trim();
      if (v === MERGE_LEFT && j > 0) owner[i][j] = owner[i][j - 1];
      else if (v === MERGE_UP && i > 1) owner[i][j] = owner[i - 1][j];
      else owner[i][j] = [i, j];
    }
  }
  const groups = new Map();
  for (let i = 0; i < nR; i++) {
    for (let j = 0; j < nC; j++) {
      const o = owner[i][j];
      const k = o[0] + ',' + o[1];
      let g = groups.get(k);
      if (!g) { g = { o, cells: [] }; groups.set(k, g); }
      g.cells.push([i, j]);
    }
  }
  const regions = [];
  const map = new Map();
  for (const g of groups.values()) {
    if (g.cells.length < 2) continue;
    let r0 = Infinity, c0 = Infinity, r1 = -1, c1 = -1;
    for (const [i, j] of g.cells) { r0 = Math.min(r0, i); c0 = Math.min(c0, j); r1 = Math.max(r1, i); c1 = Math.max(c1, j); }
    const area = (r1 - r0 + 1) * (c1 - c0 + 1);
    if (area !== g.cells.length || g.o[0] !== r0 || g.o[1] !== c0) continue; // 不是完整矩形：当普通文字
    const reg = { r0, c0, r1, c1 };
    regions.push(reg);
    for (const [i, j] of g.cells) map.set(i + ',' + j, reg);
  }
  return {
    regions,
    at(i, j) {
      const reg = map.get(i + ',' + j);
      if (!reg) return null;
      return { reg, owner: i === reg.r0 && j === reg.c0, covered: !(i === reg.r0 && j === reg.c0) };
    },
  };
}

/** 把矩形扩大到完整包含与它相交的合并区域。 */
function growRect(model, rect) {
  const r = Object.assign({}, rect);
  let changed = true;
  while (changed) {
    changed = false;
    for (const g of model.regions) {
      if (g.r1 < r.r0 || g.r0 > r.r1 || g.c1 < r.c0 || g.c0 > r.c1) continue;
      const n = { r0: Math.min(r.r0, g.r0), c0: Math.min(r.c0, g.c0), r1: Math.max(r.r1, g.r1), c1: Math.max(r.c1, g.c1) };
      if (n.r0 !== r.r0 || n.c0 !== r.c0 || n.r1 !== r.r1 || n.c1 !== r.c1) { Object.assign(r, n); changed = true; }
    }
  }
  return r;
}

function gridFromBody(body, tb) {
  const n = tb.cols;
  return [splitRow(body[0])].concat(body.slice(2).map(splitRow)).map((r) => {
    const x = r.slice(0, n);
    while (x.length < n) x.push('');
    return x;
  });
}

function bodyFromGrid(grid, sepLine) {
  return [buildRow(grid[0].map(escCell)), sepLine].concat(grid.slice(1).map((r) => buildRow(r.map(escCell))));
}

/** 合并矩形 rect（表格坐标，0 是标题行）。mode: 'keep' 只保留左上角；'join' 把内容用空格连起来。 */
function mergeTransform(rect, mode) {
  return (body, tb) => {
    const grid = gridFromBody(body, tb);
    const model = mergeModel(grid);
    const isMark = (i, j) => { const a = model.at(i, j); return a && a.covered; };
    const parts = [];
    for (let i = rect.r0; i <= rect.r1; i++) {
      for (let j = rect.c0; j <= rect.c1; j++) {
        const v = grid[i][j].trim();
        if (v && !isMark(i, j)) parts.push(v);
      }
    }
    for (let i = rect.r0; i <= rect.r1; i++) {
      for (let j = rect.c0; j <= rect.c1; j++) {
        if (i === rect.r0 && j === rect.c0) continue;
        grid[i][j] = i === rect.r0 ? MERGE_LEFT : MERGE_UP;
      }
    }
    grid[rect.r0][rect.c0] = mode === 'join' ? parts.join(' ') : (isMark(rect.r0, rect.c0) ? '' : grid[rect.r0][rect.c0]);
    return bodyFromGrid(grid, body[1]);
  };
}

/** 取消与 rect 相交的所有合并：被盖住的格子清空。rect 为 null 时取消整张表的合并。 */
function unmergeTransform(rect) {
  return (body, tb) => {
    const grid = gridFromBody(body, tb);
    const model = mergeModel(grid);
    for (const g of model.regions) {
      if (rect && (g.r1 < rect.r0 || g.r0 > rect.r1 || g.c1 < rect.c0 || g.c0 > rect.c1)) continue;
      for (let i = g.r0; i <= g.r1; i++) for (let j = g.c0; j <= g.c1; j++) if (i !== g.r0 || j !== g.c0) grid[i][j] = '';
    }
    return bodyFromGrid(grid, body[1]);
  };
}

/* ---------- 数值识别（排序 / 统计共用） ---------- */

function cellText(s) { return cellPlain(s || '').replace(/\s+/g, ' ').trim(); }

/** 数字：允许千分位、货币符号（前后都行，也认「100 元」）、正负号、百分号（按百分比算）、全角数字。 */
function parseNumber(s) {
  // 全角数字和符号（１２３，．％）转成半角
  let x = s.normalize('NFKC').replace(/\s+/g, '').replace(/\u2212/g, '-');
  let pct = false;
  if (x.endsWith('%')) { pct = true; x = x.slice(0, -1); }
  x = x.replace(/^([+-]?)[¥$€£₩₽₹₺฿]/, '$1').replace(/^[¥$€£₩₽₹₺฿]/, '').replace(/(\d)(?:[¥$€£₩₽₹₺฿元円원])$/, '$1');
  if (!/^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$|^[+-]?\.\d+$/.test(x)) return null;
  const n = parseFloat(x.replace(/,/g, ''));
  if (!isFinite(n)) return null;
  return { n: pct ? n / 100 : n, pct };
}

/** 日期：2024-03-05、2024/3/5、2024.3.5、2024年3月5日（可带时间 HH:MM）。 */
function parseDate(s) {
  const m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s.trim());
  if (!m) return null;
  const d = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  return isNaN(d) ? null : d;
}

let collator = null;
function textCompare(a, b) {
  if (!collator) {
    try { collator = new Intl.Collator(['zh-Hans-CN-u-co-pinyin', 'en'], { numeric: true, sensitivity: 'base' }); }
    catch (e) { collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }); }
  }
  return collator.compare(a, b);
}

/** 排序键：空格子永远排最后；数字 < 日期 < 文字（同类之间才比较大小）。 */
function sortKey(raw) {
  const s = cellText(raw);
  if (!s) return { k: 3 };
  const n = parseNumber(s);
  if (n) return { k: 0, v: n.n };
  const d = parseDate(s);
  if (d != null) return { k: 1, v: d };
  return { k: 2, v: s };
}

function compareKeys(a, b, dir) {
  if (a.k === 3 || b.k === 3) return (a.k === 3 ? 1 : 0) - (b.k === 3 ? 1 : 0);
  let c = a.k - b.k;
  if (!c) c = a.k === 2 ? textCompare(a.v, b.v) : (a.v < b.v ? -1 : a.v > b.v ? 1 : 0);
  return dir === 'desc' ? -c : c;
}

/** 按第 col 列排序（只排数据行，标题行不动）。返回的 transform 会把新顺序写进 order（新位置 → 原数据行号）。 */
function sortTransform(col, dir, order) {
  return (body, tb) => {
    const grid = gridFromBody(body, tb);
    const rows = grid.slice(1).map((r, k) => ({ r, k, key: sortKey(r[col]) }));
    rows.sort((x, y) => compareKeys(x.key, y.key, dir) || x.k - y.k);
    if (order) rows.forEach((x, n) => { order[n] = x.k; });
    return bodyFromGrid([grid[0]].concat(rows.map((x) => x.r)), body[1]);
  };
}

function hasVerticalMerge(tb) {
  return mergeModel(rawGrid(tb)).regions.some((g) => g.r1 > g.r0);
}

/**
 * 在数据行后面插入若干行（after 是表格坐标：0 = 标题行之后）。
 * 插入点落在跨行合并区域中间时，往下挪到区域结束，避免把合并拆开。
 * newRows：要插入的行（文字数组）；返回的 transform 把实际插入位置写进 info.at（表格坐标）。
 */
function insertRowsTransform(after, newRows, info) {
  return (body, tb) => {
    const grid = gridFromBody(body, tb);
    let at = Math.max(0, Math.min(after, grid.length - 1));
    while (at + 1 < grid.length && grid[at + 1].some((v) => v.trim() === MERGE_UP)) at++;
    const add = newRows.map((r) => {
      const x = r.slice(0, tb.cols);
      while (x.length < tb.cols) x.push('');
      return x;
    });
    // 复制过来的行如果以 ^ 开头，会并进上面的行：改成空格子
    if (add.length) add[0] = add[0].map((v) => (v.trim() === MERGE_UP ? '' : v));
    if (info) info.at = at;
    grid.splice(at + 1, 0, ...add);
    return bodyFromGrid(grid, body[1]);
  };
}

/** 斜线表头：「左下 / 右上」，用 / 或 \ 分隔（也认全角）。 */
function diagParts(raw) {
  const s = cellPlain(raw || '', { keepEscapes: true }).replace(/\s+/g, ' ').trim();
  const m = /^(.*?)\s*[/\\／＼]\s*(.*)$/.exec(s);
  if (!m) return { a: '', b: s };
  return { a: m[1], b: m[2] };
}

/** 选中格子的统计：计数（非空格子）、数字的求和 / 平均 / 最小 / 最大。 */
function statsOf(texts) {
  let count = 0, nums = 0, sum = 0, min = Infinity, max = -Infinity, pct = 0;
  for (const raw of texts) {
    const s = (raw || '').replace(/\s+/g, ' ').trim();
    if (!s) continue;
    count++;
    const n = parseNumber(s);
    if (!n) continue;
    nums++; sum += n.n; min = Math.min(min, n.n); max = Math.max(max, n.n);
    if (n.pct) pct++;
  }
  return { count, nums, sum, avg: nums ? sum / nums : 0, min, max, pct: nums > 0 && pct === nums };
}

function fmtNum(n, pct) {
  const v = pct ? n * 100 : n;
  const r = Math.abs(v) >= 1e15 ? v.toExponential(4) : (Math.round(v * 1e6) / 1e6).toLocaleString(undefined, { maximumFractionDigits: 6 });
  return pct ? r + '%' : r;
}

/**
 * 表格内容改写（合并、排序、插行…）之后，把这张表的设置搬到新表格上：
 * 行级 / 单元格级记录按 map（新行号 → 旧行号，表格坐标，-1 表示新插入的空行）对应，列按位置对应。
 * 复制出来的行会带上原行的颜色和对齐（像 Excel 复制行连格式一起复制）。
 */
function migrateEntry(e, oldT, newT, map) {
  const oldKeys = tableRowKeys(oldT);
  const newKeys = tableRowKeys(newT);
  const oldC = colKeys(oldT);
  const newC = colKeys(newT);
  const oldRow = (x) => {
    let oi = oldKeys.indexOf(x.k);
    if (oi === -1 && x.i != null && x.i < oldKeys.length) oi = x.i;
    return oi;
  };
  const oldCol = (x) => {
    let cj = oldC.indexOf(x.c);
    if (cj === -1 && x.ci != null && x.ci < oldC.length) cj = x.ci;
    return cj;
  };
  const rows = (list, cells) => {
    if (!Array.isArray(list)) return list;
    const out = [];
    for (const x of list) {
      const oi = oldRow(x);
      if (oi < 0) continue;
      const cj = cells ? oldCol(x) : 0;
      if (cells && (cj < 0 || cj >= newC.length)) continue;
      map.forEach((o, n) => {
        if (o !== oi || newKeys[n] == null) return;
        const y = Object.assign({}, x, { k: newKeys[n], i: n });
        if (cells) Object.assign(y, { c: newC[cj], ci: cj });
        out.push(y);
      });
    }
    return out.length ? out : undefined;
  };
  const cols = (obj) => {
    if (!obj) return obj;
    const out = {};
    oldC.forEach((k, j) => { if (k in obj && newC[j] != null) out[newC[j]] = obj[k]; });
    return Object.keys(out).length ? out : undefined;
  };
  const set = (k, v) => { if (v === undefined) delete e[k]; else e[k] = v; };
  set('rowColors', rows(e.rowColors, false));
  set('rowAlign', rows(e.rowAlign, false));
  set('cellColors', rows(e.cellColors, true));
  set('cellAlign', rows(e.cellAlign, true));
  set('colColors', cols(e.colColors));
  set('colAlign', cols(e.colAlign));
  set('colWrap', cols(e.colWrap));
  Object.assign(e, { names: newT.names.slice(), sig: newT.sig, occ: newT.occ, dups: newT.dups, ord: newT.ord });
  if (e.widths) while (e.names.length < e.widths.length) e.names.push('');
  return e;
}

function identityRows(tb) { return [0].concat(tb.rows.map((_, k) => k + 1)); }

/** 插行后的行对应：after 之前不变，接着是新行（srcs：来源行号或 -1），后面的行顺延。 */
function insertRowMap(oldLen, at, srcs) {
  const out = [];
  for (let n = 0; n <= at; n++) out.push(n);
  for (const s of srcs) out.push(s);
  for (let n = at + 1; n < oldLen; n++) out.push(n);
  return out;
}

/** 光标所在的格子：表格坐标（行 0 = 标题行）。分隔行返回 null。 */
function cellIndexAt(line, ch) {
  const m = QUOTE_RE.exec(line);
  let k = m ? m[0].length : 0;
  while (k < line.length && /\s/.test(line[k])) k++;
  const lead = line[k] === '|';
  let n = 0;
  for (let p = k; p < Math.min(ch, line.length); p++) {
    if (line[p] === '\\' && line[p + 1] === '|') { p++; continue; }
    if (line[p] === '|') n++;
  }
  return Math.max(0, lead ? n - 1 : n);
}

/** 第 j 个格子内容开始的位置（跳过前面的空格）。 */
function cellStartCh(line, j) {
  const m = QUOTE_RE.exec(line);
  let k = m ? m[0].length : 0;
  while (k < line.length && /\s/.test(line[k])) k++;
  let need = line[k] === '|' ? j + 1 : j;
  let p = k;
  while (need > 0 && p < line.length) {
    if (line[p] === '\\' && line[p + 1] === '|') { p += 2; continue; }
    if (line[p] === '|') need--;
    p++;
  }
  while (p < line.length && line[p] === ' ') p++;
  return p;
}

/**
 * 把旧的各列数值（宽度、列号…）映射到新的列上（增删列、拖动换列、改表头）。对应方法和行一样，见 matchRows。
 * 名字可以带 uniqueKeys 加的序号，比较时去掉：改名途中暂时和别的列同名，也不会认错列。
 */
function mapWidths(oldNames, oldWidths, newNames) {
  const raw = (k) => k.replace(/\u0001\d+$/, '');
  const out = new Array(newNames.length).fill(null);
  matchRows(oldNames.map(raw), newNames.map(raw)).forEach((j, i) => {
    if (j != null && oldWidths[i] != null) out[j] = oldWidths[i];
  });
  return out;
}

/* ---------- 让行 / 单元格的颜色和对齐跟着原来的行、列走 ---------- */

/** 各行的原始文字（不带重复序号），第 0 项代表标题行。 */
function rawRowKeys(tb) { return ['#header'].concat(tb.rows.map(rowKey)); }

/**
 * 改动前后的行怎么对应：返回「旧行号 → 新行号」，被删掉的行是 null。
 * 先去掉前后没变的部分，中间依次按：只是换了顺序 → 按内容；独一无二的行 → 按内容；数量相同 → 逐行改了字。
 */
function matchRows(a, b) {
  const map = new Array(a.length).fill(null);
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) { map[s] = s; s++; }
  let ea = a.length;
  let eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; map[ea] = eb; }
  const count = (list, from, to) => {
    const m = new Map();
    for (let i = from; i < to; i++) { const q = m.get(list[i]); if (q) q.push(i); else m.set(list[i], [i]); }
    return m;
  };
  const inA = count(a, s, ea);
  const inB = count(b, s, eb);
  const reordered = ea - s === eb - s && Array.from(inA).every(([k, q]) => (inB.get(k) || []).length === q.length);
  const used = new Set();
  const pair = (i, j) => { map[i] = j; used.add(j); };
  for (const [k, q] of inA) {
    const r = inB.get(k);
    if (r && (reordered || (q.length === 1 && r.length === 1))) q.forEach((i, n) => pair(i, r[n]));
  }
  const left = (map2) => { const out = []; for (let i = s; i < ea; i++) if (map2[i] == null) out.push(i); return out; };
  const right = () => { const out = []; for (let j = s; j < eb; j++) if (!used.has(j)) out.push(j); return out; };
  if (left(map).length !== right().length) {
    // 既改了字又增删了行：内容相同的（比如几行空行）按顺序对应，再看夹在两个已对应的行之间的
    for (const i of left(map)) { const j = right().find((x) => b[x] === a[i]); if (j != null) pair(i, j); }
    for (const i of left(map)) {
      const j = i > 0 && map[i - 1] != null ? map[i - 1] + 1 : -1;
      const next = i + 1 < a.length ? map[i + 1] : b.length;
      if (j >= s && j < eb && !used.has(j) && next === j + 1) pair(i, j);
    }
  } else {
    const r = right();
    left(map).forEach((i, n) => pair(i, r[n]));
  }
  return map;
}

const ROW_FIELDS = ['rowColors', 'rowAlign', 'cellColors', 'cellAlign'];
const CELL_FIELDS = ['cellColors', 'cellAlign'];
const hasRowRecords = (e) => ROW_FIELDS.some((f) => Array.isArray(e[f]) && e[f].length);
const MAX_LOST = 40; // 行被删掉后，它的记录最多保留多少条（撤销删除时还能恢复）

/** 按 before → after 的变化更新行级 / 单元格级记录。行被删掉的记录留着原来的内容但不再占位置（i = -1）。 */
function reanchorRows(e, before, after) {
  const map = matchRows(before, after);
  const oldKeys = uniqueKeys(before);
  const newKeys = uniqueKeys(after);
  const at = (keys) => new Map(keys.map((k, i) => [k, i]));
  const oldAt = at(oldKeys);
  const newAt = at(newKeys);
  let changed = false;
  for (const f of ROW_FIELDS) {
    const list = e[f];
    if (!Array.isArray(list) || !list.length) continue;
    const slot = (x, i) => i + (x.c != null ? '\u0002' + x.c : '');
    const taken = new Set(list.filter((x) => oldAt.has(x.k)).map((x) => slot(x, oldAt.get(x.k))));
    const lost = [];
    const out = [];
    for (const x of list) {
      let oi = oldAt.has(x.k) ? oldAt.get(x.k) : -1;
      if (oi === -1 && x.i >= 0 && x.i < oldKeys.length && !taken.has(slot(x, x.i))) { oi = x.i; taken.add(slot(x, oi)); }
      const ni = oi === -1 ? (newAt.has(x.k) ? newAt.get(x.k) : null) : map[oi];
      if (ni != null) { out.push(x.k === newKeys[ni] && x.i === ni ? x : Object.assign({}, x, { k: newKeys[ni], i: ni })); continue; }
      if (newAt.has(x.k)) continue;
      const y = x.i === -1 ? x : Object.assign({}, x, { i: -1 });
      lost.push(y);
      out.push(y);
    }
    const drop = new Set(lost.slice(0, Math.max(0, lost.length - MAX_LOST)));
    const next = drop.size ? out.filter((x) => !drop.has(x)) : out;
    if (next.length === list.length && next.every((x, n) => x === list[n])) continue;
    if (next.length) e[f] = next; else delete e[f];
    changed = true;
  }
  return changed;
}

/** 表头改名、增删或移动列之后，单元格记录跟着原来的列走；列被删掉的记录不再占位置（ci = -1）。 */
function reanchorCols(e, oldNames, newNames) {
  const oldKeys = uniqueKeys(oldNames);
  const newKeys = uniqueKeys(newNames);
  const from = mapWidths(oldKeys, oldKeys.map((_, i) => i), newKeys);
  for (const f of CELL_FIELDS) {
    if (!Array.isArray(e[f])) continue;
    e[f] = e[f].map((x) => {
      let oj = oldKeys.indexOf(x.c);
      if (oj === -1 && x.ci >= 0 && x.ci < oldKeys.length) oj = x.ci;
      if (oj === -1) return x;
      const nj = from.indexOf(oj);
      if (nj !== -1) return Object.assign({}, x, { c: newKeys[nj], ci: nj });
      return newKeys.indexOf(x.c) === -1 ? Object.assign({}, x, { ci: -1 }) : null;
    }).filter(Boolean);
    if (!e[f].length) delete e[f];
  }
}

/** 列名改了以后，把以列名为键的设置搬到新列名上。 */
function remapNameKeyed(obj, oldNames, newNames) {
  if (!obj) return obj;
  const idx = mapWidths(oldNames, oldNames.map((_, i) => i), newNames);
  const out = {};
  newNames.forEach((n, i) => {
    const j = idx[i];
    if (j != null && oldNames[j] in obj) out[n] = obj[oldNames[j]];
    else if (n in obj) out[n] = obj[n];
  });
  return Object.keys(out).length ? out : undefined;
}

function nameSimilarity(a, b) {
  const pool = a.slice();
  let hit = 0;
  for (const n of b) {
    const k = pool.indexOf(n);
    if (k >= 0) { hit++; pool.splice(k, 1); }
  }
  return hit / Math.max(a.length, b.length, 1);
}

/* 行 / 列 / 单元格的对齐和颜色记录都带一个序号 s：交叉处取最后设置的那个。
   旧版本的记录没有序号（视为最早），颜色可能直接是字符串。 */
const recVal = (x) => (x == null ? null : typeof x === 'object' ? (x.v != null ? x.v : x.a) : x);
const recSeq = (x) => (x && typeof x === 'object' && x.s) || 0;

/** 行级记录：按行内容匹配，找不到时按位置匹配失去主人的记录。 */
function rowRecordFor(list, keys, i) {
  if (!list || !list.length || keys[i] == null) return null;
  let x = list.find((y) => y.k === keys[i]);
  if (x) return x;
  x = list.find((y) => y.i === i && keys.indexOf(y.k) === -1);
  return x || null;
}

function rowFieldFor(entry, field, keys, i) {
  return recVal(rowRecordFor(entry && entry[field], keys, i));
}

/** 单元格记录：行内容 + 列名匹配，找不到时按位置匹配失去主人的记录。 */
function cellRecordFor(list, keys, names, i, j) {
  if (!list || !list.length) return null;
  let x = list.find((y) => y.k === keys[i] && y.c === names[j]);
  if (x) return x;
  x = list.find((y) => y.i === i && y.ci === j && !(keys.indexOf(y.k) !== -1 && names.indexOf(y.c) !== -1));
  return x || null;
}

/**
 * rowRecordFor / cellRecordFor 的批量版：先建索引，给整张表上样式时不用每个格子都把记录从头找一遍。
 * 匹配规则完全相同：内容匹配优先，其次是失去主人的记录按位置匹配；都取第一条。
 */
function rowRecordIndex(list, keys) {
  if (!list || !list.length) return () => null;
  const known = new Set(keys);
  const byKey = new Map();
  const byPos = new Map();
  for (const y of list) {
    if (!byKey.has(y.k)) byKey.set(y.k, y);
    if (!known.has(y.k) && !byPos.has(y.i)) byPos.set(y.i, y);
  }
  return (i) => (keys[i] == null ? null : byKey.get(keys[i]) || byPos.get(i) || null);
}

function cellRecordIndex(list, keys, names) {
  if (!list || !list.length) return () => null;
  const rows = new Set(keys);
  const cols = new Set(names);
  const byKey = new Map();
  const byPos = new Map();
  for (const y of list) {
    const k = y.k + '\u0002' + y.c;
    if (!byKey.has(k)) byKey.set(k, y);
    const p = y.i + ',' + y.ci;
    if (!(rows.has(y.k) && cols.has(y.c)) && !byPos.has(p)) byPos.set(p, y);
  }
  return (i, j) => byKey.get(keys[i] + '\u0002' + names[j]) || byPos.get(i + ',' + j) || null;
}

/** 列、行、单元格三层记录里取最后设置的值（序号相同时单元格 > 行 > 列）。 */
function latestValue(recs) {
  let best = null;
  let bestScore = -1;
  recs.forEach((x, layer) => {
    if (x == null) return;
    const score = recSeq(x) * 4 + layer;
    if (score > bestScore) { best = x; bestScore = score; }
  });
  return best == null ? null : recVal(best);
}

function isEmptyEntry(e) {
  const has = (o) => !!(o && (Array.isArray(o) ? o.length : Object.keys(o).length));
  return !(e.widths && e.widths.some((w) => w != null))
    && e.headerRow == null && e.headerCol == null && !e.density && !e.style && !e.place && e.breakout == null
    && !e.freezeRow && !e.freezeCol && !e.diag
    && !has(e.rowAlign) && !has(e.rowColors) && !has(e.colWrap) && !has(e.colColors)
    && !has(e.colAlign) && !has(e.cellAlign) && !has(e.cellColors)
    && !e.touched;
}

let lastParsed = { text: null, tables: null };
function getTables(text) {
  if (lastParsed.text !== text) lastParsed = { text, tables: parseTables(text) };
  return lastParsed.tables;
}

/* ====================================================================== */
/* 表格设置存储                                                            */
/* ====================================================================== */

class TableStore {
  constructor(plugin) {
    this.plugin = plugin;
    // 记录 → 上次见到这张表时的样子 { rows: 各行文字, total: 笔记里共几张表 }，用来判断哪一行变成了哪一行
    this.seen = new WeakMap();
  }
  get map() { return this.plugin.data.tables; }

  /** 记录 e 是否就是表格 tb（表头相同；有重名表格时还要求序号一致）。 */
  static exact(e, tb) {
    if (e.sig !== tb.sig || e.occ !== tb.occ) return false;
    const dups = e.dups || 1;
    if (dups === 1 && tb.dups === 1) return true;
    return e.ord === tb.ord;
  }

  find(path, tb, tables) {
    const list = this.map[path];
    if (!list || !list.length) return null;
    const e = list.find((x) => TableStore.exact(x, tb));
    if (e) {
      if (e.ord !== tb.ord) { e.ord = tb.ord; this.plugin.requestSave(path); }
      return e;
    }
    // 找一个「失去主人」的记录（文件里已没有表格和它完全对应），且列名一半以上相同：
    // 通常是改了表头、增删或移动了列。
    let best = null;
    let bestScore = 0;
    for (const x of list) {
      if (tables.some((y) => TableStore.exact(x, y))) continue;
      if (!this.plausible(x, tb, tables)) continue;
      let score = nameSimilarity(x.names || [], tb.names);
      if (score < 0.5) continue;
      if (x.occ === tb.occ) score += 0.02;
      if (x.ord === tb.ord) score += 0.01;
      if (score > bestScore) { best = x; bestScore = score; }
    }
    if (best) this.adopt(path, best, tb);
    return best;
  }

  /**
   * 表头对不上时，tb 有没有可能就是记录 e 的那张表。这次打开后见过那张表的，要求它还在原来的位置，
   * 或者至少一半的行没变；免得编辑到一半（表格暂时不完整）时，设置被旁边相似的表格拿走。
   */
  plausible(e, tb, tables) {
    const old = this.seen.get(e);
    if (!old || (old.total === tables.length && e.ord === tb.ord)) return true;
    const now = new Set(tb.rows.map(rowKey));
    const body = old.rows.slice(1);
    return body.length > 0 && body.filter((k) => now.has(k)).length >= body.length / 2;
  }

  /** 把记录 e 认作表格 tb：按列名把各项设置搬到新的表头上。 */
  adopt(path, e, tb) {
    const old = e.names || [];
    if (e.widths) e.widths = mapWidths(old, e.widths, tb.names);
    const oldKeys = uniqueKeys(old);
    const newKeys = uniqueKeys(tb.names);
    for (const f of ['colWrap', 'colColors', 'colAlign']) if (e[f]) e[f] = remapNameKeyed(e[f], oldKeys, newKeys);
    reanchorCols(e, old, tb.names);
    Object.assign(e, { names: tb.names.slice(), sig: tb.sig, occ: tb.occ, dups: tb.dups, ord: tb.ord });
    this.plugin.requestSave(path);
  }

  /** 表格内容可能变了：让行 / 单元格记录跟到新的位置。tb 必须来自最新的笔记内容。 */
  sync(path, e, tb, tables) {
    const now = rawRowKeys(tb);
    const old = (this.seen.get(e) || {}).rows;
    this.seen.set(e, { rows: now, total: tables.length });
    if (!hasRowRecords(e) || (old && old.length === now.length && old.every((k, i) => k === now[i]))) return false;
    const changed = reanchorRows(e, old || now, now);
    if (changed) this.plugin.requestSave(path, true);
    if (old) this.plugin.reanchorUndo(path, e, old, now);
    return changed;
  }

  /**
   * 笔记改动后调用：逐张表格对上记录。tables 必须来自最新的笔记内容。
   * 表头也改了时，只有表格数量没变、还在原来的位置上才认。
   */
  track(path, tables) {
    const list = this.map[path];
    if (!list) return false;
    let changed = false;
    for (const e of list) {
      // 表头相同的表格有好几张时按「第几张」对应：上面插入了别的表格，序号会变，但张数和先后不变
      let tb = tables.find((x) => TableStore.exact(e, x))
        || tables.find((x) => x.sig === e.sig && x.occ === e.occ && x.dups === (e.dups || 1));
      if (tb) {
        if (e.ord !== tb.ord) { e.ord = tb.ord; this.plugin.requestSave(path); }
      } else if (tables.some((x) => x.sig === e.sig)) {
        continue; // 同表头的表格多了或少了一张：说不准是哪张，不乱认
      } else {
        const last = this.seen.get(e);
        const x = last && last.total === tables.length ? tables[e.ord] : null;
        if (!x || list.some((y) => TableStore.exact(y, x))) continue;
        const old = last.rows;
        const now = rawRowKeys(x);
        const sameBody = old.length > 1 && old.length === now.length && old.every((k, i) => k === now[i]);
        if (nameSimilarity(e.names || [], x.names) < 0.5 && !(sameBody && (e.names || []).length === x.cols)) continue;
        this.adopt(path, e, x);
        tb = x;
        changed = true;
      }
      if (this.sync(path, e, tb, tables)) changed = true;
    }
    return changed;
  }

  widthsFor(entry, tb) {
    if (!entry || !entry.widths || !entry.widths.some((w) => w != null)) return null;
    const names = entry.names || [];
    if (names.join('|') === tb.names.join('|')) return entry.widths.slice();
    return mapWidths(names, entry.widths, tb.names);
  }

  patch(path, tb, tables, fields) {
    const list = this.map[path] || (this.map[path] = []);
    let e = this.find(path, tb, tables);
    if (!e) { e = { widths: null }; list.push(e); }
    Object.assign(e, { sig: tb.sig, occ: tb.occ, dups: tb.dups, ord: tb.ord, names: tb.names.slice() });
    for (const k of Object.keys(fields)) {
      if (fields[k] === undefined) delete e[k]; else e[k] = fields[k];
    }
    if (e.widths) {
      e.widths = e.widths.map((w) => (w == null ? null : Math.round(w)));
      while (e.names.length < e.widths.length) e.names.push('');
    }
    let next = (this.map[path] || []).filter((x) => x === e || !TableStore.exact(x, tb));
    if (isEmptyEntry(e)) next = next.filter((x) => x !== e);
    if (next.length) this.map[path] = next; else delete this.map[path];
    // 已有的快照来自最新内容，不用这里可能较旧的 tb（阅读视图）覆盖
    if (!this.seen.has(e)) this.seen.set(e, { rows: rawRowKeys(tb), total: tables.length });
    this.plugin.requestSave(path);
    return e;
  }

  removeEntry(path, e) {
    const list = this.map[path];
    if (!list) return;
    const next = list.filter((x) => x !== e);
    if (next.length) this.map[path] = next; else delete this.map[path];
    this.plugin.requestSave(path);
  }

  remove(path, tb, tables) {
    const e = this.find(path, tb, tables);
    if (!e) return false;
    this.removeEntry(path, e);
    return true;
  }

  count() {
    return Object.values(this.map).reduce((a, l) => a + l.length, 0);
  }
}

/** 选第一个 Obsidian 有的图标（不同版本自带的 Lucide 图标不一样）。 */
function pickIcon(names) {
  try {
    const ids = typeof obsidian.getIconIds === 'function' ? obsidian.getIconIds() : null;
    if (ids && ids.length) {
      for (const n of names) if (ids.indexOf(n) !== -1 || ids.indexOf('lucide-' + n) !== -1) return n;
    }
  } catch (e) { /* ignore */ }
  return names[names.length - 1];
}

/** 菜单项打勾（兼容没有 setChecked 的旧版本）。 */
function checked(item, on) {
  if (typeof item.setChecked === 'function') return item.setChecked(on);
  return on ? item.setIcon('check') : item;
}

function parseColor(str) {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec((str || '').trim());
  if (!m) return null;
  let a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  if (isNaN(a)) a = 1;
  return { r: +m[1], g: +m[2], b: +m[3], a };
}

function toHex(c) {
  const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + h(c.r) + h(c.g) + h(c.b);
}

/** 图片 / 画布上某一点的像素颜色；跨域图片读不到时返回 null。 */
function samplePixel(doc, el, x, y) {
  try {
    const r = el.getBoundingClientRect();
    const w = el.naturalWidth || el.videoWidth || el.width;
    const h = el.naturalHeight || el.videoHeight || el.height;
    if (!w || !h || !r.width || !r.height) return null;
    const cv = doc.createElement('canvas');
    cv.width = 1;
    cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const sx = Math.floor(((x - r.left) / r.width) * w);
    const sy = Math.floor(((y - r.top) / r.height) * h);
    ctx.drawImage(el, sx, sy, 1, 1, 0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
  } catch (e) {
    return null;
  }
}

/* ---------- 全屏吸管：先截取所有显示器，再用覆盖整个屏幕的取色窗口取色 ---------- */

/** Obsidian 桌面版把 Electron 的 remote 模块挂在每个窗口上；手机版和其他环境返回 null。 */
function electronRemote() {
  try { if (window.electron && window.electron.remote) return window.electron.remote; } catch (e) { /* ignore */ }
  try { const el = require('electron'); if (el && el.remote) return el.remote; } catch (e) { /* ignore */ }
  return null;
}

function nodeModule(name) {
  try { return require(name); } catch (e) { return null; }
}

function desktopOS() {
  const P = obsidian.Platform;
  if (P && P.isMobile) return '';
  if (P && (P.isWin || P.isMacOS)) return P.isWin ? 'win' : 'mac';
  try {
    if (process.platform === 'win32') return 'win';
    if (process.platform === 'darwin') return 'mac';
  } catch (e) { /* ignore */ }
  return '';
}

/** 覆盖在每个显示器上的取色窗口：显示截图，用和插件内相同的取样环取色，结果写进窗口标题。 */
const PICKER_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>TS-WAIT</title><style>
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#000;cursor:none;user-select:none;-webkit-user-select:none}
#shot{position:fixed;left:0;top:0;width:100vw;height:100vh;display:block;pointer-events:none}
#c{display:none;position:fixed;left:0;top:0;width:0;height:0;pointer-events:none}
#c.on{display:block}
.f,.r{position:absolute;border-radius:50%}
.f{left:-52px;top:-52px;width:104px;height:104px;background:#8c8c8c;box-shadow:0 0 0 1px rgba(0,0,0,.45),0 4px 14px rgba(0,0,0,.35);-webkit-mask-image:radial-gradient(circle closest-side,transparent 0 59%,#000 calc(59% + .5px))}
.r{left:-46px;top:-46px;width:92px;height:92px;background:linear-gradient(to bottom,var(--new,#fff) 0 50%,var(--cur,#fff) 50% 100%);box-shadow:inset 0 0 0 1px rgba(0,0,0,.35);-webkit-mask-image:radial-gradient(circle closest-side,transparent 0 66%,#000 calc(66% + .5px))}
.x{position:absolute;left:-8px;top:-8px;width:16px;height:16px}
.x:before,.x:after{content:"";position:absolute;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.6)}
.x:before{left:7px;top:0;width:2px;height:16px}.x:after{left:0;top:7px;width:16px;height:2px}
.l{position:absolute;left:0;top:60px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:2px;padding:3px 8px;white-space:nowrap;font:12px -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;color:#f2f2f2;background:rgba(32,32,32,.92);border:1px solid rgba(255,255,255,.18);border-radius:4px;box-shadow:0 2px 8px rgba(0,0,0,.35)}
#c.up .l{top:auto;bottom:60px}
.h{font-family:ui-monospace,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
.t{color:#b5b5b5;font-size:11px}
</style></head><body><img id="shot" alt=""><div id="c"><div class="f"></div><div class="r"></div><div class="x"></div><div class="l"><span class="h"></span><span class="t"></span></div></div>
<script>
(function(){
var q=new URLSearchParams(location.search.slice(1)||location.hash.slice(1));
var img=document.getElementById('shot'),c=document.getElementById('c'),ring=c.querySelector('.r'),hex=c.querySelector('.h');
c.querySelector('.t').textContent=q.get('hint')||'';
ring.style.setProperty('--cur',q.get('cur')||'#fff');
var ctx=null,done=false,raf=0,x=+q.get('x'),y=+q.get('y');
if(!(x>=0&&y>=0)){x=-1;y=-1}
function finish(t){if(done)return;done=true;document.title=t}
function at(px,py){if(!ctx)return null;var w=ctx.canvas.width,h=ctx.canvas.height;
var ix=Math.min(w-1,Math.max(0,Math.floor(px*w/innerWidth))),iy=Math.min(h-1,Math.max(0,Math.floor(py*h/innerHeight)));
var d=ctx.getImageData(ix,iy,1,1).data;return '#'+[d[0],d[1],d[2]].map(function(v){return (v<16?'0':'')+v.toString(16)}).join('')}
function draw(){raf=0;if(x<0)return;var h=at(x,y);if(!h)return;
c.style.transform='translate('+x+'px,'+y+'px)';ring.style.setProperty('--new',h);hex.textContent=h.toUpperCase();
c.classList.toggle('up',y>innerHeight-110);c.classList.add('on')}
function ready(){var cv=document.createElement('canvas');cv.width=img.naturalWidth;cv.height=img.naturalHeight;
ctx=cv.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);draw();if(!done)document.title='TS-READY'}
if(!img.getAttribute('src'))finish('TS-ERROR');
else if(img.complete&&img.naturalWidth)ready();
else{img.onload=ready;img.onerror=function(){finish('TS-ERROR')}}
addEventListener('mousemove',function(e){x=e.clientX;y=e.clientY;if(!raf)raf=requestAnimationFrame(draw)});
document.documentElement.addEventListener('mouseleave',function(){c.classList.remove('on');x=-1});
addEventListener('mousedown',function(e){e.preventDefault();if(e.button!==0){finish('TS-CANCEL');return}
x=e.clientX;y=e.clientY;var h=at(x,y);finish(h?'TS-PICK:'+h:'TS-CANCEL')});
addEventListener('contextmenu',function(e){e.preventDefault()});
addEventListener('keydown',function(e){if(e.key==='Escape'){e.preventDefault();finish('TS-CANCEL')}
else if(e.key==='Enter'&&x>=0){var h=at(x,y);if(h)finish('TS-PICK:'+h)}});
})();
</script></body></html>`;

function isForeignTable(table) {
  // Dataview 等代码块渲染出来的表格没有对应的 Markdown 源码，不处理
  return !!table.closest('[class*="block-language-"], .dataview, .table-view-table');
}

function setAttr(el, name, val) {
  if (val) { if (el.getAttribute(name) !== val) el.setAttribute(name, val); } else if (el.hasAttribute(name)) el.removeAttribute(name);
}

/* ====================================================================== */
/* 插件                                                                   */
/* ====================================================================== */

class TableStudioPlugin extends Plugin {
  async onload() {
    this.dirty = new Set(); // 还没存盘的改动：笔记路径
    this.dirtyCore = false; // 还没存盘的改动：插件设置、最近颜色
    await this.loadAll();
    this.store = new TableStore(this);
    this.ppInfo = new WeakMap();
    this.docTables = new WeakMap();
    this.queues = new Map(); // 窗口 → 等待处理的表格
    this.tableRef = new WeakMap(); // 表格元素 → { path, sig }
    this.lastEdited = null; // 最近编辑过的视图
    this.trackPaths = new Set();
    this.trackTimer = 0;
    this.removed = new Map();
    this.windows = new Set();
    this.observers = new Map();
    this.ui = new Map();
    this.hover = null;
    this.hoverEl = null;
    this.drag = null;
    this.lastDown = null;
    this.swallowUntil = 0;
    this.saveTimer = 0;
    this.btnTable = null;
    this.btnHideTimer = 0;
    this.selTimer = 0;
    this.currentCell = null;
    this.cellState = new WeakMap();
    this.tableState = new WeakMap();
    this.mergeModels = new WeakMap();
    this.diagState = new WeakMap();
    this.xh = null;
    this.undoStack = [];
    this.undoTx = null;
    this.undoNotice = null;
    this.tableWatch = new Map();
    this.watchLimit = 64;
    this.btnFrame = 0;
    this.placeFrames = new WeakMap();
    this.placeOf = new WeakMap();
    this.boWanted = new WeakMap();
    this.boWrap = new WeakMap();
    this.boObserved = new WeakSet();
    this.boPending = new Set();
    this.boRO = null;
    this.boFrame = 0;
    this.decorateRate = new WeakMap();

    this.registerMarkdownPostProcessor((el, ctx) => this.postProcess(el, ctx));
    this.addSettingTab(new TableStudioSettingTab(this.app, this));
    this.addCommands();

    this.app.workspace.onLayoutReady(() => {
      this.attachWindow(window);
      this.registerEvent(this.app.workspace.on('window-open', (_w, win) => this.attachWindow(win)));
      this.registerEvent(this.app.workspace.on('window-close', (_w, win) => this.detachWindow(win)));
      this.registerEvent(this.app.workspace.on('layout-change', () => this.scanAll(false)));
      this.registerEvent(this.app.workspace.on('file-open', () => this.scanAll(false)));
      this.registerEvent(this.app.vault.on('create', (file) => this.onRecreated(file)));
      this.scanAll(true);
    });

    this.registerEvent(this.app.workspace.on('editor-change', (_ed, info) => {
      if (info instanceof MarkdownView) this.lastEdited = info;
      this.scheduleTrack(info && info.file && info.file.path);
    }));
    // 退出 Obsidian 时还有没存盘的设置：等它存完
    this.registerEvent(this.app.workspace.on('quit', (tasks) => {
      if (!this.saveTimer) return;
      const p = this.saveNow();
      if (tasks && typeof tasks.addPromise === 'function') tasks.addPromise(p);
    }));
    this.registerEvent(this.app.vault.on('modify', (file) => this.scheduleTrack(file && file.path)));
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => this.onRename(file, oldPath)));
    this.registerEvent(this.app.vault.on('delete', (file) => {
      const list = this.data.tables[file.path];
      if (!list) return;
      this.removed.set(file.path, list);
      if (this.removed.size > 200) this.removed.delete(this.removed.keys().next().value);
      delete this.data.tables[file.path];
      this.requestSave(file.path);
    }));
  }

  onunload() {
    this.stopped = true;
    for (const mo of this.observers.values()) mo.disconnect();
    this.observers.clear();
    for (const mo of this.tableWatch.values()) mo.disconnect();
    this.tableWatch.clear();
    if (this.boRO) { this.boRO.disconnect(); this.boRO = null; }
    if (this.boFrame) (this.boFrameWin || window).cancelAnimationFrame(this.boFrame);
    this.cancelEyedropper();
    this.clearCrosshair();
    this.hideHover();
    this.hideUndoToast();
    // 已排队但还没执行的处理要取消，否则停用插件后表格又会被加上样式
    for (const [win, q] of this.queues) if (q.raf) win.cancelAnimationFrame(q.raf);
    this.queues.clear();
    if (this.trackTimer) { clearTimeout(this.trackTimer); this.trackTimer = 0; }
    if (this.saveTimer) this.saveNow();
    if (this.btnHideTimer) clearTimeout(this.btnHideTimer);
    if (this.selTimer) clearTimeout(this.selTimer);
    for (const win of this.windows) {
      const doc = win.document;
      doc.body.classList.remove('tt-dragging');
      doc.querySelectorAll('table.tt-managed, table.tt-sized').forEach((tb) => this.clearTable(tb));
    }
    for (const u of this.ui.values()) { u.line.remove(); u.tip.remove(); u.btn.remove(); u.bar.remove(); u.pop.remove(); }
    this.ui.clear();
    this.windows.clear();
  }

  /* ---------------- 数据 ---------------- */

  async loadAll() {
    this.applyData((await this.loadData()) || {});
  }

  applyData(raw) {
    const settings = Object.assign({}, DEFAULT_SETTINGS, raw.settings || {});
    delete settings.notionLook;
    if (STYLES.indexOf(settings.style) === -1) settings.style = 'default';
    if (PLACES.indexOf(settings.place) === -1) settings.place = 'auto';
    settings.breakout = !!settings.breakout;
    settings.breakoutMax = Math.min(100, Math.max(50, Number(settings.breakoutMax) || 100));
    this.data = {
      settings,
      tables: raw.tables && typeof raw.tables === 'object' && !Array.isArray(raw.tables) ? raw.tables : {},
      seq: raw.seq || 0,
      recentColors: Array.isArray(raw.recentColors) ? raw.recentColors.filter(isHex).slice(0, 8) : [],
    };
    for (const p of Object.keys(this.data.tables)) if (!Array.isArray(this.data.tables[p])) delete this.data.tables[p];
    LANG_SETTING = settings.language;
  }

  /**
   * data.json 被其他设备（Obsidian Sync、iCloud、Git…）更新了：读进新内容，而不是等下次保存时把它盖掉。
   * 本机还没来得及存盘的改动（按笔记）保留本机的。
   */
  async onExternalSettingsChange() {
    let raw = null;
    try { raw = await this.loadData(); } catch (e) { return; } // 同步到一半的文件：忽略，等下一次通知
    if (!raw || typeof raw !== 'object') return;
    const mine = this.data;
    this.applyData(raw);
    if (this.saveTimer) {
      for (const p of this.dirty) {
        if (mine.tables[p]) this.data.tables[p] = mine.tables[p]; else delete this.data.tables[p];
      }
      if (this.dirtyCore) Object.assign(this.data, { settings: mine.settings, recentColors: mine.recentColors });
    }
    this.data.seq = Math.max(this.data.seq, mine.seq || 0);
    LANG_SETTING = this.settings.language;
    this.undoStack = []; // 撤销记录对应的是更新前的内容
    this.hideUndoToast();
    for (const u of this.ui.values()) u.btn.setAttribute('aria-label', t('tableMenu'));
    this.refreshAll();
  }

  get settings() { return this.data.settings; }

  /** 每次设置对齐 / 颜色时递增，用来判断谁是最后设置的。 */
  nextSeq() {
    this.data.seq = (this.data.seq || 0) + 1;
    return this.data.seq;
  }

  rememberColor(hex) {
    if (!isHex(hex)) return;
    this.data.recentColors = [hex].concat((this.data.recentColors || []).filter((x) => x.toLowerCase() !== hex.toLowerCase())).slice(0, 8);
    this.requestSave();
  }

  setLanguage(v) {
    this.settings.language = v;
    LANG_SETTING = v;
    for (const u of this.ui.values()) u.btn.setAttribute('aria-label', t('tableMenu'));
    this.requestSave();
  }

  /**
   * 稍后存盘。paths：改了哪些笔记的表格设置；不传表示改的是插件设置。
   * lazy：打字时行的对应关系更新得很频繁，攒几秒存一次就够，免得不停触发同步。
   */
  requestSave(paths, lazy) {
    if (paths == null) this.dirtyCore = true;
    else for (const p of [].concat(paths)) this.dirty.add(p);
    if (lazy && this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), lazy ? 3000 : 400);
  }

  saveNow() {
    clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    this.dirty.clear();
    this.dirtyCore = false;
    return this.saveData(this.data);
  }

  /** 有些同步工具更新文件是「先删除再新建」：同一路径的笔记回来了，就把刚才删掉的设置放回去。 */
  onRecreated(file) {
    const list = file && this.removed.get(file.path);
    if (!list) return;
    this.removed.delete(file.path);
    if (this.data.tables[file.path]) return;
    this.data.tables[file.path] = list;
    this.requestSave(file.path);
    this.refreshPath(file.path);
  }

  /** 笔记内容变了：稍后把行 / 单元格的颜色和对齐对应到新的行上（只处理有表格设置的笔记）。 */
  scheduleTrack(path) {
    if (!path || !this.data.tables[path]) return;
    this.trackPaths.add(path);
    if (this.trackTimer) return;
    this.trackTimer = setTimeout(() => { this.trackTimer = 0; this.trackNow(); }, 300);
  }

  async trackNow() {
    const paths = Array.from(this.trackPaths);
    this.trackPaths.clear();
    for (const path of paths) {
      const view = this.latestViewFor(path);
      let text;
      if (view) text = view.editor.getValue();
      else {
        const f = this.app.vault.getAbstractFileByPath(path);
        if (!(f instanceof TFile)) continue;
        try { text = await this.app.vault.cachedRead(f); } catch (e) { continue; }
      }
      if (this.store.track(path, parseTables(text))) this.refreshPath(path);
    }
  }

  /** 正要给表格上样式、而这篇笔记刚在编辑器里改过：马上对应，不等定时器（分屏时阅读视图可能先刷新）。 */
  trackEditor(path) {
    if (!this.trackPaths.has(path)) return;
    const view = this.latestViewFor(path);
    if (!view) return;
    this.trackPaths.delete(path);
    if (this.store.track(path, parseTables(view.editor.getValue()))) this.refreshPath(path);
  }

  onRename(file, oldPath) {
    const m = this.data.tables;
    const changed = [];
    for (const k of Object.keys(m)) {
      if (k === oldPath || k.startsWith(oldPath + '/')) {
        m[file.path + k.slice(oldPath.length)] = m[k];
        delete m[k];
        changed.push(k, file.path + k.slice(oldPath.length));
      }
    }
    if (changed.length) this.requestSave(changed);
  }

  /* ---------------- 窗口 / 事件 ---------------- */

  attachWindow(win) {
    if (!win || this.windows.has(win)) return;
    this.windows.add(win);
    const doc = win.document;
    const mo = new MutationObserver((recs) => this.onMutations(recs));
    mo.observe(doc.body, { childList: true, subtree: true });
    this.observers.set(win, mo);
    const cap = { capture: true };
    this.registerDomEvent(win, 'pointermove', (e) => this.onPointerMove(e), { capture: true, passive: true });
    this.registerDomEvent(win, 'pointerdown', (e) => this.onPointerDown(e), cap);
    this.registerDomEvent(win, 'pointerup', (e) => this.onPointerUp(e), cap);
    this.registerDomEvent(win, 'pointercancel', () => this.cancelDrag(), cap);
    this.registerDomEvent(win, 'mousedown', (e) => this.swallow(e), cap);
    this.registerDomEvent(win, 'mouseup', (e) => this.swallow(e), cap);
    this.registerDomEvent(win, 'click', (e) => this.swallow(e), cap);
    this.registerDomEvent(win, 'dblclick', (e) => this.swallow(e), cap);
    this.registerDomEvent(win, 'contextmenu', (e) => this.onContextMenu(e), cap);
    this.registerDomEvent(win, 'keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (this.drag) { e.preventDefault(); e.stopPropagation(); this.cancelDrag(); }
      this.hideSelBar();
      this.hideColorPop();
    }, cap);
    this.registerDomEvent(win, 'keyup', () => this.scheduleSelCheck(), cap);
    this.registerDomEvent(win, 'keydown', (e) => this.onNavKey(e), cap);
    this.registerDomEvent(doc, 'pointerleave', () => this.clearCrosshair(), { passive: true });
    this.registerDomEvent(doc, 'scroll', () => {
      if (!this.drag) this.hideHover();
      if (this.btnTable && !this.btnFrame) {
        this.btnFrame = win.requestAnimationFrame(() => { this.btnFrame = 0; if (this.btnTable) this.positionBtn(); });
      }
      this.hideSelBar();
      this.hideColorPop();
    }, { capture: true, passive: true });
    this.registerDomEvent(win, 'blur', () => this.cancelDrag());
  }

  detachWindow(win) {
    const mo = this.observers.get(win);
    if (mo) mo.disconnect();
    this.observers.delete(win);
    this.windows.delete(win);
    this.ui.delete(win.document);
    this.queues.delete(win);
    this.btnFrame = 0;
    if (this.boFrameWin === win) this.boFrame = 0;
    this.pruneWatches();
    // 监听大小变化的对象属于第一个用到它的窗口，那个窗口关了就要重建，否则其他窗口的宽表格不再自动排版
    if (this.boRO && this.boROWin === win) {
      this.boRO.disconnect();
      this.boRO = null;
      this.boObserved = new WeakSet();
      this.refreshAll();
    }
  }

  getUI(doc) {
    let u = this.ui.get(doc);
    if (u && u.line.isConnected) return u;
    const mk = (cls) => { const el = doc.createElement('div'); el.className = cls; doc.body.appendChild(el); return el; };
    const line = mk('tt-resize-line');
    const tip = mk('tt-width-tip');
    const btn = mk('tt-table-btn');
    btn.setAttribute('aria-label', t('tableMenu'));
    btn.setAttribute('role', 'button');
    if (setIcon) setIcon(btn, 'more-horizontal'); else btn.textContent = '⋯';
    const bar = mk('tt-sel-bar');
    const pop = mk('tt-color-pop');
    // 按下时不抢走编辑器焦点 / 表格选择
    const keep = (e) => { e.preventDefault(); e.stopPropagation(); };
    btn.addEventListener('pointerdown', keep);
    btn.addEventListener('mousedown', keep);
    bar.addEventListener('pointerdown', keep);
    bar.addEventListener('mousedown', keep);
    pop.addEventListener('pointerdown', keep);
    pop.addEventListener('mousedown', keep);
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.btnTable) this.openTableMenu(this.btnTable, btn.getBoundingClientRect());
    });
    btn.addEventListener('pointerenter', () => this.cancelBtnHide());
    u = { line, tip, btn, bar, pop };
    this.ui.set(doc, u);
    return u;
  }

  /* ---------------- 发现表格 & 应用设置 ---------------- */

  postProcess(el, ctx) {
    const tbls = el.querySelectorAll('table');
    if (!tbls.length) return;
    const info = ctx.getSectionInfo(el);
    // 导出 PDF：Obsidian 在一个还没放进页面的容器里渲染整篇笔记，getSectionInfo 总是 null，
    // 等所有后处理器返回的 Promise 完成后就打印。所以这里要当场把样式加好，并返回 Promise 让它等。
    if (!info && !el.isConnected) return this.decorateOffscreen(tbls, ctx);
    let inSection = [];
    if (info) {
      inSection = getTables(info.text).filter((x) => x.start >= info.lineStart && x.start <= info.lineEnd);
    }
    tbls.forEach((tb, k) => {
      if (isForeignTable(tb)) return;
      const x = inSection[k];
      this.ppInfo.set(tb, x
        ? { path: ctx.sourcePath, text: info.text, line: x.start }
        : { path: ctx.sourcePath, text: null, line: -1 });
      this.queue(tb);
    });
  }

  /** 给不在页面上的表格（PDF 导出）直接应用设置：读笔记原文，按表头匹配到对应表格。 */
  async decorateOffscreen(tbls, ctx) {
    if (!this.settings.enableReading) return;
    const list = Array.from(tbls).filter((tb) => !isForeignTable(tb) && tb.rows[0]);
    if (!list.length) return;
    const f = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
    if (!(f instanceof TFile)) return;
    let text;
    try { text = await this.app.vault.cachedRead(f); } catch (e) { return; }
    const tables = parseTables(text);
    const used = new Set();
    for (const tb of list) {
      try {
        const loose = Array.from(tb.rows[0].cells).map((c) => looseText(c.textContent || '')).join('|');
        // 表头相同的表格按出现顺序依次对应
        const t = tables.find((x) => x.loose === loose && !used.has(x)) || null;
        if (t) used.add(t);
        const r = t ? { path: ctx.sourcePath, t, tables } : null;
        const entry = r ? this.store.find(r.path, r.t, r.tables) : null;
        this.ppInfo.set(tb, { path: ctx.sourcePath, text, line: t ? t.start : -1 });
        this.decorate(tb, entry, r);
        this.unwatchTable(tb); // 导出用的副本用完就丢，不需要持续监视
        if (r) tb.dataset.ttState = 'ok';
      } catch (e) {
        console.warn('[table-studio] could not style a table for export', e);
      }
    }
  }

  onMutations(recs) {
    for (const r of recs) {
      for (const n of r.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.classList && /\btt-(measure|resize-line|width-tip|table-btn|sel-bar|color-pop)\b/.test(n.className)) continue;
        if (n.tagName === 'TABLE') { this.queue(n); continue; }
        const up = n.closest && n.closest('table');
        if (up) { this.queue(up); continue; }
        if (n.getElementsByTagName) {
          const ts = n.getElementsByTagName('table');
          for (let i = 0; i < ts.length; i++) this.queue(ts[i]);
        }
      }
    }
  }

  queue(table) {
    // 每个窗口各排各的：被遮住或最小化的窗口不出帧，不能拖住其他窗口
    const win = (table.ownerDocument && table.ownerDocument.defaultView) || window;
    let q = this.queues.get(win);
    if (!q) { q = { set: new Set(), raf: 0 }; this.queues.set(win, q); }
    q.set.add(table);
    if (q.raf) return;
    q.raf = win.requestAnimationFrame(() => {
      q.raf = 0;
      const list = Array.from(q.set);
      q.set.clear();
      for (const tb of list) this.processTable(tb, false);
      if (this.tableWatch.size > this.watchLimit) this.pruneWatches();
    });
  }

  /** 已经不在页面上的表格（切换笔记、重新渲染后留下的）不再监视，否则会一直占着内存。 */
  pruneWatches() {
    for (const tb of Array.from(this.tableWatch.keys())) if (!tb.isConnected) this.unwatchTable(tb);
    this.watchLimit = Math.max(64, this.tableWatch.size * 2);
  }

  scanAll(force) {
    for (const win of this.windows) {
      win.document.querySelectorAll('table').forEach((tb) => {
        if (tb.closest('.markdown-rendered, .markdown-preview-view, .markdown-source-view')) this.processTable(tb, force);
      });
    }
  }

  refreshAll() { this.refresh(() => true); }

  /** 只刷新某篇笔记里的表格（还没认出来的也一起，免得漏掉）。 */
  refreshPath(path) {
    this.refresh((tb) => { const k = this.tableRef.get(tb); return !k || k.path === path; });
  }

  /** 改了表格 r 的设置：table 已经处理过，只刷新显示同一张表的其他地方（另一个分栏、嵌入等）。 */
  refreshSame(r, table) {
    this.refresh((tb) => {
      if (tb === table) return false;
      const k = this.tableRef.get(tb);
      return !k || (k.path === r.path && k.sig === r.t.sig);
    });
  }

  refresh(want) {
    this.pruneWatches();
    for (const win of this.windows) {
      win.document.querySelectorAll('table').forEach((tb) => {
        if (!want(tb) || !tb.closest('.markdown-rendered, .markdown-preview-view, .markdown-source-view')) return;
        tb.dataset.ttState = '';
        this.queue(tb);
      });
    }
  }

  contextOf(table) {
    if (isForeignTable(table)) return null;
    if (table.closest('.markdown-source-view')) {
      if (!table.closest('.is-live-preview')) return null;
      return this.settings.enableLivePreview ? 'live' : null;
    }
    if (table.closest('.markdown-rendered, .markdown-preview-view')) {
      return this.settings.enableReading ? 'reading' : null;
    }
    return null;
  }

  /** 表格是否还保持着上次应用的样子（Obsidian 重新渲染或重置属性后会不一致）。 */
  stateIntact(table) {
    const classes = this.tableState.get(table);
    if (!classes) return false;
    for (const c of classes) if (!table.classList.contains(c)) return false;
    if (table.classList.contains('tt-sized')) {
      const row = this.widthRowOf(table);
      if (row) for (const c of Array.from(row.cells)) if (!c.style.width) return false;
    }
    const d = this.diagState.get(table) || null;
    const c00 = table.rows[0] && table.rows[0].cells[0];
    if (c00 && (c00.getAttribute('data-tt-diag') || null) !== (d ? '1' : null)) return false;
    if (d && c00 && (c00.getAttribute('data-tt-da') !== d.a || c00.getAttribute('data-tt-db') !== d.b)) return false;
    for (const tr of Array.from(table.rows)) {
      if (!this.cellState.get(tr)) return false;
      for (const c of Array.from(tr.cells)) {
        const st = this.cellState.get(c);
        if (!st) return false;
        if ((c.getAttribute('data-tt-bg') || null) !== st.bg) return false;
        if (isHex(st.bg) && c.style.getPropertyValue('--tt-cell-bg') !== st.bg) return false;
        if ((c.getAttribute('data-tt-align') || null) !== st.align) return false;
        if ((c.getAttribute('data-tt-span') || null) !== (st.span || null)) return false;
        if ((c.getAttribute('data-tt-mh') || null) !== (st.mh || null)) return false;
        if (st.span) {
          const [rs, cs] = st.span.split('x').map(Number);
          if (c.rowSpan !== rs || c.colSpan !== cs) return false;
        }
      }
    }
    return true;
  }

  processTable(table, force) {
    if (!table.isConnected) return;
    if (this.drag && this.drag.table === table) return;
    if (!this.contextOf(table)) {
      if (table.classList.contains('tt-managed') || table.classList.contains('tt-sized')) this.clearTable(table);
      return;
    }
    if (!force && table.dataset.ttState === 'ok' && this.stateIntact(table)) {
      this.watchTable(table); // 滚出屏幕时停了监视、现在又滚回来的
      return;
    }
    const now = Date.now();
    const rate = this.decorateRate.get(table) || { t: now, n: 0 };
    if (now - rate.t > 1000) { rate.t = now; rate.n = 0; }
    rate.n++;
    this.decorateRate.set(table, rate);
    if (rate.n > 30 && !force) { this.unwatchTable(table); return; }
    const r = this.resolve(table);
    if (r) this.trackEditor(r.path);
    const entry = r ? this.store.find(r.path, r.t, r.tables) : null;
    if (r) {
      this.tableRef.set(table, { path: r.path, sig: r.t.sig });
      // 实时预览在 resolve 里已经跟上最新内容；阅读视图可能还是旧内容，只在第一次见到时记下
      if (entry && !this.store.seen.has(entry)) this.store.sync(r.path, entry, r.t, r.tables);
    }
    this.decorate(table, entry, r);
    // 刚才的改动是插件自己做的，不用再触发一轮检查
    const mo = this.tableWatch.get(table);
    if (mo) mo.takeRecords();
    if (r) table.dataset.ttState = 'ok';
  }

  effective(entry, key, fallback) {
    return entry && entry[key] != null ? entry[key] : fallback;
  }

  /** 某一列当前是否换行。 */
  colWraps(entry, name, sized) {
    const ex = entry && entry.colWrap && name != null ? entry.colWrap[name] : undefined;
    if (ex != null) return !!ex;
    return this.settings.wrap || !sized;
  }

  /** 根据记录给表格加 class / 属性 / 列宽。 */
  decorate(table, entry, r) {
    const s = this.settings;
    const cl = table.classList;
    cl.add('tt-managed');
    cl.toggle('tt-hrow', !!this.effective(entry, 'headerRow', s.headerRow));
    cl.toggle('tt-hcol', !!this.effective(entry, 'headerCol', s.headerColDefault));
    const style = this.effective(entry, 'style', s.style);
    STYLES.forEach((x) => cl.toggle('tt-st-' + x, x !== 'default' && style === x));
    const place = this.effective(entry, 'place', s.place);
    PLACES.forEach((x) => cl.toggle('tt-place-' + x, x !== 'auto' && place === x));
    this.boWanted.set(table, this.breakoutWanted(entry));
    const adjusted = !!entry;
    cl.toggle('tt-adjusted', adjusted);
    const dens = adjusted ? (entry.density || s.density) : null;
    DENSITIES.forEach((d) => cl.toggle('tt-d-' + d, dens === d));
    cl.toggle('tt-va-middle', adjusted && s.valign === 'middle');
    cl.toggle('tt-va-top', adjusted && s.valign === 'top');
    cl.toggle('tt-frz-row', !!(entry && entry.freezeRow));
    cl.toggle('tt-frz-col', !!(entry && entry.freezeCol));

    // 合并单元格要在设置列宽之前（列宽要选一行没有合并的行来设）
    const model = r ? mergeModel(rawGrid(r.t)) : null;
    this.applyMerges(table, model);

    const ws = entry && r ? this.store.widthsFor(entry, r.t) : null;
    if (ws) this.applyWidths(table, ws);
    else if (cl.contains('tt-sized')) this.clearWidths(table);
    const sized = cl.contains('tt-sized');

    // 按列换行 → data 属性里的列号 token
    const names = r ? r.t.names : [];
    const ckeys = r ? colKeys(r.t) : [];
    const nCols = table.rows[0] ? table.rows[0].cells.length : 0;
    const nw = [];
    for (let i = 0; i < Math.min(MAX_COLS, nCols); i++) {
      if (!this.colWraps(entry, ckeys[i], sized)) nw.push('c' + (i + 1));
    }
    setAttr(table, 'data-tt-nw', nw.join(' '));
    for (const c of COLORS) table.removeAttribute('data-tt-c-' + c); // 旧版本留下的属性

    // 每个单元格的背景色 / 对齐 = 列、行、单元格三层设置里最后设置的那个
    const keys = r ? tableRowKeys(r.t) : [];
    const aligns = r ? r.t.aligns || [] : [];
    const e = entry || {};
    const colRec = (field, j) => {
      const m = e[field];
      const n = ckeys[j];
      const x = m && n != null ? m[n] : null;
      if (x == null) return null;
      // 列对齐记录只在 Markdown 里还是这个对齐时有效（在别处改过就以 Markdown 为准）
      if (field === 'colAlign' && aligns[j] !== recVal(x)) return null;
      return x;
    };
    let hasColor = false;
    const rowColorAt = rowRecordIndex(e.rowColors, keys);
    const rowAlignAt = rowRecordIndex(e.rowAlign, keys);
    const cellColorAt = cellRecordIndex(e.cellColors, keys, ckeys);
    const cellAlignAt = cellRecordIndex(e.cellAlign, keys, ckeys);
    Array.from(table.rows).forEach((tr, i) => {
      const rowColor = rowColorAt(i);
      const rowAlign = rowAlignAt(i);
      setAttr(tr, 'data-tt-align', null); // 旧版本留下的行属性
      setAttr(tr, 'data-tt-color', null);
      Array.from(tr.cells).forEach((cell, j) => {
        let bg = entry ? latestValue([colRec('colColors', j), rowColor, cellColorAt(i, j)]) : null;
        if (!paintOf(bg)) bg = null;
        // 内置颜色只靠 data 属性（CSS 里取色），不怕 Obsidian 重置单元格的 style；自定义颜色才用行内变量
        setAttr(cell, 'data-tt-bg', bg);
        if (isHex(bg)) {
          if (cell.style.getPropertyValue('--tt-cell-bg') !== bg) cell.style.setProperty('--tt-cell-bg', bg);
        } else if (cell.style.getPropertyValue('--tt-cell-bg')) {
          cell.style.removeProperty('--tt-cell-bg');
        }
        if (bg) hasColor = true;
        let a = entry ? latestValue([colRec('colAlign', j), rowAlign, cellAlignAt(i, j)]) : null;
        if (ALIGNS.indexOf(a) === -1) a = null;
        setAttr(cell, 'data-tt-align', a);
        this.cellState.set(cell, { bg, align: a, span: cell.getAttribute('data-tt-span'), mh: cell.getAttribute('data-tt-mh') });
      });
      this.cellState.set(tr, true);
    });
    cl.toggle('tt-has-color', hasColor);
    this.applyDiag(table, entry && entry.diag && r ? diagParts(r.t.header[0] || '') : null);
    this.syncWrap(table);
    this.tableState.set(table, Array.from(cl).filter((c) => c.startsWith('tt-')));
    this.watchTable(table);
    this.schedulePlace(table, place);
  }

  /** 监听表格自身的属性变化（Obsidian 重新渲染单元格时可能重置 class / style），发现被改动就重新应用。 */
  watchTable(table) {
    if (this.tableWatch.has(table)) return;
    const win = table.ownerDocument.defaultView || window;
    const mo = new win.MutationObserver(() => this.queue(table));
    mo.observe(table, { attributes: true, subtree: true, attributeFilter: ['class', 'style', 'data-tt-bg', 'data-tt-align', 'colspan', 'rowspan', 'data-tt-mh', 'data-tt-span', 'data-tt-diag'] });
    this.tableWatch.set(table, mo);
  }

  unwatchTable(table) {
    const mo = this.tableWatch.get(table);
    if (mo) { mo.disconnect(); this.tableWatch.delete(table); }
  }

  /* ---------------- 超出限制行宽 ---------------- */

  /** 这张表是否允许超出限制行宽：表格自己的设置优先，否则跟随全局设置。 */
  breakoutWanted(entry) {
    return entry && entry.breakout != null ? !!entry.breakout : !!this.settings.breakout;
  }

  /**
   * 找出表格所在的正文栏、外层块（要加宽的元素）和编辑区。
   * 只处理正文里的表格：标注框、列表、引用、嵌入笔记里的表格不超出，免得撑乱这些块。
   */
  breakoutContext(table) {
    if (!table.isConnected || table.closest('.callout, .markdown-embed, .internal-embed, li, blockquote, .print, .popover')) return null;
    let col = table.closest('.cm-content');
    let pane = col && col.closest('.cm-scroller');
    if (!col) {
      col = table.closest('.markdown-preview-sizer');
      pane = col && col.closest('.markdown-preview-view');
    }
    if (!col || !pane) return null;
    let wrap = table;
    while (wrap.parentElement && wrap.parentElement !== col) wrap = wrap.parentElement;
    if (wrap.parentElement !== col || wrap === table) return null;
    if (!wrap.matches('.cm-table-widget, .cm-embed-block, .el-table')) return null;
    return { col, pane, wrap };
  }

  clearBreakout(table, wrap) {
    for (const w of [this.boWrap.get(table), wrap]) {
      if (!w) continue;
      w.classList.remove('tt-bo', 'tt-bo-scroll', 'tt-bo-end', 'tt-bo-mid');
      w.style.removeProperty('--tt-bo-ml');
      w.style.removeProperty('--tt-bo-w');
    }
    this.boWrap.delete(table);
    table.removeAttribute('data-tt-bo');
  }

  /**
   * 让放不下的表格超出正文栏：先在允许的最大宽度里让表格自然排版，量出需要的宽度；
   * 比正文栏宽（或位置选了「靠编辑栏左 / 右侧」）才真正超出，并按表格位置决定放在哪里。
   * 返回 true 表示已按超出处理，否则调用方按普通表格位置处理。
   */
  layoutBreakout(table, place) {
    const ctx = this.breakoutContext(table);
    if (!ctx) { this.clearBreakout(table); return false; }
    const { col, pane, wrap } = ctx;
    const win = table.ownerDocument.defaultView || window;
    // 打印 / 导出 PDF 期间样式会把超出取消，此时不要重新测量，否则打印完表格就不再超出了
    if (win.matchMedia && win.matchMedia('print').matches) return this.boWrap.get(table) === wrap;
    this.observeBreakout(table, ctx);
    table.setAttribute('data-tt-bo', 'want');
    const prev = this.boWrap.get(table);
    if (prev && prev !== wrap) this.clearBreakout(table);
    const px = (v) => parseFloat(v) || 0;
    const giveUp = () => { this.clearBreakout(table, wrap); table.setAttribute('data-tt-bo', 'want'); return false; };

    // 1. 不加宽时的状态：外层块的位置、它留给表格的空间，以及正文、编辑区的范围
    wrap.classList.remove('tt-bo', 'tt-bo-scroll', 'tt-bo-end', 'tt-bo-mid');
    const ws = win.getComputedStyle(wrap);
    const r0 = wrap.getBoundingClientRect();
    // 外层块自带的内边距（实时预览的表格四周留了 16px 给增删行列的按钮和拖动手柄），不算表格的空间
    const chromeL = px(ws.paddingLeft) + px(ws.borderLeftWidth);
    const chromeR = px(ws.paddingRight) + px(ws.borderRightWidth);
    const base = r0.left - px(ws.marginLeft); // 外层块 margin-left 为 0 时的左边位置
    const natAvail = wrap.clientWidth - px(ws.paddingLeft) - px(ws.paddingRight); // 原来留给表格的宽度
    const text = this.textEdges(col, win);
    const ps = win.getComputedStyle(pane);
    const pr = pane.getBoundingClientRect();
    const outerL = pr.left + pane.clientLeft;
    const outerR = outerL + pane.clientWidth;
    const paneL = outerL + px(ps.paddingLeft);
    const paneR = outerR - px(ps.paddingRight);
    // 表格本身能放的范围：编辑区内容区；按钮所在的内边距可以伸进编辑区的留白，但不能超出编辑区
    const minL = Math.max(paneL, outerL + chromeL);
    const maxR = Math.min(paneR, outerR - chromeR);
    const pct = Math.min(100, Math.max(30, Number(this.settings.breakoutMax) || 100));
    const room = maxR - minL;
    const maxW = Math.min(room, Math.max(natAvail, Math.floor((paneR - paneL) * pct / 100)));
    const paneSide = place === 'pane-left' || place === 'pane-right';
    if (maxW <= natAvail + 1 && !paneSide) return giveUp();

    // 2. 在最大宽度里让表格自然排版，量出它需要多宽
    const apply = (tableL, w) => {
      wrap.style.setProperty('--tt-bo-ml', (tableL - chromeL - base).toFixed(2) + 'px');
      wrap.style.setProperty('--tt-bo-w', (w + chromeL + chromeR).toFixed(2) + 'px');
    };
    apply(minL, maxW);
    wrap.classList.add('tt-bo');
    const tw = table.getBoundingClientRect().width;
    if (tw <= natAvail + 1 && !paneSide) return giveUp();

    // 3. 按位置放表格本身：默认左边和正文对齐往右扩，放不下再往左挪；始终不出编辑区
    let w = Math.min(Math.ceil(tw), maxW);
    // 表格左边应该在哪（按表格实际宽度 tw0 算，靠右 / 居中才对得齐）
    const want = (tw0) => {
      const clamp = (x) => Math.max(minL, Math.min(x, maxR - tw0));
      if (place === 'pane-left') return minL;
      if (place === 'pane-right') return maxR - tw0;
      if (place === 'center') return clamp((text.l + text.r) / 2 - tw0 / 2);
      if (place === 'right') return clamp(text.r - tw0);
      return clamp(text.l);
    };
    apply(want(w), w);
    // 4. 按实际结果校正：还有横向滚动条就把外层再放宽一点（按钮等可能伸出表格），表格位置有偏差就挪回来
    for (let k = 0; k < 3; k++) {
      const over = wrap.scrollWidth - wrap.clientWidth;
      if (over > 0.5 && w + over <= room + 0.5) { w += over; apply(want(w), w); continue; }
      const tr = table.getBoundingClientRect();
      const dx = want(Math.min(tr.width, w)) - tr.left;
      if (Math.abs(dx) > 0.5) {
        const ml = parseFloat(wrap.style.getPropertyValue('--tt-bo-ml')) || 0;
        wrap.style.setProperty('--tt-bo-ml', (ml + dx).toFixed(2) + 'px');
        continue;
      }
      break;
    }
    wrap.classList.toggle('tt-bo-scroll', tw > w + 1 && wrap.classList.contains('el-table'));
    this.boWrap.set(table, wrap);
    table.setAttribute('data-tt-bo', 'on');
    return true;
  }

  /** 正文文字的左右边界：实时预览按正文行，阅读视图按正文栏的内容区。 */
  textEdges(col, win) {
    const line = col.querySelector(':scope > .cm-line');
    const el = line || col;
    const cs = win.getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      l: r.left + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.paddingLeft) || 0),
      r: r.right - (parseFloat(cs.borderRightWidth) || 0) - (parseFloat(cs.paddingRight) || 0),
    };
  }

  /** 编辑区、正文栏或表格本身大小变化（侧边栏、窗口、切换限制行宽、编辑内容）时重新排版。 */
  observeBreakout(table, ctx) {
    if (!this.boRO) {
      const RO = (table.ownerDocument.defaultView || window).ResizeObserver;
      if (!RO) return;
      this.boROWin = table.ownerDocument.defaultView || window;
      this.boRO = new RO((entries) => {
        for (const en of entries) {
          const el = en.target;
          if (el.tagName === 'TABLE') this.boPending.add(el);
          else el.querySelectorAll('table[data-tt-bo]').forEach((tb) => this.boPending.add(tb));
        }
        if (this.boFrame) return;
        const first = entries[0] && entries[0].target;
        const win = (first && first.ownerDocument && first.ownerDocument.defaultView) || window;
        this.boFrameWin = win;
        this.boFrame = win.requestAnimationFrame(() => {
          this.boFrame = 0;
          const list = Array.from(this.boPending);
          this.boPending.clear();
          for (const tb of list) {
            if (!tb.isConnected || !tb.hasAttribute('data-tt-bo')) continue;
            if (this.drag && this.drag.table === tb) continue; // 拖列宽时不挪表格，松手后再排
            this.fixPlace(tb, this.placeOf.get(tb) || 'auto');
          }
        });
      });
    }
    for (const el of [table, ctx.col, ctx.pane]) {
      if (this.boObserved.has(el)) continue;
      this.boObserved.add(el);
      this.boRO.observe(el);
    }
  }

  /* ---------------- 表格位置 ---------------- */

  schedulePlace(table, place) {
    const win = table.ownerDocument.defaultView || window;
    win.requestAnimationFrame(() => { if (!this.stopped) this.fixPlace(table, place); });
  }

  /**
   * 表格位置：先只给表格加外边距；如果实际位置不对（外面包着按表格宽度收缩的容器），
   * 就从里往外给这些容器也加上居中 / 靠右，直到表格位置正确。
   */
  fixPlace(table, place) {
    const old = this.placeFrames.get(table) || [];
    old.forEach((el) => el.classList.remove('tt-place-frame', 'tt-pf-left', 'tt-pf-center', 'tt-pf-right', 'tt-pf-block'));
    this.placeFrames.delete(table);
    this.placeOf.set(table, place);
    // 超出限制行宽：放得下就照常，放不下（或选了靠编辑栏左右）就超出
    if (this.boWanted.get(table) && table.isConnected) {
      if (this.layoutBreakout(table, place)) return;
    } else {
      this.clearBreakout(table);
    }
    // 没有超出时，「靠编辑栏左 / 右侧」按靠左 / 靠右处理
    if (place === 'pane-left') place = 'left';
    else if (place === 'pane-right') place = 'right';
    if (!table.isConnected || !place || place === 'auto') return;
    const host = table.closest('.cm-content, .markdown-preview-section, .markdown-preview-sizer, .callout-content, .markdown-embed-content')
      || table.closest('.markdown-rendered, .markdown-source-view');
    if (!host) return;
    const win = table.ownerDocument.defaultView || window;
    const fits = () => {
      const hr = host.getBoundingClientRect();
      const hs = win.getComputedStyle(host);
      const left = hr.left + (parseFloat(hs.paddingLeft) || 0);
      const right = hr.right - (parseFloat(hs.paddingRight) || 0);
      const tr = table.getBoundingClientRect();
      if (tr.width >= right - left - 2) return true; // 表格和页面一样宽，无所谓位置
      const lg = tr.left - left;
      const rg = right - tr.right;
      if (place === 'center') return Math.abs(lg - rg) <= 2;
      if (place === 'right') return rg <= 2;
      return lg <= 2;
    };
    if (fits()) return;
    const frames = [];
    for (let el = table.parentElement; el && el !== host && host.contains(el); el = el.parentElement) {
      el.classList.add('tt-place-frame', 'tt-pf-' + place);
      if (/^inline/.test(win.getComputedStyle(el).display)) el.classList.add('tt-pf-block');
      frames.push(el);
      if (fits()) break;
    }
    this.placeFrames.set(table, frames);
  }

  /** 找出 DOM 表格对应的源码表格：{ path, t, tables } */
  resolve(table) {
    const pi = this.ppInfo.get(table);
    if (pi && pi.text != null) {
      const tables = getTables(pi.text);
      const tb = tables.find((x) => x.start === pi.line) || findTableAtLine(tables, pi.line, 1);
      return tb ? { path: pi.path, t: tb, tables } : null;
    }
    const live = this.resolveLive(table);
    if (live) {
      // 接下来可能要按行号改设置，先让已有的记录跟上最新内容
      const e = this.latestViewFor(live.path) === live.view ? this.store.find(live.path, live.t, live.tables) : null;
      if (e && this.store.sync(live.path, e, live.t, live.tables)) this.refreshSame(live, table);
      return live;
    }
    if (pi) this.resolveAsync(table, pi);
    return null;
  }

  resolveLive(table) {
    if (!table.closest('.markdown-source-view.is-live-preview')) return null;
    if (table.closest('.markdown-embed, .internal-embed')) return null;
    const view = this.viewFor(table);
    if (!view || !view.file) return null;
    const cm = view.editor && view.editor.cm;
    if (!cm || !cm.contentDOM || !cm.contentDOM.contains(table)) return null;
    let pos;
    try { pos = cm.posAtDOM(table); } catch (e) { return null; }
    const doc = cm.state.doc;
    const line = doc.lineAt(pos).number - 1;
    let tables = this.docTables.get(doc);
    if (!tables) { tables = parseTables(doc.toString()); this.docTables.set(doc, tables); }
    let tb = null;
    const callout = table.closest('.callout');
    if (callout && !table.closest('.cm-table-widget')) {
      const k = Array.from(callout.querySelectorAll('table')).indexOf(table);
      tb = tables.filter((x) => x.start >= line)[k] || null;
    } else {
      tb = findTableAtLine(tables, line, 1);
    }
    return tb ? { path: view.file.path, t: tb, tables, view } : null;
  }

  resolveAsync(table, pi) {
    if (pi.loading) return;
    pi.loading = true;
    const f = this.app.vault.getAbstractFileByPath(pi.path);
    if (!(f instanceof TFile)) return;
    this.app.vault.cachedRead(f).then((text) => {
      const row = table.rows[0];
      if (!row) return;
      const loose = Array.from(row.cells).map((c) => looseText(c.textContent || '')).join('|');
      const tb = parseTables(text).find((x) => x.loose === loose);
      if (tb) { pi.text = text; pi.line = tb.start; this.processTable(table, true); }
    }).catch(() => {});
  }

  viewFor(el) {
    let found = null;
    this.app.workspace.iterateAllLeaves((leaf) => {
      const v = leaf.view;
      if (!found && v instanceof MarkdownView && v.containerEl.contains(el)) found = v;
    });
    return found;
  }

  editingViewFor(path) {
    let found = null;
    this.app.workspace.iterateAllLeaves((leaf) => {
      const v = leaf.view;
      if (!found && v instanceof MarkdownView && v.file && v.file.path === path
        && typeof v.getMode === 'function' && v.getMode() === 'source') found = v;
    });
    return found;
  }

  /** 内容最新的编辑视图：同一篇笔记开在两个分栏时，以刚编辑过的那个为准，另一个可能稍后才更新。 */
  latestViewFor(path) {
    const v = this.lastEdited;
    if (v && v.file && v.file.path === path && v.containerEl && v.containerEl.isConnected
      && typeof v.getMode === 'function' && v.getMode() === 'source') return v;
    return this.editingViewFor(path);
  }

  measure(table) {
    const row = this.widthRowOf(table);
    if (!row) return [];
    const cells = Array.from(row.cells);
    const out = cells.map((c) => Math.round(c.getBoundingClientRect().width));
    // 没有不含合并的行时：合并格子的宽度平分给它跨过的列
    cells.forEach((c, j) => {
      if (c.hasAttribute('data-tt-mh')) out[j] = null;
      else if (c.colSpan > 1) { const w = Math.round(out[j] / c.colSpan); for (let k = 0; k < c.colSpan; k++) out[j + k] = w; }
    });
    return out.map((w) => (w == null ? this.settings.defaultWidth : w));
  }

  /**
   * 设列宽用的行：浏览器的固定列宽只看第一行，第一行没有合并就用它；
   * 第一行有合并时改用第一行没有合并的行，并让表格按内容排版（每列的最小 / 最大宽度锁死，效果一样）。
   */
  widthRowOf(table) {
    const first = table.rows[0];
    if (!first) return null;
    const clean = (row) => Array.from(row.cells).every((c) => !c.hasAttribute('data-tt-mh') && !c.hasAttribute('data-tt-span'));
    if (clean(first)) return first;
    const rows = Array.from(table.rows);
    const n = Math.max(...rows.map((x) => x.cells.length));
    return rows.find((x) => x.cells.length === n && clean(x)) || rows[0];
  }

  applyWidths(table, widths, dragging) {
    const row = this.widthRowOf(table);
    if (!row) return;
    // 别的行上次设过的宽度清掉（合并改变后设宽度的行可能换了）；拖动过程中行不会换，不用每一步都查一遍
    for (const tr of dragging ? [] : Array.from(table.rows)) {
      if (tr === row) continue;
      for (const c of Array.from(tr.cells)) {
        if (!c.style.width) continue;
        ['width', 'min-width', 'max-width', '--tt-pct'].forEach((p) => c.style.removeProperty(p));
      }
    }
    table.classList.toggle('tt-layout-auto', row !== table.rows[0]);
    const cells = row.cells;
    let total = 0;
    for (let i = 0; i < cells.length; i++) {
      const raw = widths[i] == null ? this.settings.defaultWidth : widths[i];
      const w = Math.max(16, Math.round(raw));
      const px = w + 'px';
      const st = cells[i].style;
      if (st.width !== px) { st.width = px; st.minWidth = px; st.maxWidth = px; }
      total += w;
    }
    // 打印时如果比纸宽，按这些比例缩到纸张宽度（见 styles 里的 @media print）
    for (let i = 0; i < cells.length; i++) {
      const w = Math.max(16, Math.round(widths[i] == null ? this.settings.defaultWidth : widths[i]));
      const pct = (w / total * 100).toFixed(4) + '%';
      if (cells[i].style.getPropertyValue('--tt-pct') !== pct) cells[i].style.setProperty('--tt-pct', pct);
    }
    if (table.style.getPropertyValue('--tt-total') !== total + 'px') table.style.setProperty('--tt-total', total + 'px');
    table.classList.add('tt-sized'); // 表格总宽由样式表按 --tt-total 设置
    // 旧版本直接写在表格上的宽度清掉
    if (table.style.width) { table.style.removeProperty('width'); table.style.removeProperty('min-width'); }
    this.syncWrap(table);
  }

  /**
   * 阅读视图里表格外面那层 .el-table 的样式（横向滚动、冻结滚动框、宽松行距的上下间距）
   * 由这里加的 class 控制，不用 CSS 父选择器。
   */
  syncWrap(table) {
    const w = table.parentElement;
    if (!w || !w.classList || !w.classList.contains('el-table')) return;
    const cl = table.classList;
    w.classList.toggle('tt-wrap-sized', cl.contains('tt-sized'));
    w.classList.toggle('tt-wrap-frz', cl.contains('tt-frz-row') || cl.contains('tt-frz-col'));
    w.classList.toggle('tt-wrap-roomy', cl.contains('tt-adjusted') && (cl.contains('tt-d-c') || cl.contains('tt-d-s')));
  }

  clearWidths(table) {
    table.classList.remove('tt-sized', 'tt-layout-auto');
    this.syncWrap(table);
    ['width', 'min-width', '--tt-total'].forEach((p) => table.style.removeProperty(p));
    for (const tr of Array.from(table.rows)) {
      for (const c of Array.from(tr.cells)) {
        if (!c.style.width && !c.style.getPropertyValue('--tt-pct')) continue;
        c.style.removeProperty('width');
        c.style.removeProperty('min-width');
        c.style.removeProperty('max-width');
        c.style.removeProperty('--tt-pct');
      }
    }
  }

  /** 合并单元格：左上角的格子设 rowspan / colspan，被盖住的格子隐藏（文字不动，仍兼容 Obsidian 的编辑）。 */
  applyMerges(table, model) {
    this.mergeModels.set(table, model && model.regions.length ? model : null);
    Array.from(table.rows).forEach((tr, i) => {
      Array.from(tr.cells).forEach((cell, j) => {
        const m = model ? model.at(i, j) : null;
        const span = m && m.owner ? (m.reg.r1 - m.reg.r0 + 1) + 'x' + (m.reg.c1 - m.reg.c0 + 1) : null;
        if (span) {
          const rs = m.reg.r1 - m.reg.r0 + 1;
          const cs = m.reg.c1 - m.reg.c0 + 1;
          if (cell.rowSpan !== rs) cell.rowSpan = rs;
          if (cell.colSpan !== cs) cell.colSpan = cs;
          setAttr(cell, 'data-tt-span', span);
        } else if (cell.hasAttribute('data-tt-span')) {
          cell.removeAttribute('rowspan');
          cell.removeAttribute('colspan');
          cell.removeAttribute('data-tt-span');
        }
        setAttr(cell, 'data-tt-mh', m && m.covered ? '1' : null);
      });
    });
    table.classList.toggle('tt-merged', !!(model && model.regions.length));
  }

  /** 斜线表头：左上角格子画斜线，左下 / 右上各显示一段标题（编辑时恢复原文）。 */
  applyDiag(table, d) {
    const c = table.rows[0] && table.rows[0].cells[0];
    this.diagState.set(table, d);
    if (!c) return;
    setAttr(c, 'data-tt-diag', d ? '1' : null);
    setAttr(c, 'data-tt-da', d ? d.a : null);
    setAttr(c, 'data-tt-db', d ? d.b : null);
  }

  clearTable(table) {
    this.unwatchTable(table);
    this.boWanted.delete(table);
    this.fixPlace(table, 'auto');
    this.clearBreakout(table);
    this.tableState.delete(table);
    this.clearWidths(table);
    this.applyMerges(table, null);
    this.applyDiag(table, null);
    table.classList.remove('tt-managed', 'tt-hrow', 'tt-hcol', 'tt-adjusted', 'tt-va-middle', 'tt-va-top',
      'tt-frz-row', 'tt-frz-col', 'tt-has-color', 'tt-merged',
      ...DENSITIES.map((d) => 'tt-d-' + d), ...STYLES.map((x) => 'tt-st-' + x), ...PLACES.map((x) => 'tt-place-' + x));
    this.syncWrap(table);
    table.removeAttribute('data-tt-nw');
    for (const c of COLORS) table.removeAttribute('data-tt-c-' + c);
    for (const tr of Array.from(table.rows)) {
      tr.removeAttribute('data-tt-align');
      tr.removeAttribute('data-tt-color');
      delete tr.dataset.ttc;
      for (const c of Array.from(tr.cells)) {
        c.removeAttribute('data-tt-bg');
        c.removeAttribute('data-tt-align');
        c.style.removeProperty('--tt-cell-bg');
        delete c.dataset.ttc;
      }
    }
    table.dataset.ttState = '';
  }

  /**
   * 若干列内容的自然宽度（不换行时的宽度），用于「适应内容」。返回 { 列号: 宽度 }。
   * 先读完所有样式，再一次放进页面、一次量完：逐格「放进去就量」会让浏览器反复重新排版，大表格要卡好几秒。
   */
  naturalWidths(table, cols) {
    const doc = table.ownerDocument;
    const win = doc.defaultView;
    const px = (v) => parseFloat(v) || 0;
    const jobs = [];
    const frag = doc.createDocumentFragment();
    for (const row of Array.from(table.rows)) {
      for (const col of cols) {
        const cell = row.cells[col];
        if (!cell || cell.hasAttribute('data-tt-mh') || cell.colSpan > 1) continue;
        const cs = win.getComputedStyle(cell);
        const wrap = doc.createElement('div');
        wrap.style.font = cs.font;
        wrap.style.letterSpacing = cs.letterSpacing;
        for (const ch of Array.from(cell.childNodes)) wrap.appendChild(ch.cloneNode(true));
        frag.appendChild(wrap);
        let extra = px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
        const inner = cell.querySelector(':scope > .table-cell-wrapper');
        if (inner) {
          const ics = win.getComputedStyle(inner);
          extra += px(ics.paddingLeft) + px(ics.paddingRight);
        }
        jobs.push({ col, wrap, extra });
      }
    }
    const box = doc.createElement('div');
    box.className = 'tt-measure';
    box.appendChild(frag);
    doc.body.appendChild(box);
    const max = {};
    for (const c of cols) max[c] = 0;
    for (const x of jobs) max[x.col] = Math.max(max[x.col], x.wrap.getBoundingClientRect().width + x.extra);
    box.remove();
    const s = this.settings;
    for (const c of cols) max[c] = Math.min(s.maxAutoWidth, Math.max(s.minWidth, Math.ceil(max[c]) + 4));
    return max;
  }

  /* ---------------- 鼠标：列宽拖动 ---------------- */

  hitTest(e) {
    const tgt = e.target;
    if (!tgt || tgt.nodeType !== 1 || !tgt.closest) return null;
    let table = tgt.closest('table');
    if (!table) {
      const wrap = tgt.closest('.el-table, .cm-table-widget, .table-wrapper');
      table = wrap && wrap.querySelector('table');
    }
    if (!table || !this.contextOf(table)) return null;
    const row = this.widthRowOf(table);
    if (!row) return null;
    const tr = table.getBoundingClientRect();
    if (e.clientY < tr.top - 2 || e.clientY > tr.bottom + 2) return null;
    const cells = row.cells;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i].hasAttribute('data-tt-mh')) continue;
      const r = cells[i].getBoundingClientRect();
      if (Math.abs(e.clientX - r.right) <= HIT_ZONE) return { table, col: i + Math.max(1, cells[i].colSpan) - 1, x: r.right };
    }
    return null;
  }

  onPointerMove(e) {
    if (this.drag) { this.onDragMove(e); return; }
    if (this.settings.crosshair || this.xh) this.updateCrosshair(e);
    if (e.pointerType === 'touch' || e.buttons) { this.hideHover(); return; }
    const hit = this.hitTest(e);
    if (!hit) this.hideHover();
    else {
      this.hover = hit;
      this.showLine(hit.table, hit.x);
      this.markHover(e.target);
    }
    this.updateTableBtn(e);
  }

  showLine(table, x) {
    const doc = table.ownerDocument;
    const u = this.getUI(doc);
    const tr = this.visibleRect(table);
    const sc = table.closest('.markdown-preview-view, .cm-scroller, .markdown-embed-content');
    const cr = sc ? sc.getBoundingClientRect() : { top: 0, bottom: doc.defaultView.innerHeight };
    const top = Math.max(tr.top, cr.top);
    const bottom = Math.min(tr.bottom, cr.bottom);
    u.line.style.left = Math.round(x) + 'px';
    u.line.style.top = Math.round(top) + 'px';
    u.line.style.height = Math.max(0, Math.round(bottom - top)) + 'px';
    u.line.classList.add('is-visible');
  }

  /** 只给鼠标下的那一格换成「调整列宽」光标：标在整个页面上的话，每次进出边框都要重算全页样式，大表格会掉帧。 */
  markHover(tgt) {
    const cell = tgt && tgt.closest('td, th');
    const el = cell || tgt;
    if (this.hoverEl === el) return;
    if (this.hoverEl) { this.hoverEl.removeAttribute('data-tt-rz'); this.hoverEl.removeAttribute('data-tt-rz-box'); }
    this.hoverEl = el || null;
    if (el) el.setAttribute(cell ? 'data-tt-rz' : 'data-tt-rz-box', '');
  }

  hideHover() {
    if (!this.hover) return;
    const doc = this.hover.table.ownerDocument;
    this.hover = null;
    this.markHover(null);
    const u = this.ui.get(doc);
    if (u) u.line.classList.remove('is-visible');
  }

  showTip(doc, x, y, text) {
    const u = this.getUI(doc);
    u.tip.textContent = text;
    u.tip.style.left = Math.round(x + 14) + 'px';
    u.tip.style.top = Math.round(y - 30) + 'px';
    u.tip.classList.add('is-visible');
  }

  stop(e) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  swallow(e) {
    if (this.drag || Date.now() < this.swallowUntil) this.stop(e);
  }

  onPointerDown(e) {
    const tgt = e.target;
    if (tgt && tgt.nodeType === 1 && !tgt.closest('.tt-color-pop')) this.hideColorPop();
    if (e.pointerType === 'touch') { this.onTouch(e); return; }
    if (e.button !== 0) return;
    const hit = this.hitTest(e);
    if (!hit) { this.rememberCell(e); return; }
    this.stop(e);
    this.swallowUntil = Date.now() + 600;

    const now = Date.now();
    const ld = this.lastDown;
    if (ld && ld.table === hit.table && ld.col === hit.col && now - ld.t < DBL_CLICK_MS) {
      this.lastDown = null;
      const cols = e.shiftKey ? this.measure(hit.table).map((_, i) => i) : [hit.col];
      this.fitColumns(hit.table, cols);
      return;
    }
    this.lastDown = { table: hit.table, col: hit.col, t: now };

    const r = this.resolve(hit.table);
    if (!r) { new Notice(t('unresolved')); return; }
    const widths = this.measure(hit.table);
    const wasSized = hit.table.classList.contains('tt-sized');
    this.drag = {
      table: hit.table, col: hit.col, r,
      startX: e.clientX, startW: widths[hit.col],
      widths, orig: widths.slice(), wasSized, moved: false,
    };
    this.applyWidths(hit.table, widths);
    hit.table.ownerDocument.body.classList.add('tt-dragging');
    this.showTip(hit.table.ownerDocument, e.clientX, e.clientY, widths[hit.col] + ' px');
  }

  /** 触屏没有悬停：点一下表格就显示 ⋯ 按钮，点别处收起。 */
  onTouch(e) {
    const tgt = e.target;
    if (!tgt || tgt.nodeType !== 1 || !tgt.closest || tgt.closest('.tt-table-btn, .tt-sel-bar, .tt-color-pop, .menu')) return;
    const table = tgt.closest('table');
    if (!table || !this.contextOf(table)) { this.hideBtn(); return; }
    this.rememberCell(e);
    this.showBtn(table);
  }

  /** 记住最后点击的单元格，作为「本行 / 本列」的对象。 */
  rememberCell(e) {
    const tgt = e.target;
    if (!tgt || tgt.nodeType !== 1 || !tgt.closest) return;
    const cell = tgt.closest('td, th');
    const table = cell && cell.closest('table');
    if (!table || !this.contextOf(table)) return;
    const r = this.resolve(table);
    this.currentCell = {
      table, row: cell.parentElement.rowIndex, col: cell.cellIndex,
      path: r ? r.path : null, start: r ? r.t.start : -1,
    };
  }

  onDragMove(e) {
    const d = this.drag;
    const w = Math.min(4000, Math.max(this.settings.minWidth, Math.round(d.startW + e.clientX - d.startX)));
    if (w !== d.widths[d.col]) {
      d.widths[d.col] = w;
      d.moved = true;
      this.applyWidths(d.table, d.widths, true);
    }
    // 标题行有合并时，被盖住的格子没有位置，要看设列宽的那一行
    const row = this.widthRowOf(d.table);
    const cell = row && row.cells[d.col];
    const hidden = !cell || cell.hasAttribute('data-tt-mh');
    this.showLine(d.table, hidden ? e.clientX : cell.getBoundingClientRect().right);
    this.showTip(d.table.ownerDocument, e.clientX, e.clientY, w + ' px');
  }

  onPointerUp(e) {
    this.scheduleSelCheck();
    const d = this.drag;
    if (!d) return;
    this.stop(e);
    this.endDrag();
    this.swallowUntil = Date.now() + 400;
    if (!d.moved) {
      if (!d.wasSized) this.clearWidths(d.table);
      return;
    }
    this.beginUndo(d.r.path, 'uWidth');
    this.store.patch(d.r.path, d.r.t, d.r.tables, { widths: d.widths });
    this.processTable(d.table, true);
    this.refreshSame(d.r, d.table);
  }

  cancelDrag() {
    const d = this.drag;
    if (!d) return;
    this.endDrag();
    if (d.wasSized) this.applyWidths(d.table, d.orig);
    else this.clearWidths(d.table);
  }

  endDrag() {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.table.hasAttribute('data-tt-bo')) this.schedulePlace(d.table, this.placeOf.get(d.table) || 'auto');
    const doc = d.table.ownerDocument;
    doc.body.classList.remove('tt-dragging');
    const u = this.ui.get(doc);
    if (u) u.tip.classList.remove('is-visible');
    this.hideHover();
  }

  /** 右键列边框：这一列相关的操作 + 列宽操作。 */
  onContextMenu(e) {
    const hit = this.hitTest(e);
    if (!hit) return;
    this.stop(e);
    const { table, col } = hit;
    const pos = { x: e.clientX, y: e.clientY };
    const r = this.resolve(table);
    const entry = r ? this.store.find(r.path, r.t, r.tables) : null;
    const menu = new Menu();
    menu.addItem((i) => i.setTitle(t('fitCol')).setIcon('arrow-left-right').onClick(() => this.fitColumns(table, [col])));
    if (r) {
      const wraps = this.colWraps(entry, colKeys(r.t)[col], table.classList.contains('tt-sized'));
      menu.addItem((i) => checked(i.setTitle(t('wrapThisCol')).setIcon('wrap-text'), wraps)
        .onClick(() => this.setColField(table, 'colWrap', [col], !wraps)));
      menu.addItem((i) => i.setTitle(t('colorThisCol')).setIcon('palette')
        .onClick(() => setTimeout(() => this.openColorPop(table, { label: t('alignColN', { n: col + 1, name: this.shortName(table, col) }), kind: 'cols', idx: [col] }, pos), 0)));
      menu.addSeparator();
      menu.addItem((i) => i.setTitle(t('sortThisAsc')).setIcon('arrow-up-narrow-wide').onClick(() => this.sortTable(table, col, 'asc')));
      menu.addItem((i) => i.setTitle(t('sortThisDesc')).setIcon('arrow-down-wide-narrow').onClick(() => this.sortTable(table, col, 'desc')));
    }
    menu.addSeparator();
    this.addWidthItems(menu, table);
    menu.showAtMouseEvent(e);
  }

  addWidthItems(menu, table, entry) {
    menu.addItem((i) => i.setTitle(t('fitAll')).setIcon('table')
      .onClick(() => this.fitColumns(table, this.measure(table).map((_, k) => k))));
    menu.addItem((i) => i.setTitle(t('distribute')).setIcon('columns')
      .onClick(() => this.distribute(table)));
    if (entry === undefined || (entry && entry.widths)) {
      menu.addItem((i) => i.setTitle(t('resetWidths')).setIcon('rotate-ccw')
        .onClick(() => this.resetWidths(table)));
    }
  }

  /** 关掉当前菜单后在同一位置打开下一级菜单。build 返回 Menu。 */
  sub(build, pos) {
    setTimeout(() => {
      const m = build();
      if (m) m.showAtPosition(pos);
    }, 0);
  }

  /* ---------------- ⋯ 表格菜单 ---------------- */

  updateTableBtn(e) {
    const tgt = e.target;
    if (!tgt || tgt.nodeType !== 1 || !tgt.closest) return;
    const u = this.ui.get(tgt.ownerDocument);
    if (u && (u.btn.contains(tgt) || u.bar.contains(tgt))) { this.cancelBtnHide(); return; }
    const table = tgt.closest('table');
    if (table && this.contextOf(table)) { this.showBtn(table); return; }
    this.scheduleBtnHide();
  }

  showBtn(table) {
    this.cancelBtnHide();
    this.btnTable = table;
    this.positionBtn();
  }

  /** 表格所在的内部滚动框（冻结或很宽时表格在框内滚动），没有则返回 null。 */
  scrollBoxOf(table) {
    const doc = table.ownerDocument;
    const win = doc.defaultView;
    const stop = table.closest('.markdown-preview-view, .cm-scroller, .markdown-embed-content');
    for (let el = table.parentElement; el && el !== stop && el !== doc.body; el = el.parentElement) {
      const cs = win.getComputedStyle(el);
      const scrolls = /(auto|scroll)/.test(cs.overflowX + ' ' + cs.overflowY);
      if (scrolls && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) return el;
    }
    return null;
  }

  /** 表格当前可见部分的矩形：表格本身与内部滚动框的交集。 */
  visibleRect(table) {
    const r = table.getBoundingClientRect();
    const box = this.scrollBoxOf(table);
    if (!box) return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    const b = box.getBoundingClientRect();
    return {
      left: Math.max(r.left, b.left),
      top: Math.max(r.top, b.top),
      right: Math.min(r.right, b.right),
      bottom: Math.min(r.bottom, b.bottom),
    };
  }

  positionBtn() {
    const table = this.btnTable;
    if (!table || !table.isConnected) { this.hideBtn(); return; }
    const u = this.getUI(table.ownerDocument);
    // 固定在表格「可见区域」的左上角：表格在冻结 / 横向滚动框里滚动时按钮不跟着动
    const r = this.visibleRect(table);
    const sc = table.closest('.markdown-preview-view, .cm-scroller, .markdown-embed-content');
    const cr = sc ? sc.getBoundingClientRect() : { top: 0, left: 0 };
    const size = (table.ownerDocument.body.classList.contains('is-mobile') ? 34 : 22) + 4;
    const left = Math.max(cr.left + 2, r.left - size);
    // 长表格往下滚、左上角已经看不见时，按钮停在可见区域顶端，不用滚回去
    const top = Math.max(r.top - size, cr.top + 4);
    if (r.bottom < top + size) { u.btn.classList.remove('is-visible'); return; }
    u.btn.style.left = Math.round(left) + 'px';
    u.btn.style.top = Math.round(top) + 'px';
    u.btn.classList.add('is-visible');
  }

  scheduleBtnHide() {
    if (!this.btnTable || this.btnHideTimer) return;
    this.btnHideTimer = setTimeout(() => { this.btnHideTimer = 0; this.hideBtn(); }, 450);
  }

  cancelBtnHide() {
    if (this.btnHideTimer) { clearTimeout(this.btnHideTimer); this.btnHideTimer = 0; }
  }

  hideBtn() {
    const table = this.btnTable;
    this.btnTable = null;
    for (const u of this.ui.values()) u.btn.classList.remove('is-visible');
    return table;
  }

  openTableMenu(table, at) {
    if (!table || !table.isConnected) return;
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    const e = this.store.find(r.path, r.t, r.tables);
    const s = this.settings;
    const hrow = !!this.effective(e, 'headerRow', s.headerRow);
    const hcol = !!this.effective(e, 'headerCol', s.headerColDefault);
    const pos = { x: Math.round(at.left), y: Math.round(at.bottom + 4) };
    this.lastMenuPos = pos;
    const diag = !!(e && e.diag);

    const menu = new Menu();
    menu.addItem((i) => checked(i.setTitle(t('headerRow')).setIcon('panel-top'), hrow)
      .onClick(() => this.patchTable(table, { headerRow: !hrow })));
    menu.addItem((i) => checked(i.setTitle(t('headerCol')).setIcon('panel-left'), hcol)
      .onClick(() => this.patchTable(table, { headerCol: !hcol })));
    menu.addItem((i) => checked(i.setTitle(t('diagHeader')).setIcon('slash'), diag)
      .onClick(() => {
        this.patchTable(table, { diag: diag ? undefined : true, touched: true });
        if (!diag && !/[/\\／＼]/.test(r.t.header[0] || '')) new Notice(t('diagHint'), 8000);
      }));
    menu.addItem((i) => i.setTitle(t('styleMenu')).setIcon('paintbrush')
      .onClick(() => this.sub(() => this.styleMenu(table, e), pos)));
    menu.addItem((i) => i.setTitle(t('densitySub')).setIcon('rows')
      .onClick(() => this.sub(() => this.densityMenu(table, e), pos)));
    menu.addItem((i) => i.setTitle(t('placeMenu')).setIcon('align-center-horizontal')
      .onClick(() => this.sub(() => this.placeMenu(table, e), pos)));
    menu.addItem((i) => i.setTitle(t('breakoutMenu')).setIcon('move-horizontal')
      .onClick(() => this.sub(() => this.breakoutMenu(table, e), pos)));
    menu.addSeparator();
    const fr = !!(e && e.freezeRow);
    const fc = !!(e && e.freezeCol);
    menu.addItem((i) => checked(i.setTitle(t('freezeRow')).setIcon('pin'), fr)
      .onClick(() => this.patchTable(table, { freezeRow: fr ? undefined : true, touched: true })));
    menu.addItem((i) => checked(i.setTitle(t('freezeCol')).setIcon('pin'), fc)
      .onClick(() => this.patchTable(table, { freezeCol: fc ? undefined : true, touched: true })));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(t('alignMenu')).setIcon('align-left')
      .onClick(() => this.sub(() => this.alignMenu(table), pos)));
    menu.addItem((i) => i.setTitle(t('colorMenu')).setIcon('palette')
      .onClick(() => setTimeout(() => this.colorTargets(table, pos), 0)));
    menu.addItem((i) => i.setTitle(t('wrapMenu')).setIcon('wrap-text')
      .onClick(() => this.sub(() => this.wrapMenu(table), pos)));
    menu.addItem((i) => i.setTitle(t('sortMenu')).setIcon('arrow-up-down')
      .onClick(() => this.sub(() => this.sortMenu(table, r), pos)));
    menu.addItem((i) => i.setTitle(t('transpose')).setIcon('repeat')
      .onClick(() => this.transposeTable(table)));
    // 行：复制当前行 / 选中的行，在下方插入多行
    const selRows = (() => {
      const sel = this.selectedCells(table);
      const m = sel.length >= 2 ? this.selectionMode(table, sel) : null;
      return m && m.kind === 'rows' ? m.idx : null;
    })();
    const cc = this.currentCell && this.sameTable(this.currentCell, table) ? this.currentCell : null;
    const rowsFor = selRows || (cc ? [cc.row] : []);
    const dataRows = rowsFor.filter((x) => x >= 1);
    menu.addItem((i) => {
      i.setTitle(selRows ? t('dupRowsN', { n: dataRows.length }) : t('dupRow')).setIcon('copy-plus')
        .onClick(() => this.duplicateRows(table, dataRows));
      if (!dataRows.length && typeof i.setDisabled === 'function') i.setDisabled(true);
    });
    menu.addItem((i) => i.setTitle(t('insertRows')).setIcon('list-plus')
      .onClick(() => this.sub(() => this.rowsMenu(table, rowsFor), pos)));
    if (mergeModel(rawGrid(r.t)).regions.length) {
      menu.addItem((i) => i.setTitle(t('unmergeAll')).setIcon('ungroup')
        .onClick(() => this.unmergeCells(table, null)));
    }
    menu.addItem((i) => i.setTitle(t('copyMenu')).setIcon('copy')
      .onClick(() => this.sub(() => this.copyMenu(table), pos)));
    menu.addSeparator();
    this.addWidthItems(menu, table, e);
    if (e) {
      menu.addItem((i) => i.setTitle(t('clearTable')).setIcon('eraser')
        .onClick(() => this.clearAdjustments(table)));
    }
    menu.showAtPosition(pos);
  }

  styleMenu(table, e) {
    const menu = new Menu();
    const own = e && e.style;
    menu.addItem((i) => checked(i.setTitle(t('stFollow', { v: t(STYLE_KEYS[this.settings.style]) })), !own)
      .onClick(() => this.patchTable(table, { style: undefined, touched: true })));
    menu.addSeparator();
    for (const x of STYLES) {
      menu.addItem((i) => checked(i.setTitle(t(STYLE_KEYS[x])), own === x)
        .onClick(() => this.patchTable(table, { style: x, touched: true })));
    }
    return menu;
  }

  placeMenu(table, e) {
    const menu = new Menu();
    const own = e && e.place;
    const bo = this.breakoutWanted(e);
    menu.addItem((i) => checked(i.setTitle(t('stFollow', { v: placeName(this.settings.place) })), !own)
      .onClick(() => this.patchTable(table, { place: undefined, touched: true })));
    menu.addSeparator();
    // 允许超出行宽时，靠左 / 居中 / 靠右是相对正文而言，另外可以靠编辑栏左右
    const names = bo ? { left: t('placeTextLeft'), center: t('placeTextCenter'), right: t('placeTextRight') } : { left: t('left'), center: t('center'), right: t('right') };
    for (const x of ['left', 'center', 'right']) {
      menu.addItem((i) => checked(i.setTitle(names[x]).setIcon('align-' + x), own === x)
        .onClick(() => this.patchTable(table, { place: x, touched: true })));
    }
    menu.addSeparator();
    if (bo) {
      menu.addItem((i) => checked(i.setTitle(t('placePaneLeft')).setIcon('align-start-vertical'), own === 'pane-left')
        .onClick(() => this.patchTable(table, { place: 'pane-left', touched: true })));
      menu.addItem((i) => checked(i.setTitle(t('placePaneRight')).setIcon('align-end-vertical'), own === 'pane-right')
        .onClick(() => this.patchTable(table, { place: 'pane-right', touched: true })));
    } else {
      menu.addItem((i) => { i.setTitle(t('placePaneHint')); if (typeof i.setDisabled === 'function') i.setDisabled(true); });
    }
    return menu;
  }

  breakoutMenu(table, e) {
    const menu = new Menu();
    const own = e ? e.breakout : undefined;
    menu.addItem((i) => checked(i.setTitle(t('boFollow', { v: this.settings.breakout ? t('boOn') : t('boOff') })), own == null)
      .onClick(() => this.patchTable(table, { breakout: undefined, touched: true })));
    menu.addSeparator();
    menu.addItem((i) => checked(i.setTitle(t('boOn')).setIcon('move-horizontal'), own === true)
      .onClick(() => this.patchTable(table, { breakout: true, touched: true })));
    menu.addItem((i) => checked(i.setTitle(t('boOff')).setIcon('fold-horizontal'), own === false)
      .onClick(() => this.patchTable(table, { breakout: false, touched: true })));
    return menu;
  }

  densityMenu(table, e) {
    const menu = new Menu();
    const dens = e ? (e.density || this.settings.density) : 'd';
    for (const d of DENSITIES) {
      menu.addItem((i) => checked(i.setTitle(t('d' + d.toUpperCase())), dens === d)
        .onClick(() => this.patchTable(table, { density: d, touched: true })));
    }
    return menu;
  }

  wrapMenu(table) {
    const r = this.resolve(table);
    if (!r) return null;
    const e = this.store.find(r.path, r.t, r.tables);
    const sized = table.classList.contains('tt-sized');
    const menu = new Menu();
    colKeys(r.t).forEach((key, i) => {
      const wraps = this.colWraps(e, key, sized);
      menu.addItem((it) => checked(it.setTitle(t('alignColN', { n: i + 1, name: this.shortName(table, i) })), wraps)
        .onClick(() => this.setColField(table, 'colWrap', [i], !wraps)));
    });
    return menu;
  }

  copyMenu(table) {
    const menu = new Menu();
    [['csv', 'copyCsv'], ['tsv', 'copyTsv'], ['html', 'copyHtml'], ['latex', 'copyLatex']].forEach(([f, k]) => {
      menu.addItem((i) => i.setTitle(t(k)).onClick(() => this.copyAs(table, f)));
    });
    return menu;
  }

  shortName(table, col) {
    const head = table.rows[0] && table.rows[0].cells[col];
    let name = head ? (head.textContent || '').trim() : '';
    if (name.length > 14) name = name.slice(0, 13) + '…';
    return name;
  }

  /* ---------------- 对齐 / 颜色的对象 ---------------- */

  /** 对齐 / 颜色的对象：选中的行 / 列 / 单元格（实时预览），以及最后点击的单元格所在的列、行和它本身。 */
  cellTargets(table) {
    const out = [];
    const sel = this.selectedCells(table);
    if (sel.length >= 2) {
      const m = this.selectionMode(table, sel);
      if (m.kind === 'cols') out.push({ label: t('alignSelCols', { n: m.idx.length }), kind: 'cols', idx: m.idx, fromSelection: true });
      if (m.kind === 'rows') out.push({ label: t('alignSelRows', { n: m.idx.length }), kind: 'rows', idx: m.idx, fromSelection: true });
      if (m.kind === 'cells') out.push({ label: t('alignSelCells', { n: m.cells.length }), kind: 'cells', cells: m.cells, fromSelection: true });
    }
    const cc = this.currentCell;
    if (cc && this.sameTable(cc, table)) {
      const rowLabel = cc.row === 0 ? t('alignHeaderRow') : t('alignRowN', { n: cc.row });
      out.push({ label: t('alignColN', { n: cc.col + 1, name: this.shortName(table, cc.col) }), kind: 'cols', idx: [cc.col] });
      out.push({ label: rowLabel, kind: 'rows', idx: [cc.row] });
      out.push({ label: t('cellLabel', { row: rowLabel, c: cc.col + 1 }), kind: 'cells', cells: [[cc.row, cc.col]] });
    }
    return out;
  }

  sameTable(cc, table) {
    if (cc.table === table) return true;
    if (cc.table && cc.table.isConnected) return false;
    const r = this.resolve(table);
    return !!r && r.path === cc.path && r.t.start === cc.start;
  }

  alignMenu(table) {
    const menu = new Menu();
    const targets = this.cellTargets(table).concat([{ label: t('alignTable'), kind: 'table' }]);
    targets.forEach((tg, k) => {
      if (k) menu.addSeparator();
      for (const a of ALIGNS) {
        menu.addItem((i) => i.setTitle(t('targetAction', { target: tg.label, action: t(a) })).setIcon('align-' + a)
          .onClick(() => this.doAlign(table, tg, a)));
      }
      if (tg.kind === 'rows' || tg.kind === 'cells') {
        menu.addItem((i) => i.setTitle(t('targetAction', { target: tg.label, action: t('clearAlign') })).setIcon('eraser')
          .onClick(() => this.doAlign(table, tg, null)));
      }
    });
    return menu;
  }

  /** ⋯ 菜单里的「背景色…」：只有一个对象时直接打开调色板，否则先选对象。 */
  colorTargets(table, pos) {
    const targets = this.cellTargets(table);
    if (!targets.length) { new Notice(t('needCell')); return; }
    if (targets.length === 1) { this.openColorPop(table, targets[0], pos); return; }
    const menu = new Menu();
    const icons = { cols: 'columns', rows: 'rows', cells: 'square' };
    for (const tg of targets) {
      menu.addItem((i) => i.setTitle(tg.label + '…').setIcon(icons[tg.kind])
        .onClick(() => setTimeout(() => this.openColorPop(table, tg, pos), 0)));
    }
    menu.showAtPosition(pos);
  }

  /** 调色板：带色块的内置颜色、最近使用、自定义颜色、屏幕取色、无颜色。 */
  openColorPop(table, tg, pos) {
    if (!table || !table.isConnected) return;
    const doc = table.ownerDocument;
    const win = doc.defaultView || window;
    const u = this.getUI(doc);
    const pop = u.pop;
    pop.textContent = '';
    const apply = (v) => { this.hideColorPop(); this.applyColor(table, tg, v); };
    const add = (parent, cls, text) => {
      const el = doc.createElement(cls === 'input' ? 'input' : cls.startsWith('tt-swatch') ? 'span' : 'div');
      if (cls !== 'input') el.className = cls;
      if (text != null) el.textContent = text;
      parent.appendChild(el);
      return el;
    };
    const item = (label, onClick, paint, icon) => {
      const row = add(pop, 'tt-pop-item');
      row.setAttribute('role', 'button');
      const sw = add(row, paint ? 'tt-swatch' : 'tt-swatch is-icon');
      if (paint) sw.style.setProperty('--tt-sw', paint);
      else if (icon && setIcon) setIcon(sw, icon);
      add(row, 'tt-pop-label', label);
      row.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); onClick(); });
      return row;
    };

    add(pop, 'tt-pop-title', tg.label);
    for (const c of COLORS) item(colorName(c), () => apply(c), paintOf(c)).dataset.color = c;

    const recent = (this.data.recentColors || []).filter(isHex);
    if (recent.length) {
      const box = add(pop, 'tt-pop-recent');
      for (const hex of recent) {
        const sw = add(box, 'tt-swatch tt-recent');
        sw.style.setProperty('--tt-sw', hex);
        sw.setAttribute('aria-label', hex);
        sw.setAttribute('role', 'button');
        sw.dataset.color = hex;
        sw.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); apply(hex); });
      }
    }
    add(pop, 'tt-pop-sep');
    item(t('eyedropper'), () => { this.hideColorPop(); this.startEyedropper(table, tg); }, null, 'pipette');
    add(pop, 'tt-pop-sep');
    item(t('clearColor'), () => apply(null), null, 'eraser');

    pop.classList.add('is-visible');
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    const vw = win.innerWidth;
    const vh = win.innerHeight;
    pop.style.left = Math.round(Math.max(4, Math.min(pos.x, vw - w - 4))) + 'px';
    pop.style.top = Math.round(Math.max(4, Math.min(pos.y, vh - h - 4))) + 'px';
  }

  /* ---------------- 吸管取色（Photoshop 风格的取样环） ---------------- */

  /** 当前对象（取第一个单元格）现在的背景色，用作取样环下半部分。 */
  currentColorOf(table, tg) {
    const win = table.ownerDocument.defaultView || window;
    let cell = null;
    if (tg.kind === 'cells' && tg.cells && tg.cells.length) cell = table.rows[tg.cells[0][0]] && table.rows[tg.cells[0][0]].cells[tg.cells[0][1]];
    else if (tg.kind === 'rows' && tg.idx && tg.idx.length) cell = table.rows[tg.idx[0]] && table.rows[tg.idx[0]].cells[0];
    else if (tg.kind === 'cols' && tg.idx && tg.idx.length) cell = table.rows[1] ? table.rows[1].cells[tg.idx[0]] : table.rows[0].cells[tg.idx[0]];
    if (!cell) return 'transparent';
    const c = this.sampleAt(cell.ownerDocument, ...this.centerOf(cell), []);
    return c ? c.css : win.getComputedStyle(cell).backgroundColor;
  }

  centerOf(el) {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  }

  /** 读取页面上某一点显示出来的颜色：图片取像素，其余按背景色 / 单色渐变逐层合成。 */
  sampleAt(doc, x, y, skip) {
    const win = doc.defaultView || window;
    const els = doc.elementsFromPoint(x, y).filter((el) => skip.indexOf(el) === -1);
    const layers = [];
    const opaque = () => layers.length && layers[layers.length - 1].a >= 0.999;
    for (const el of els) {
      if (/^(IMG|CANVAS|VIDEO)$/.test(el.tagName)) {
        const px = samplePixel(doc, el, x, y);
        if (px) { layers.push(px); if (opaque()) break; }
      }
      const cs = win.getComputedStyle(el);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') {
        const m = /^linear-gradient\((rgba?\([^)]*\))/.exec(cs.backgroundImage);
        const c = m && parseColor(m[1]);
        if (c && c.a > 0) { layers.push(c); if (opaque()) break; }
      }
      const bg = parseColor(cs.backgroundColor);
      if (bg && bg.a > 0) { layers.push(bg); if (opaque()) break; }
    }
    let base = parseColor(win.getComputedStyle(doc.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
    if (base.a < 1) base = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = layers.length - 1; i >= 0; i--) {
      const L = layers[i];
      base = { r: L.r * L.a + base.r * (1 - L.a), g: L.g * L.a + base.g * (1 - L.a), b: L.b * L.a + base.b * (1 - L.a), a: 1 };
    }
    const hex = toHex(base);
    return { hex, css: hex };
  }

  /** 吸管入口：桌面版优先全屏取色；macOS 没有屏幕录制权限时用系统取色器；都不行就在 Obsidian 窗口内取色。 */
  startEyedropper(table, tg) {
    this.cancelEyedropper();
    if (!table || !table.isConnected) return;
    const os = desktopOS();
    const remote = os ? electronRemote() : null;
    if (remote && remote.desktopCapturer && remote.BrowserWindow && remote.screen) {
      let access = 'granted';
      if (os === 'mac') {
        try { access = remote.systemPreferences.getMediaAccessStatus('screen'); } catch (e) { access = 'granted'; }
      }
      if (access === 'granted') {
        this.startScreenEyedropper(remote, os, table, tg).then((ok) => {
          if (!ok && !this.eyedropper && table.isConnected) this.startDomEyedropper(table, tg);
        });
        return;
      }
      // macOS 还没给 Obsidian 屏幕录制权限：第一次顺便触发系统授权提示，本次先用系统取色器（它不需要这个权限）
      if (access === 'not-determined') {
        try { const p = remote.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
      }
      if (!this.edPermissionNoticed) { this.edPermissionNoticed = true; new Notice(t('edPermission'), 10000); }
      if (typeof window.EyeDropper === 'function') { this.startNativeEyedropper(table, tg); return; }
    }
    this.startDomEyedropper(table, tg);
  }

  /** 系统取色器（macOS 上可以取整个屏幕）。 */
  startNativeEyedropper(table, tg) {
    const ctrl = new AbortController();
    const ed = { cleanup: () => ctrl.abort() };
    this.eyedropper = ed;
    let p;
    try { p = new window.EyeDropper().open({ signal: ctrl.signal }); } catch (e) { this.eyedropper = null; this.startDomEyedropper(table, tg); return; }
    p.then((res) => {
      if (this.eyedropper !== ed) return;
      this.eyedropper = null;
      const c = parseColor(res && res.sRGBHex);
      const hex = c ? toHex(c) : String(res && res.sRGBHex || '').toLowerCase();
      if (isHex(hex)) { this.rememberColor(hex); this.applyColor(table, tg, hex); }
    }, () => { if (this.eyedropper === ed) this.eyedropper = null; });
  }

  /**
   * 全屏取色：截取每个显示器，再在每个显示器上盖一个无边框、置顶的窗口显示截图，
   * 鼠标可以移到 Obsidian 窗口外任何地方。取色窗口把结果写进自己的标题，这里轮询读取。
   * 返回 false 表示没法启动（调用方改用窗口内取色）。
   */
  async startScreenEyedropper(remote, os, table, tg) {
    const fs = nodeModule('fs');
    const path = nodeModule('path');
    const osm = nodeModule('os');
    if (!fs || typeof fs.writeFileSync !== 'function' || !path || typeof path.join !== 'function' || !osm || typeof osm.tmpdir !== 'function') return false;
    const ed = { wins: [], files: [], timer: 0, done: false };
    ed.cleanup = () => {
      ed.done = true;
      if (ed.timer) clearInterval(ed.timer);
      for (const o of ed.wins) { try { if (!o.win.isDestroyed()) o.win.destroy(); } catch (e) { /* ignore */ } }
      for (const f of ed.files) { try { fs.unlinkSync(f); } catch (e) { /* ignore */ } }
      ed.wins = [];
      ed.files = [];
    };
    this.eyedropper = ed;
    const cur = this.currentColorOf(table, tg);
    try {
      // 等调色板从屏幕上消失再截图
      const w0 = table.ownerDocument.defaultView || window;
      await new Promise((res) => w0.requestAnimationFrame(() => w0.requestAnimationFrame(() => setTimeout(res, 30))));
      if (ed.done) return true;
      const displays = remote.screen.getAllDisplays();
      let tw = 1, th = 1;
      for (const d of displays) {
        tw = Math.max(tw, Math.round(d.size.width * (d.scaleFactor || 1)));
        th = Math.max(th, Math.round(d.size.height * (d.scaleFactor || 1)));
      }
      const sources = await remote.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: tw, height: th } });
      if (ed.done) return true;
      const dir = path.join(osm.tmpdir(), 'table-studio-eyedropper');
      try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* exists */ }
      // 上次取色时 Obsidian 意外退出，会留下带屏幕截图的临时文件：先清掉
      try { for (const f of fs.readdirSync(dir)) if (/^picker-.*\.html$/.test(f)) fs.unlinkSync(path.join(dir, f)); } catch (e) { /* ignore */ }
      const pt = remote.screen.getCursorScreenPoint();
      const stamp = Date.now().toString(36);
      displays.forEach((d, i) => {
        let src = (sources || []).find((s) => s.display_id && String(s.display_id) === String(d.id));
        if (!src && sources && sources.length === displays.length) src = sources[i];
        if (!src || !src.thumbnail || src.thumbnail.isEmpty()) return;
        // 截图以 data URL 直接写进这个显示器的取色页面（本地文件里的图片在 file:// 页面里算跨域，读不到像素）
        const file = path.join(dir, 'picker-' + stamp + '-' + i + '.html');
        const shot = String(src.thumbnail.toDataURL()).replace(/[^A-Za-z0-9+/=:;,.-]/g, '');
        fs.writeFileSync(file, PICKER_HTML.replace('<img id="shot" alt="">', '<img id="shot" alt="" src="' + shot + '">'), { mode: 0o600 });
        ed.files.push(file);
        const b = d.bounds;
        const inside = pt.x >= b.x && pt.x < b.x + b.width && pt.y >= b.y && pt.y < b.y + b.height;
        const win = new remote.BrowserWindow({
          x: b.x, y: b.y, width: b.width, height: b.height, show: false, frame: false, transparent: false,
          backgroundColor: '#000000', resizable: false, movable: false, minimizable: false, maximizable: false,
          fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, enableLargerThanScreen: true,
          roundedCorners: false, title: 'TS-WAIT',
          webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, devTools: false, backgroundThrottling: false },
        });
        ed.wins.push({ win, bounds: b, inside, ready: false });
        const lp = win.loadFile(file, { query: { cur, hint: t('edHint'), x: inside ? String(pt.x - b.x) : '-1', y: inside ? String(pt.y - b.y) : '-1' } });
        if (lp && lp.catch) lp.catch(() => {});
      });
      if (!ed.wins.length) { this.cancelEyedropper(); return false; }
    } catch (e) {
      console.warn('[table-studio] full-screen eyedropper unavailable', e);
      if (this.eyedropper === ed) this.cancelEyedropper();
      return false;
    }

    const host = (() => { try { return remote.getCurrentWindow(); } catch (e) { return null; } })();
    const started = Date.now();
    let shown = false;
    const show = () => {
      shown = true;
      for (const o of ed.wins) {
        try {
          o.win.setAlwaysOnTop(true, 'screen-saver');
          if (os === 'mac' && o.win.setVisibleOnAllWorkspaces) o.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
          o.win.setBounds(o.bounds);
          o.win.show();
          o.win.setBounds(o.bounds); // Windows 上不同缩放比例的多显示器需要再设一次
        } catch (e) { /* ignore */ }
      }
      const main = ed.wins.find((o) => o.inside) || ed.wins[0];
      try { main.win.focus(); if (main.win.webContents && main.win.webContents.focus) main.win.webContents.focus(); } catch (e) { /* ignore */ }
    };
    const finish = (hex) => {
      if (this.eyedropper !== ed) return;
      this.cancelEyedropper();
      try { if (host && !host.isDestroyed()) host.focus(); } catch (e) { /* ignore */ }
      if (isHex(hex)) { this.rememberColor(hex); this.applyColor(table, tg, hex); }
    };
    ed.timer = setInterval(() => {
      if (ed.done) return;
      try {
        for (const o of ed.wins) {
          if (o.win.isDestroyed()) { finish(null); return; }
          const title = o.win.getTitle() || '';
          if (title.startsWith('TS-PICK:')) { finish(title.slice(8).toLowerCase()); return; }
          if (title === 'TS-CANCEL' || title === 'TS-ERROR') { finish(null); return; }
          if (title === 'TS-READY') o.ready = true;
        }
        const age = Date.now() - started;
        if (!shown && (ed.wins.every((o) => o.ready) || age > 2500)) show();
        // 用户切回了 Obsidian 主窗口（比如 Alt+Tab）：取消，免得取色窗口挡着。
        // 只在取色窗口确实拿到过焦点之后才这样判断，否则系统不让抢焦点时会被误取消。
        if (shown && !ed.focused) ed.focused = ed.wins.some((o) => o.win.isFocused());
        if (shown && ed.focused && age > 800 && host && host.isFocused && host.isFocused()) finish(null);
      } catch (e) {
        finish(null);
      }
    }, 40);
    return true;
  }

  /** 窗口内取色：只能取 Obsidian 窗口里显示的颜色（手机版、Linux 等用这个）。 */
  startDomEyedropper(table, tg) {
    this.cancelEyedropper();
    if (!table || !table.isConnected) return;
    const doc = table.ownerDocument;
    const win = doc.defaultView || window;
    const shield = doc.createElement('div');
    shield.className = 'tt-eyedropper';
    const cursor = doc.createElement('div');
    cursor.className = 'tt-ed-cursor';
    const frame = doc.createElement('div');
    frame.className = 'tt-ed-frame';
    const ring = doc.createElement('div');
    ring.className = 'tt-ed-ring';
    const cross = doc.createElement('div');
    cross.className = 'tt-ed-cross';
    const label = doc.createElement('div');
    label.className = 'tt-ed-label';
    const hexEl = doc.createElement('span');
    hexEl.className = 'tt-ed-hex';
    const hint = doc.createElement('span');
    hint.className = 'tt-ed-hint';
    hint.textContent = t('edHint');
    label.appendChild(hexEl);
    label.appendChild(hint);
    cursor.appendChild(frame);
    cursor.appendChild(ring);
    cursor.appendChild(cross);
    cursor.appendChild(label);
    ring.style.setProperty('--tt-ed-cur', this.currentColorOf(table, tg));
    doc.body.appendChild(shield);
    doc.body.appendChild(cursor);

    const ed = { doc, shield, cursor, picked: null, raf: 0, x: 0, y: 0 };
    const sample = () => {
      ed.raf = 0;
      cursor.style.transform = 'translate(' + Math.round(ed.x) + 'px, ' + Math.round(ed.y) + 'px)';
      const c = this.sampleAt(doc, ed.x, ed.y, [shield, cursor]);
      ed.picked = c;
      ring.style.setProperty('--tt-ed-new', c.css);
      hexEl.textContent = c.hex.toUpperCase();
      cursor.classList.add('is-visible');
    };
    const move = (e) => {
      ed.x = e.clientX;
      ed.y = e.clientY;
      if (!ed.raf) ed.raf = win.requestAnimationFrame(sample);
    };
    const pick = () => {
      sample();
      const hex = ed.picked && ed.picked.hex;
      this.cancelEyedropper();
      if (isHex(hex)) { this.rememberColor(hex); this.applyColor(table, tg, hex); }
    };
    const down = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.button !== 0) { this.cancelEyedropper(); return; }
      if (e.pointerType === 'touch') { move(e); return; } // 触屏：按住移动来瞄准，松手取色
      ed.x = e.clientX;
      ed.y = e.clientY;
      pick();
    };
    const up = (e) => {
      if (e.pointerType !== 'touch') return;
      e.preventDefault();
      ed.x = e.clientX;
      ed.y = e.clientY;
      pick();
    };
    const key = (e) => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Enter') pick(); else this.cancelEyedropper();
    };
    const ctx = (e) => { e.preventDefault(); e.stopPropagation(); this.cancelEyedropper(); };
    shield.addEventListener('pointermove', move);
    shield.addEventListener('pointerdown', down);
    shield.addEventListener('pointerup', up);
    shield.addEventListener('contextmenu', ctx);
    win.addEventListener('keydown', key, true);
    ed.cleanup = () => {
      win.removeEventListener('keydown', key, true);
      if (ed.raf) win.cancelAnimationFrame(ed.raf);
      shield.remove();
      cursor.remove();
    };
    this.eyedropper = ed;
    // 先在当前单元格位置显示一次
    const [cx, cy] = this.centerOfTarget(table, tg);
    ed.x = cx;
    ed.y = cy;
    sample();
  }

  centerOfTarget(table, tg) {
    const cell = (tg.kind === 'cells' && tg.cells && tg.cells.length && table.rows[tg.cells[0][0]])
      ? table.rows[tg.cells[0][0]].cells[tg.cells[0][1]] : table.rows[0] && table.rows[0].cells[0];
    return cell ? this.centerOf(cell) : [0, 0];
  }

  cancelEyedropper() {
    const ed = this.eyedropper;
    this.eyedropper = null;
    if (ed && ed.cleanup) ed.cleanup();
  }

  hideColorPop() {
    for (const u of this.ui.values()) u.pop.classList.remove('is-visible');
  }

  /** 设置背景色。v 为 null 表示「无颜色」：也作为一条最新的设置，覆盖交叉处更早的颜色。 */
  /** 选中区域类的对象在真正应用时重新读取当前选区，避免用到过期的选区。 */
  freshTarget(table, tg) {
    if (!tg.fromSelection) return tg;
    const sel = this.selectedCells(table);
    if (sel.length < 2) return tg;
    const m = this.selectionMode(table, sel);
    return Object.assign({}, tg, { kind: m.kind, idx: m.idx, cells: m.cells });
  }

  applyColor(table, tg, v) {
    tg = this.freshTarget(table, tg);
    const val = v || 'none';
    if (tg.kind === 'cols') this.setColField(table, 'colColors', tg.idx, val, true);
    else if (tg.kind === 'rows') this.setRowField(table, 'rowColors', tg.idx, val);
    else if (tg.kind === 'cells') this.setCellField(table, 'cellColors', tg.cells, val);
  }

  async doAlign(table, tg, a) {
    tg = this.freshTarget(table, tg);
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    if (tg.kind === 'rows') { this.setRowField(table, 'rowAlign', tg.idx, a); return; }
    if (tg.kind === 'cells') { this.setCellField(table, 'cellAlign', tg.cells, a); return; }
    const align = a || 'left';
    const cols = tg.kind === 'table' ? r.t.header.map((_, i) => i) : tg.idx;
    const e = this.store.find(r.path, r.t, r.tables);
    const colAlign = Object.assign({}, e && e.colAlign);
    const seq = this.nextSeq();
    const ckeys = colKeys(r.t);
    for (const i of cols) if (ckeys[i] != null) colAlign[ckeys[i]] = { v: align, s: seq };
    const fields = { colAlign, touched: true };
    if (tg.kind === 'table') { fields.rowAlign = undefined; fields.cellAlign = undefined; }
    this.beginUndo(r.path, undoLabelFor(fields));
    this.store.patch(r.path, r.t, r.tables, fields);
    await this.editTable(r, alignTransform(cols, align));
    this.refreshPath(r.path);
  }

  /** 行级设置：rowAlign / rowColors。v 为 null 时删除记录。 */
  setRowField(table, field, rows, v) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    const keys = tableRowKeys(r.t);
    const e = this.store.find(r.path, r.t, r.tables);
    let list = e && e[field] ? e[field].slice() : [];
    list = list.filter((x) => !rows.some((i) => x.k === keys[i] || x.i === i));
    if (v) {
      const seq = this.nextSeq();
      rows.forEach((i) => { if (keys[i] != null) list.push({ k: keys[i], i, v, s: seq }); });
    }
    this.beginUndo(r.path, undoLabelFor({ [field]: 1 }));
    this.store.patch(r.path, r.t, r.tables, { [field]: list.length ? list : undefined, touched: true });
    this.processTable(table, true);
    this.refreshSame(r, table);
  }

  /** 列级设置（以列名为键）：colWrap（布尔值）/ colColors / colAlign（带序号）。v 为 null 时删除。 */
  setColField(table, field, cols, v, withSeq) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    const e = this.store.find(r.path, r.t, r.tables);
    const obj = Object.assign({}, e && e[field]);
    const seq = withSeq && v != null ? this.nextSeq() : 0;
    const ckeys = colKeys(r.t);
    for (const i of cols) {
      const n = ckeys[i];
      if (n == null) continue;
      if (v == null) delete obj[n]; else obj[n] = withSeq ? { v, s: seq } : v;
    }
    this.beginUndo(r.path, undoLabelFor({ [field]: 1 }));
    this.store.patch(r.path, r.t, r.tables, { [field]: Object.keys(obj).length ? obj : undefined, touched: true });
    this.processTable(table, true);
    this.refreshSame(r, table);
  }

  /** 单元格设置：cellAlign / cellColors。cells 是 [行号, 列号] 列表；v 为 null 时删除记录。 */
  setCellField(table, field, cells, v) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    const keys = tableRowKeys(r.t);
    const names = colKeys(r.t);
    const e = this.store.find(r.path, r.t, r.tables);
    let list = e && e[field] ? e[field].slice() : [];
    list = list.filter((x) => !cells.some(([i, j]) => (x.k === keys[i] && x.c === names[j]) || (x.i === i && x.ci === j)));
    if (v) {
      const seq = this.nextSeq();
      cells.forEach(([i, j]) => {
        if (keys[i] != null && names[j] != null) list.push({ k: keys[i], i, c: names[j], ci: j, v, s: seq });
      });
    }
    this.beginUndo(r.path, undoLabelFor({ [field]: 1 }));
    this.store.patch(r.path, r.t, r.tables, { [field]: list.length ? list : undefined, touched: true });
    this.processTable(table, true);
    this.refreshSame(r, table);
  }

  /* ---------------- 选中区域的浮动工具条（实时预览） ---------------- */

  selectedCells(table) {
    try {
      return Array.from(table.querySelectorAll(SEL_CELL)).filter((c) => c.closest('table') === table);
    } catch (e) { return []; }
  }

  selectionMode(table, cells) {
    const rows = new Set();
    const cols = new Set();
    cells.forEach((c) => { rows.add(c.parentElement.rowIndex); cols.add(c.cellIndex); });
    const nRows = table.rows.length;
    const nCols = table.rows[0] ? table.rows[0].cells.length : 0;
    const full = cells.length >= rows.size * cols.size;
    const sorted = (s) => Array.from(s).sort((x, y) => x - y);
    if (full && rows.size === nRows && cols.size === nCols) return { kind: 'table', idx: [] };
    if (full && rows.size === nRows) return { kind: 'cols', idx: sorted(cols) };
    if (full && cols.size === nCols) return { kind: 'rows', idx: sorted(rows) };
    return { kind: 'cells', idx: [], cells: cells.map((c) => [c.parentElement.rowIndex, c.cellIndex]) };
  }

  scheduleSelCheck() {
    if (this.selTimer) return;
    this.selTimer = setTimeout(() => { this.selTimer = 0; this.checkSelection(); }, 40);
  }

  checkSelection() {
    for (const win of this.windows) {
      // 每次松开按键都会来这里，绝大多数时候没有选中任何格子
      if (!win.document.querySelector('table.tt-managed .is-selected, table.tt-managed [aria-selected="true"]')) continue;
      const tables = win.document.querySelectorAll('table.tt-managed');
      for (const tb of Array.from(tables)) {
        if (!this.contextOf(tb)) continue;
        const cells = this.selectedCells(tb);
        if (cells.length >= 2) { this.showSelBar(tb, cells); return; }
      }
    }
    this.hideSelBar();
  }

  showSelBar(table, cells) {
    const doc = table.ownerDocument;
    const u = this.getUI(doc);
    const m = this.selectionMode(table, cells);
    const bar = u.bar;
    bar.textContent = '';
    const label = doc.createElement('span');
    label.className = 'tt-sel-label';
    const labels = { cols: 'tbCols', rows: 'tbRows', cells: 'tbCells' };
    label.textContent = m.kind === 'table' ? t('tbTable') : t(labels[m.kind], { n: m.kind === 'cells' ? m.cells.length : m.idx.length });
    bar.appendChild(label);
    const target = { kind: m.kind, idx: m.idx, cells: m.cells, label: label.textContent, fromSelection: true };
    const addBtn = (icon, title, fn) => {
      const b = doc.createElement('button');
      b.className = 'tt-sel-btn clickable-icon';
      b.setAttribute('aria-label', title);
      if (setIcon) setIcon(b, icon); else b.textContent = title;
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(b); });
      bar.appendChild(b);
      return b;
    };
    for (const a of ALIGNS) addBtn('align-' + a, t(a), () => { this.hideSelBar(); this.doAlign(table, target, a); });
    if (m.kind === 'rows' || m.kind === 'cells') addBtn('eraser', t('clearAlign'), () => { this.hideSelBar(); this.doAlign(table, target, null); });
    if (m.kind !== 'table') {
      addBtn('palette', t('tbColor'), (b) => {
        const rc = b.getBoundingClientRect();
        this.hideSelBar();
        setTimeout(() => this.openColorPop(table, target, { x: Math.round(rc.left), y: Math.round(rc.bottom + 4) }), 0);
      });
    }
    // 合并 / 取消合并
    const plan = this.mergePlan(table, cells);
    if (plan && (plan.canMerge || plan.reason)) {
      const b = addBtn(pickIcon(['table-cells-merge', 'merge', 'combine']), plan.canMerge ? t('mergeCells') : plan.reason, (btn) => {
        if (!plan.canMerge) return;
        const rc = btn.getBoundingClientRect();
        this.hideSelBar();
        this.mergeCells(table, plan, null, { x: Math.round(rc.left), y: Math.round(rc.bottom + 4) });
      });
      b.classList.add('tt-sel-merge');
      if (!plan.canMerge) { b.classList.add('is-disabled'); b.setAttribute('aria-disabled', 'true'); }
    }
    if (plan && plan.canUnmerge) {
      addBtn(pickIcon(['table-cells-split', 'split', 'ungroup']), t('unmergeCells'), () => { this.hideSelBar(); this.unmergeCells(table, plan.rect); });
    }
    // 整行选中：复制这些行 / 在下方插入同样多的空行
    if (m.kind === 'rows') {
      const data = m.idx.filter((x) => x >= 1);
      if (data.length) addBtn('copy-plus', t('dupRowsN', { n: data.length }), () => { this.hideSelBar(); this.duplicateRows(table, data); });
      addBtn('list-plus', t('insertRowsN', { n: m.idx.length }), () => { this.hideSelBar(); this.insertRows(table, Math.max(...m.idx), m.idx.length); });
    }
    // 统计（可在设置里关闭）
    if (this.settings.selStats) {
      const texts = cells.filter((c) => !c.hasAttribute('data-tt-mh')).map((c) => c.textContent || '');
      const st = statsOf(texts);
      const box = doc.createElement('span');
      box.className = 'tt-sel-stats';
      const parts = [t('sCount') + ' ' + st.count];
      if (st.nums) {
        parts.push(t('sSum') + ' ' + fmtNum(st.sum, st.pct), t('sAvg') + ' ' + fmtNum(st.avg, st.pct),
          t('sMin') + ' ' + fmtNum(st.min, st.pct), t('sMax') + ' ' + fmtNum(st.max, st.pct));
      }
      box.textContent = parts.join(' · ');
      bar.appendChild(box);
    }

    let top = Infinity; let bottom = -Infinity; let left = Infinity; let right = -Infinity;
    for (const c of cells) {
      const r = c.getBoundingClientRect();
      top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom);
      left = Math.min(left, r.left); right = Math.max(right, r.right);
    }
    const y = top - 40 > 4 ? top - 40 : bottom + 8;
    bar.style.left = Math.round((left + right) / 2) + 'px';
    bar.style.top = Math.round(y) + 'px';
    bar.classList.add('is-visible');
  }

  hideSelBar() {
    for (const u of this.ui.values()) u.bar.classList.remove('is-visible');
  }

  /* ---------------- 表格级操作 ---------------- */

  patchTable(table, fields) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    this.beginUndo(r.path, undoLabelFor(fields));
    this.store.patch(r.path, r.t, r.tables, fields);
    this.processTable(table, true);
    this.refreshSame(r, table);
  }

  fitColumns(table, cols) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    const widths = this.measure(table);
    Object.assign(widths, this.naturalWidths(table, cols));
    this.applyWidths(table, widths);
    this.beginUndo(r.path, 'uWidth');
    this.store.patch(r.path, r.t, r.tables, { widths });
    this.processTable(table, true);
    this.refreshSame(r, table);
  }

  distribute(table) {
    const r = this.resolve(table);
    if (!r) return;
    const n = this.measure(table).length;
    if (!n) return;
    const host = table.closest('.el-table, .cm-table-widget, .callout-content') || table.parentElement;
    const avail = Math.max(n * this.settings.minWidth, (host ? host.clientWidth : 600) - 2);
    const widths = new Array(n).fill(Math.floor(avail / n));
    this.applyWidths(table, widths);
    this.beginUndo(r.path, 'uWidth');
    this.store.patch(r.path, r.t, r.tables, { widths });
    this.processTable(table, true);
    this.refreshSame(r, table);
  }

  resetWidths(table) {
    const r = this.resolve(table);
    this.clearWidths(table);
    if (!r) return;
    this.beginUndo(r.path, 'uWidth');
    this.store.patch(r.path, r.t, r.tables, { widths: null });
    this.processTable(table, true);
    this.refreshSame(r, table);
  }

  clearAdjustments(table) {
    const r = this.resolve(table);
    if (!r) return;
    this.beginUndo(r.path, 'uClear');
    this.store.remove(r.path, r.t, r.tables);
    this.processTable(table, true);
    this.refreshSame(r, table);
  }

  async copyAs(table, fmt) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    const grid = tableGrid(r.t);
    const model = tableSpans(r.t);
    const aligns = r.t.aligns || [];
    const labels = { csv: 'CSV', tsv: 'TSV', html: 'HTML', latex: 'LaTeX' };
    let text = '';
    let html = null;
    if (fmt === 'csv') text = toCSV(grid);
    else if (fmt === 'tsv') text = toTSV(grid);
    else if (fmt === 'latex') text = toLaTeX(grid, aligns, model);
    else { html = toHTML(grid, aligns, model); text = html; }
    const win = table.ownerDocument.defaultView || window;
    const nav = win.navigator;
    try {
      if (html && win.ClipboardItem && nav.clipboard.write) {
        await nav.clipboard.write([new win.ClipboardItem({
          'text/html': new win.Blob([html], { type: 'text/html' }),
          'text/plain': new win.Blob([toTSV(grid)], { type: 'text/plain' }),
        })]);
      } else {
        await nav.clipboard.writeText(text);
      }
      new Notice(t('copied', { f: labels[fmt] }));
    } catch (err) {
      try { await nav.clipboard.writeText(text); new Notice(t('copied', { f: labels[fmt] })); } catch (e2) { new Notice(t('copyFailed')); }
    }
  }

  /** 改写笔记里的表格：编辑视图里走 editor（可撤销），否则直接改文件。 */
  async editTable(r, transform) {
    const view = this.editingViewFor(r.path);
    if (view) {
      const ed = view.editor;
      const res = applyTableEdit(ed.getValue(), r.t, transform);
      if (!res) { new Notice(t('editFailed')); return null; }
      const old = [];
      for (let n = res.start; n <= res.end; n++) old.push(ed.getLine(n));
      const m = minimalEdit(old, res.replacement.split('\n'), res.start);
      if (m) ed.replaceRange(m.text, m.from, m.to);
      return res;
    }
    const f = this.app.vault.getAbstractFileByPath(r.path);
    if (!(f instanceof TFile)) { new Notice(t('editFailed')); return null; }
    let res = null;
    await this.app.vault.process(f, (data) => {
      res = applyTableEdit(data, r.t, transform);
      return res ? res.newText : data;
    });
    if (!res) new Notice(t('editFailed'));
    return res;
  }

  async transposeTable(table) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    await this.transposeResolved(r);
  }

  async transposeResolved(r) {
    this.dropUndo(r.path);
    const e = this.store.find(r.path, r.t, r.tables);
    const carry = {};
    if (e) {
      for (const k of ['density', 'headerRow', 'headerCol', 'style', 'place', 'freezeRow', 'freezeCol', 'diag', 'breakout']) {
        if (e[k] != null) carry[k] = e[k];
      }
      this.store.removeEntry(r.path, e);
    }
    const res = await this.editTable(r, transposeTransform);
    if (!res) return;
    const tabs = parseTables(res.newText);
    const nt = tabs.find((x) => x.start === res.start);
    if (nt) this.store.patch(r.path, nt, tabs, Object.assign({ widths: null, touched: true }, carry));
    new Notice(t('transposed'));
    this.refreshPath(r.path);
  }

  /* ---------------- 改写行 / 格子内容：合并、排序、插入行 ---------------- */

  async currentText(r) {
    const view = this.editingViewFor(r.path);
    if (view) return view.editor.getValue();
    const f = this.app.vault.getAbstractFileByPath(r.path);
    if (!(f instanceof TFile)) return null;
    try { return await this.app.vault.cachedRead(f); } catch (e) { return null; }
  }

  /**
   * 先算出改写后的表格，把这张表的设置迁移过去（行按 rowMap 对应，列按位置对应），再写进笔记。
   * 这样内容变了以后颜色、对齐、列宽仍然跟着原来的行和列。rowMap(旧表, 新表) 返回「新行号 → 旧行号」。
   */
  async editRows(table, transform, rowMap) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return null; }
    const text = await this.currentText(r);
    const pre = text == null ? null : applyTableEdit(text, r.t, transform);
    if (!pre) { new Notice(t('editFailed')); return null; }
    if (pre.newText === text) return pre;
    const tabs = parseTables(pre.newText);
    const nt = tabs.find((x) => x.start === pre.start);
    const e = this.store.find(r.path, pre.t, parseTables(text));
    this.dropUndo(r.path);
    let backup = null;
    if (e && nt) {
      backup = JSON.parse(JSON.stringify(e));
      migrateEntry(e, pre.t, nt, rowMap(pre.t, nt));
      this.store.seen.set(e, { rows: rawRowKeys(nt), total: tabs.length });
      this.requestSave(r.path);
    }
    const res = await this.editTable(r, transform);
    if (!res && e && backup) {
      for (const k of Object.keys(e)) delete e[k];
      Object.assign(e, backup);
      this.store.seen.set(e, { rows: rawRowKeys(pre.t), total: tabs.length });
      this.requestSave(r.path);
    }
    this.refreshPath(r.path);
    return res;
  }

  /** 选中的格子能不能合并 / 取消合并：返回 { rect, canMerge, reason, canUnmerge, hasOther }。 */
  mergePlan(table, cells) {
    const r = this.resolve(table);
    if (!r || !cells.length) return null;
    const grid = rawGrid(r.t);
    const model = mergeModel(grid);
    const sel = new Set();
    let rect = null;
    for (const c of cells) {
      const i = c.parentElement.rowIndex;
      const j = c.cellIndex;
      if (i >= grid.length || j >= r.t.cols) continue;
      sel.add(i + ',' + j);
      const m = model.at(i, j);
      const g = m ? m.reg : { r0: i, c0: j, r1: i, c1: j };
      rect = rect ? { r0: Math.min(rect.r0, g.r0), c0: Math.min(rect.c0, g.c0), r1: Math.max(rect.r1, g.r1), c1: Math.max(rect.c1, g.c1) } : Object.assign({}, g);
    }
    if (!rect) return null;
    rect = growRect(model, rect);
    const touched = model.regions.filter((g) => !(g.r1 < rect.r0 || g.r0 > rect.r1 || g.c1 < rect.c0 || g.c0 > rect.c1));
    const plan = { rect, canMerge: false, reason: null, canUnmerge: touched.length > 0, hasOther: false };
    const single = touched.length === 1 && touched[0].r0 === rect.r0 && touched[0].c0 === rect.c0 && touched[0].r1 === rect.r1 && touched[0].c1 === rect.c1;
    if (single) return plan; // 选中的就是一个已合并的格子
    if (rect.r0 === rect.r1 && rect.c0 === rect.c1) return plan;
    // 每个格子要么被选中，要么属于一个有格子被选中的合并区域：否则不是矩形
    for (let i = rect.r0; i <= rect.r1; i++) {
      for (let j = rect.c0; j <= rect.c1; j++) {
        if (sel.has(i + ',' + j)) continue;
        const m = model.at(i, j);
        const g = m && m.reg;
        let ok = false;
        if (g) for (let a = g.r0; a <= g.r1 && !ok; a++) for (let b = g.c0; b <= g.c1 && !ok; b++) ok = sel.has(a + ',' + b);
        if (!ok) { plan.reason = t('mergeNotRect'); return plan; }
      }
    }
    if (rect.r0 === 0 && rect.r1 > 0) { plan.reason = t('mergeHeader'); return plan; }
    plan.canMerge = true;
    for (let i = rect.r0; i <= rect.r1; i++) {
      for (let j = rect.c0; j <= rect.c1; j++) {
        if (i === rect.r0 && j === rect.c0) continue;
        const m = model.at(i, j);
        if (m && m.covered) continue;
        if ((grid[i][j] || '').trim()) plan.hasOther = true;
      }
    }
    return plan;
  }

  async mergeCells(table, plan, mode, pos) {
    if (!plan || !plan.canMerge) return;
    if (plan.hasOther && !mode) {
      const menu = new Menu();
      menu.addItem((i) => { i.setTitle(t('mergeAsk')); if (typeof i.setDisabled === 'function') i.setDisabled(true); });
      menu.addItem((i) => i.setTitle(t('mergeKeepFirst')).setIcon('square').onClick(() => this.mergeCells(table, plan, 'keep')));
      menu.addItem((i) => i.setTitle(t('mergeJoin')).setIcon('text').onClick(() => this.mergeCells(table, plan, 'join')));
      menu.showAtPosition(pos);
      return;
    }
    const { rect } = plan;
    const res = await this.editRows(table, mergeTransform(rect, mode || 'keep'), (o, n) => identityRows(n));
    if (res) new Notice(t('merged', { n: (rect.r1 - rect.r0 + 1) * (rect.c1 - rect.c0 + 1) }));
  }

  async unmergeCells(table, rect) {
    const res = await this.editRows(table, unmergeTransform(rect), (o, n) => identityRows(n));
    if (res) new Notice(t('unmerged'));
  }

  async sortTable(table, col, dir) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    if (hasVerticalMerge(r.t)) { new Notice(t('sortMerged')); return; }
    if (r.t.rows.length < 2) return;
    const order = [];
    const res = await this.editRows(table, sortTransform(col, dir, order), () => [0].concat(order.map((k) => k + 1)));
    if (res) new Notice(t(dir === 'desc' ? 'sortedDesc' : 'sortedAsc', { n: col + 1 }));
  }

  /** 复制若干数据行（表格坐标），插在最后一行下面；颜色、对齐一起复制。 */
  async duplicateRows(table, rows) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    const list = rows.filter((i) => i >= 1 && i <= r.t.rows.length).sort((a, b) => a - b);
    if (!list.length) { new Notice(t('dupHeader')); return; }
    const grid = rawGrid(r.t);
    const info = {};
    const res = await this.editRows(table, insertRowsTransform(list[list.length - 1], list.map((i) => grid[i]), info),
      (o) => insertRowMap(o.rows.length + 1, info.at, list));
    if (res) new Notice(t('dupDone', { n: list.length }));
  }

  /** 在 after 行（表格坐标，0 = 标题行）下面插入 n 个空行。 */
  async insertRows(table, after, n) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    const info = {};
    const blank = [];
    for (let k = 0; k < n; k++) blank.push(new Array(r.t.cols).fill(''));
    const res = await this.editRows(table, insertRowsTransform(after, blank, info),
      (o) => insertRowMap(o.rows.length + 1, info.at, blank.map(() => -1)));
    if (res) new Notice(t('insertDone', { n }));
  }

  rowsMenu(table, rows) {
    const menu = new Menu();
    const after = rows.length ? Math.max(...rows) : (table.rows.length - 1);
    for (const n of [1, 2, 3, 5, 10]) {
      menu.addItem((i) => i.setTitle(t('nRows', { n })).onClick(() => this.insertRows(table, after, n)));
    }
    return menu;
  }

  sortMenu(table, r) {
    const menu = new Menu();
    const cc = this.currentCell;
    const col = cc && this.sameTable(cc, table) ? cc.col : 0;
    const name = this.shortName(table, col);
    menu.addItem((i) => i.setTitle(t('sortAscCol', { n: col + 1, name })).setIcon('arrow-up-narrow-wide').onClick(() => this.sortTable(table, col, 'asc')));
    menu.addItem((i) => i.setTitle(t('sortDescCol', { n: col + 1, name })).setIcon('arrow-down-wide-narrow').onClick(() => this.sortTable(table, col, 'desc')));
    if (r && r.t.cols > 1) {
      menu.addSeparator();
      for (let j = 0; j < r.t.cols; j++) {
        if (j === col) continue;
        menu.addItem((i) => i.setTitle(t('sortByCol', { n: j + 1, name: this.shortName(table, j) }))
          .onClick(() => this.sub(() => {
            const m = new Menu();
            m.addItem((x) => x.setTitle(t('sortAsc')).setIcon('arrow-up-narrow-wide').onClick(() => this.sortTable(table, j, 'asc')));
            m.addItem((x) => x.setTitle(t('sortDesc')).setIcon('arrow-down-wide-narrow').onClick(() => this.sortTable(table, j, 'desc')));
            return m;
          }, this.lastMenuPos)));
      }
    }
    return menu;
  }

  /* ---------------- 悬停十字高亮 ---------------- */

  updateCrosshair(e) {
    const tgt = e.target;
    const cell = tgt && tgt.nodeType === 1 && tgt.closest ? tgt.closest('td, th') : null;
    const table = cell && cell.closest('table');
    if (!this.settings.crosshair || !table || !table.classList.contains('tt-managed') || !this.contextOf(table) || e.buttons) {
      this.clearCrosshair();
      return;
    }
    if (this.xh && this.xh.cell === cell) return;
    if (this.xh && this.xh.table !== table) this.clearCrosshair();
    const model = this.mergeModels.get(table);
    const marks = new Map(); // 这次要高亮的格子
    if (!model) {
      const j = cell.cellIndex;
      for (const tr of Array.from(table.rows)) if (tr.cells[j]) marks.set(tr.cells[j], '1');
      for (const c of Array.from(cell.parentElement.cells)) marks.set(c, '1');
    } else {
      const box = (c) => {
        const i = c.parentElement.rowIndex;
        const j = c.cellIndex;
        const m = model.at(i, j);
        return m ? m.reg : { r0: i, c0: j, r1: i, c1: j };
      };
      const h = box(cell);
      for (const tr of Array.from(table.rows)) {
        for (const c of Array.from(tr.cells)) {
          if (c.hasAttribute('data-tt-mh')) continue;
          const p = box(c);
          if ((p.r0 <= h.r1 && p.r1 >= h.r0) || (p.c0 <= h.c1 && p.c1 >= h.c0)) marks.set(c, '1');
        }
      }
    }
    marks.set(cell, '2');
    // 只改和上一次不同的格子
    if (this.xh) for (const c of this.xh.marks.keys()) if (!marks.has(c)) c.removeAttribute('data-tt-xh');
    for (const [c, v] of marks) setAttr(c, 'data-tt-xh', v);
    this.xh = { table, cell, marks };
  }

  clearCrosshair() {
    if (!this.xh) return;
    for (const c of this.xh.marks.keys()) c.removeAttribute('data-tt-xh');
    this.xh = null;
  }

  /* ---------------- 实时预览：光标不进被合并盖住的格子 ---------------- */

  onNavKey(e) {
    if (['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].indexOf(e.key) === -1) return;
    const tgt = e.target;
    if (!tgt || tgt.nodeType !== 1 || !tgt.closest || !tgt.closest('.markdown-source-view.is-live-preview')) return;
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || !view.editor) return;
    const before = this.cursorCell(view);
    if (!before) return;
    const forward = (e.key === 'Tab' && !e.shiftKey) || e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'Enter';
    const vertical = e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter';
    setTimeout(() => this.fixCursor(view, before, forward, vertical), 0);
  }

  cursorCell(view) {
    try {
      const ed = view.editor;
      const cur = ed.getCursor();
      if (ed.getLine(cur.line).indexOf('|') === -1) return null; // 不在表格里：不必解析整篇笔记
      const tb = findTableAtLine(getTables(ed.getValue()), cur.line);
      if (!tb || cur.line === tb.start + 1) return null;
      const i = cur.line === tb.start ? 0 : cur.line - tb.start - 1;
      return { tb, i, j: Math.min(tb.cols - 1, cellIndexAt(ed.getLine(cur.line), cur.ch)) };
    } catch (e) { return null; }
  }

  fixCursor(view, before, forward, vertical) {
    const now = this.cursorCell(view);
    if (!now) return;
    const model = mergeModel(rawGrid(now.tb));
    const m = model.at(now.i, now.j);
    if (!m || !m.covered) return;
    const g = m.reg;
    const sameTable = before.tb.start === now.tb.start;
    const fromInside = sameTable && before.i >= g.r0 && before.i <= g.r1 && before.j >= g.c0 && before.j <= g.c1;
    let ti = g.r0;
    let tj = g.c0;
    if (forward && fromInside) {
      // 从合并格子往前走：跳过整个合并区域
      if (vertical) { ti = g.r1 + 1; tj = now.j; } else { ti = now.i; tj = g.c1 + 1; }
      const nR = now.tb.rows.length + 1;
      if (!vertical && tj >= now.tb.cols) { ti = now.i + 1; tj = 0; }
      if (ti >= nR) { ti = g.r0; tj = g.c0; }
      const m2 = model.at(ti, tj);
      if (m2 && m2.covered) { ti = m2.reg.r0; tj = m2.reg.c0; }
    }
    const line = ti === 0 ? now.tb.start : now.tb.start + 1 + ti;
    const ed = view.editor;
    ed.setCursor({ line, ch: cellStartCh(ed.getLine(line), tj) });
  }

  /* ---------------- 撤销表格设置 ---------------- */

  /**
   * 用户操作修改插件数据（颜色、样式、列宽等）之前调用：记下这篇笔记表格设置的快照。
   * 同一次操作（同一轮事件）里改了多处算一步。合并、排序这类直接改笔记内容的操作不走这里（用 Ctrl+Z）。
   */
  beginUndo(paths, label) {
    if (!Array.isArray(paths)) paths = [paths];
    let tx = this.undoTx;
    if (!tx) {
      tx = this.undoTx = { label, snaps: {} };
      setTimeout(() => this.commitUndo(tx), 0);
    }
    for (const p of paths) if (!(p in tx.snaps)) tx.snaps[p] = this.snapshotOf(p);
  }

  snapshotOf(path) {
    const v = this.data.tables[path];
    return v ? JSON.stringify(v) : null;
  }

  commitUndo(tx) {
    if (this.undoTx === tx) this.undoTx = null;
    if (!Object.keys(tx.snaps).some((p) => this.snapshotOf(p) !== tx.snaps[p])) return; // 实际没变
    this.undoStack.push(tx);
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    if (this.settings.undoToast) this.showUndoToast(tx);
  }

  showUndoToast(tx) {
    this.hideUndoToast();
    const doc = activeDocumentOf();
    const frag = doc.createDocumentFragment();
    const msg = doc.createElement('span');
    msg.textContent = t(tx.label) + ' · ';
    const link = doc.createElement('a');
    link.className = 'tt-undo-link';
    link.textContent = t('undo');
    link.addEventListener('click', (e) => { e.preventDefault(); this.undo(tx); });
    frag.appendChild(msg);
    frag.appendChild(link);
    this.undoNotice = new Notice(frag, 5000);
  }

  hideUndoToast() {
    if (this.undoNotice && typeof this.undoNotice.hide === 'function') {
      try { this.undoNotice.hide(); } catch (e) { /* ignore */ }
    }
    this.undoNotice = null;
  }

  /** 撤销最近一步（点提示里的「撤销」时只撤销那一步，而且它得是最近一步）。 */
  undo(tx) {
    const st = this.undoStack;
    if (tx && st[st.length - 1] !== tx) return;
    if (!st.length) { new Notice(t('undoEmpty')); return; }
    const last = st.pop();
    for (const p of Object.keys(last.snaps)) {
      const v = last.snaps[p];
      const now = this.data.tables[p] || [];
      if (v == null) delete this.data.tables[p];
      else {
        this.data.tables[p] = JSON.parse(v);
        for (const e of this.data.tables[p]) {
          const same = now.find((x) => x.sig === e.sig && x.occ === e.occ);
          if (same && this.store.seen.has(same)) this.store.seen.set(e, this.store.seen.get(same));
        }
      }
    }
    this.hideUndoToast();
    const paths = Object.keys(last.snaps);
    this.requestSave(paths);
    if (paths.length === 1) this.refreshPath(paths[0]); else this.refreshAll();
    new Notice(t('undone'));
  }

  /** 行增删或改了字：撤销记录里的行级设置也搬到新的行上，之后再撤销才不会落到别的行。 */
  reanchorUndo(path, e, before, after) {
    for (const tx of this.undoStack) {
      if (!tx.snaps[path]) continue;
      const list = JSON.parse(tx.snaps[path]);
      const x = list.find((y) => y.sig === e.sig && y.occ === e.occ);
      if (x && reanchorRows(x, before, after)) tx.snaps[path] = JSON.stringify(list);
    }
  }

  /** 笔记内容被改写（合并、排序、转置…）后，这篇笔记之前的撤销记录不再适用。 */
  dropUndo(path) {
    this.undoStack = this.undoStack.filter((tx) => !(path in tx.snaps));
  }

  /* ---------------- 清理失效的设置记录 ---------------- */

  /**
   * 找出再也对应不上任何表格的设置记录。匹配规则和 TableStore.find 一致，而且宁可少删：
   * 表头完全一样的、或者列名一半以上相同（插件下次打开时还能认回来）的都不算失效。
   */
  async findOrphans() {
    const out = [];
    for (const path of Object.keys(this.data.tables)) {
      const list = this.data.tables[path] || [];
      const f = this.app.vault.getAbstractFileByPath(path);
      if (!(f instanceof TFile)) { list.forEach((e) => out.push({ path, e })); continue; }
      let text;
      try { text = await this.app.vault.cachedRead(f); } catch (err) { continue; }
      const tables = parseTables(text);
      const free = tables.filter((y) => !list.some((x) => TableStore.exact(x, y)));
      for (const x of list) {
        if (tables.some((y) => TableStore.exact(x, y))) continue;
        if (free.some((y) => nameSimilarity(x.names || [], y.names) >= 0.5)) continue;
        out.push({ path, e: x });
      }
    }
    return out;
  }

  async cleanOrphans() {
    const found = await this.findOrphans();
    if (!found.length) return 0;
    const paths = Array.from(new Set(found.map((x) => x.path)));
    this.beginUndo(paths, 'uClean');
    for (const p of paths) {
      const drop = new Set(found.filter((x) => x.path === p).map((x) => x.e));
      const next = (this.data.tables[p] || []).filter((e) => !drop.has(e));
      if (next.length) this.data.tables[p] = next; else delete this.data.tables[p];
    }
    this.requestSave(paths);
    this.refreshAll();
    return found.length;
  }

  /* ---------------- 命令 ---------------- */

  addCommands() {
    this.addCommand({
      id: 'undo-table-settings',
      name: t('cmdUndo'),
      callback: () => this.undo(),
    });

    this.addCommand({
      id: 'reset-all-tables-in-note',
      name: t('cmdResetNote'),
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f) return false;
        if (!checking) {
          this.beginUndo(f.path, 'uResetNote');
          delete this.data.tables[f.path];
          this.requestSave(f.path);
          this.refreshPath(f.path);
          new Notice(t('noticeResetNote'));
        }
        return true;
      },
    });

    const tableAtCursor = (editor, view) => {
      const tables = parseTables(editor.getValue());
      const tb = findTableAtLine(tables, editor.getCursor().line, 0);
      return tb && view.file ? { path: view.file.path, t: tb, tables } : null;
    };
    const domTableFor = (view, r) => {
      for (const tb of Array.from(view.containerEl.querySelectorAll('table'))) {
        if (!this.contextOf(tb)) continue;
        const x = this.resolve(tb);
        if (x && x.path === r.path && x.t.start === r.t.start) return tb;
      }
      return null;
    };

    this.addCommand({
      id: 'open-table-menu',
      name: t('cmdMenu'),
      editorCheckCallback: (checking, editor, view) => {
        const r = tableAtCursor(editor, view);
        if (!r) return false;
        if (!checking) {
          const tb = domTableFor(view, r);
          if (!tb) { new Notice(t('tableNotVisible')); return true; }
          // 光标所在的格子作为「本行 / 本列」的对象
          const cur = editor.getCursor();
          const i = cur.line - r.t.start;
          if (i !== 1) {
            this.currentCell = {
              table: tb, row: i ? i - 1 : 0, col: Math.min(r.t.cols - 1, cellIndexAt(editor.getLine(cur.line), cur.ch)),
              path: r.path, start: r.t.start,
            };
          }
          const box = this.visibleRect(tb);
          this.openTableMenu(tb, { left: box.left, bottom: Math.max(4, box.top) });
        }
        return true;
      },
    });

    this.addCommand({
      id: 'reset-table-at-cursor',
      name: t('cmdResetCursor'),
      editorCheckCallback: (checking, editor, view) => {
        const r = tableAtCursor(editor, view);
        if (!r) return false;
        if (!checking) { this.beginUndo(r.path, 'uClear'); this.store.remove(r.path, r.t, r.tables); this.refreshPath(r.path); }
        return true;
      },
    });

    this.addCommand({
      id: 'fit-table-at-cursor',
      name: t('cmdFitCursor'),
      editorCheckCallback: (checking, editor, view) => {
        const r = tableAtCursor(editor, view);
        if (!r) return false;
        if (!checking) {
          const tb = domTableFor(view, r);
          if (!tb) { new Notice(t('tableNotVisible')); return true; }
          this.fitColumns(tb, this.measure(tb).map((_, k) => k));
        }
        return true;
      },
    });

    this.addCommand({
      id: 'transpose-table-at-cursor',
      name: t('cmdTransposeCursor'),
      editorCheckCallback: (checking, editor, view) => {
        const r = tableAtCursor(editor, view);
        if (!r) return false;
        if (!checking) this.transposeResolved(r);
        return true;
      },
    });
  }
}

/* ====================================================================== */
/* 设置页                                                                 */
/* ====================================================================== */

class TableStudioSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    const p = this.plugin;
    const s = p.settings;
    const save = () => { p.requestSave(); p.refreshAll(); };
    containerEl.empty();

    containerEl.createEl('p', { text: t('help'), cls: 'setting-item-description' });

    new Setting(containerEl).setName(t('langSet')).setDesc(t('langSetDesc')).addDropdown((d) => {
      d.addOption('auto', t('langAuto'));
      for (const [code, name] of LANGS) d.addOption(code, name);
      d.setValue(s.language || 'auto').onChange((v) => { p.setLanguage(v); this.display(); });
    });

    new Setting(containerEl).setName(t('secLook')).setHeading();

    new Setting(containerEl).setName(t('styleSet')).setDesc(t('styleSetDesc')).addDropdown((d) => {
      for (const x of STYLES) d.addOption(x, t(STYLE_KEYS[x]));
      d.setValue(s.style).onChange((v) => { s.style = v; save(); });
    });

    new Setting(containerEl).setName(t('placeSet')).setDesc(t('placeSetDesc')).addDropdown((d) => {
      for (const x of PLACES) d.addOption(x, placeName(x));
      d.setValue(s.place).onChange((v) => { s.place = v; save(); });
    });

    new Setting(containerEl).setName(t('breakoutSet')).setDesc(t('breakoutSetDesc')).addToggle((x) =>
      x.setValue(s.breakout).onChange((v) => { s.breakout = v; save(); }));

    new Setting(containerEl).setName(t('breakoutMaxSet')).setDesc(t('breakoutMaxDesc')).addSlider((x) =>
      x.setLimits(50, 100, 5).setValue(s.breakoutMax).setDynamicTooltip().onChange((v) => { s.breakoutMax = v; save(); }));

    new Setting(containerEl).setName(t('headerRowSet')).setDesc(t('headerRowSetDesc')).addToggle((x) =>
      x.setValue(s.headerRow).onChange((v) => { s.headerRow = v; save(); }));

    new Setting(containerEl).setName(t('headerColSet')).setDesc(t('headerColSetDesc')).addToggle((x) =>
      x.setValue(s.headerColDefault).onChange((v) => { s.headerColDefault = v; save(); }));

    new Setting(containerEl).setName(t('densitySet')).setDesc(t('densitySetDesc')).addDropdown((d) => {
      for (const k of DENSITIES) d.addOption(k, t('d' + k.toUpperCase()));
      d.setValue(s.density).onChange((v) => { s.density = v; save(); });
    });

    new Setting(containerEl).setName(t('valignSet')).setDesc(t('valignSetDesc')).addDropdown((d) => {
      d.addOption('middle', t('vaMiddle'));
      d.addOption('top', t('vaTop'));
      d.setValue(s.valign).onChange((v) => { s.valign = v; save(); });
    });

    new Setting(containerEl).setName(t('wrap')).setDesc(t('wrapDesc')).addToggle((x) =>
      x.setValue(s.wrap).onChange((v) => { s.wrap = v; save(); }));

    new Setting(containerEl).setName(t('secInteract')).setHeading();

    new Setting(containerEl).setName(t('selStatsSet')).setDesc(t('selStatsDesc')).addToggle((x) =>
      x.setValue(s.selStats).onChange((v) => { s.selStats = v; save(); }));

    new Setting(containerEl).setName(t('crosshairSet')).setDesc(t('crosshairDesc')).addToggle((x) =>
      x.setValue(s.crosshair).onChange((v) => { s.crosshair = v; if (!v) p.clearCrosshair(); save(); }));

    new Setting(containerEl).setName(t('undoToastSet')).setDesc(t('undoToastDesc')).addToggle((x) =>
      x.setValue(s.undoToast).onChange((v) => { s.undoToast = v; if (!v) p.hideUndoToast(); p.requestSave(); }));

    new Setting(containerEl).setName(t('secWidth')).setHeading();

    const num = (name, desc, key, lo, hi) => new Setting(containerEl).setName(name).setDesc(desc)
      .addText((x) => {
        x.inputEl.type = 'number';
        x.setValue(String(s[key])).onChange((v) => {
          const n = parseInt(v, 10);
          if (!isNaN(n) && n >= lo && n <= hi) { s[key] = n; save(); }
        });
        // 填了超出范围的数不会生效：离开输入框时换回正在用的值，免得看着像改成功了
        x.inputEl.addEventListener('blur', () => { if (x.getValue() !== String(s[key])) x.setValue(String(s[key])); });
      });
    num(t('minW'), t('minWDesc'), 'minWidth', 20, 400);
    num(t('defW'), t('defWDesc'), 'defaultWidth', 40, 1000);
    num(t('maxW'), t('maxWDesc'), 'maxAutoWidth', 100, 2000);

    new Setting(containerEl).setName(t('secGeneral')).setHeading();

    new Setting(containerEl).setName(t('enableReading')).addToggle((x) =>
      x.setValue(s.enableReading).onChange((v) => { s.enableReading = v; save(); }));

    new Setting(containerEl).setName(t('enableLive')).addToggle((x) =>
      x.setValue(s.enableLivePreview).onChange((v) => { s.enableLivePreview = v; save(); }));

    new Setting(containerEl).setName(t('secData')).setHeading();

    new Setting(containerEl)
      .setName(t('clear'))
      .setDesc(t('clearDesc', { n: p.store.count() }))
      .addButton((b) => b.setButtonText(t('clearBtn')).setWarning().onClick(() => {
        const all = Object.keys(p.data.tables);
        p.beginUndo(all, 'uClearAll');
        p.data.tables = {};
        p.requestSave(all);
        p.refreshAll();
        new Notice(t('cleared'));
        this.display();
      }));

    // 失效的设置记录（表格已删除或改得认不出来）
    let cleanBtn = null;
    const clean = new Setting(containerEl).setName(t('cleanSet')).setDesc(t('cleanChecking')).addButton((b) => {
      cleanBtn = b;
      b.setButtonText(t('cleanBtn')).setDisabled(true).onClick(async () => {
        b.setDisabled(true);
        const n = await p.cleanOrphans();
        if (!s.undoToast) new Notice(t('cleanDone', { n }));
        refreshOrphans();
      });
    });
    const refreshOrphans = async () => {
      const found = await p.findOrphans();
      clean.setDesc(found.length ? t('cleanDesc', { n: found.length }) : t('cleanNone'));
      if (cleanBtn) cleanBtn.setDisabled(!found.length);
    };
    refreshOrphans();
  }
}

module.exports = TableStudioPlugin;
