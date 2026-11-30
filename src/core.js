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
};

const DENSITIES = ['d', 'c', 's'];
const ALIGNS = ['left', 'center', 'right'];
const STYLES = ['default', 'minimal', 'three', 'zebra', 'borderless', 'outline', 'hlines', 'vlines'];
const STYLE_KEYS = {
  default: 'stDefault', minimal: 'stMinimal', three: 'stThree', zebra: 'stZebra',
  borderless: 'stBorderless', outline: 'stOutline', hlines: 'stHlines', vlines: 'stVlines',
};
const PLACES = ['auto', 'left', 'center', 'right'];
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
    lang = (typeof obsidian.getLanguage === 'function' ? obsidian.getLanguage() : '')
      || window.localStorage.getItem('language') || '';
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
const placeName = (x) => (x === 'auto' ? t('placeAuto') : t(x));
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
    .replace(/!?\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/!?\[\[([^\]]*)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '');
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
    if (fence) {
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(l);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      continue;
    }
    const open = /^\s*(`{3,}|~{3,})/.exec(l);
    if (open) { fence = open[1]; continue; }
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
  const cols = [];
  for (let j = 0; j < n; j++) cols.push(grid.map((r) => escCell(r[j])));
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
  const m = QUOTE_RE.exec(seg[0]);
  const prefix = m ? m[0] : '';
  const out = transform(seg.map(stripQuote), tb);
  const newSeg = out.map((l) => prefix + l);
  const newText = lines.slice(0, tb.start).concat(newSeg, lines.slice(tb.end + 1)).join(eol);
  return { start: tb.start, end: tb.end, replacement: newSeg.join('\n'), newText, t: tb };
}

/* ---------- 导出为其他格式 ---------- */

function cellPlain(s) {
  return mdToPlain(s.replace(/<br\s*\/?>/gi, '\n')).replace(/\*\*|__|~~|==/g, '').replace(/`/g, '').trim();
}

function tableGrid(tb) {
  const pad = (r) => { const x = r.slice(0, tb.cols); while (x.length < tb.cols) x.push(''); return x; };
  return [pad(tb.header)].concat(tb.rows.map(pad)).map((r) => r.map(cellPlain));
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

function toHTML(grid, aligns) {
  const cell = (tag, c, i) => {
    const a = aligns[i] ? ' style="text-align: ' + aligns[i] + '"' : '';
    return '<' + tag + a + '>' + escHTML(c).replace(/\n/g, '<br>') + '</' + tag + '>';
  };
  const head = '<thead><tr>' + grid[0].map((c, i) => cell('th', c, i)).join('') + '</tr></thead>';
  const body = '<tbody>' + grid.slice(1).map((r) => '<tr>' + r.map((c, i) => cell('td', c, i)).join('') + '</tr>').join('') + '</tbody>';
  return '<table>' + head + body + '</table>';
}

const LATEX_ESC = {
  '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_',
  '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
};

function latexCell(s) {
  // 保留 $…$ / $$…$$ 里的公式原样，其余转义
  return s.split(/(\$\$[^$]+\$\$|\$[^$\n]+\$)/).map((part, i) => (
    i % 2 ? part : part.replace(/[\\&%$#_{}~^]/g, (ch) => LATEX_ESC[ch]).replace(/\n/g, ' ')
  )).join('');
}

function toLaTeX(grid, aligns) {
  const spec = grid[0].map((_, i) => (aligns[i] === 'center' ? 'c' : aligns[i] === 'right' ? 'r' : 'l')).join('');
  const row = (r) => '    ' + r.map(latexCell).join(' & ') + ' \\\\';
  return [
    '% \\usepackage{booktabs}',
    '\\begin{table}[htbp]',
    '  \\centering',
    '  \\begin{tabular}{' + spec + '}',
    '    \\toprule',
    row(grid[0]),
    '    \\midrule',
  ].concat(grid.slice(1).map(row), [
    '    \\bottomrule',
    '  \\end{tabular}',
    '\\end{table}',
  ]).join('\n');
}

/* ---------- 设置记录的辅助函数 ---------- */

/** 按列名把旧宽度映射到新的列顺序上（处理增删列、拖动换列、改表头）。 */
function mapWidths(oldNames, oldWidths, newNames) {
  const used = new Array(oldNames.length).fill(false);
  const out = new Array(newNames.length).fill(null);
  newNames.forEach((n, i) => {
    if (i < oldNames.length && oldNames[i] === n) { out[i] = oldWidths[i]; used[i] = true; }
  });
  newNames.forEach((n, i) => {
    if (out[i] != null) return;
    const j = oldNames.findIndex((m, k) => !used[k] && m === n);
    if (j >= 0) { out[i] = oldWidths[j]; used[j] = true; }
  });
  if (oldNames.length === newNames.length) {
    newNames.forEach((n, i) => {
      if (out[i] == null && !used[i]) { out[i] = oldWidths[i]; used[i] = true; }
    });
  }
  return out;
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
    && e.headerRow == null && e.headerCol == null && !e.density && !e.style && !e.place
    && !e.freezeRow && !e.freezeCol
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
  constructor(plugin) { this.plugin = plugin; }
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
      if (e.ord !== tb.ord) { e.ord = tb.ord; this.plugin.requestSave(); }
      return e;
    }
    // 找一个「失去主人」的记录（文件里已没有表格和它完全对应），且列名一半以上相同：
    // 通常是改了表头、增删或移动了列。
    let best = null;
    let bestScore = 0;
    for (const x of list) {
      if (tables.some((y) => TableStore.exact(x, y))) continue;
      let score = nameSimilarity(x.names || [], tb.names);
      if (score < 0.5) continue;
      if (x.occ === tb.occ) score += 0.02;
      if (x.ord === tb.ord) score += 0.01;
      if (score > bestScore) { best = x; bestScore = score; }
    }
    if (best) {
      const old = best.names || [];
      if (best.widths) best.widths = mapWidths(old, best.widths, tb.names);
      const oldKeys = uniqueKeys(old);
      const newKeys = uniqueKeys(tb.names);
      if (best.colWrap) best.colWrap = remapNameKeyed(best.colWrap, oldKeys, newKeys);
      if (best.colColors) best.colColors = remapNameKeyed(best.colColors, oldKeys, newKeys);
      if (best.colAlign) best.colAlign = remapNameKeyed(best.colAlign, oldKeys, newKeys);
      Object.assign(best, { names: tb.names.slice(), sig: tb.sig, occ: tb.occ, dups: tb.dups, ord: tb.ord });
      this.plugin.requestSave();
    }
    return best;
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
    this.plugin.requestSave();
    return e;
  }

  removeEntry(path, e) {
    const list = this.map[path];
    if (!list) return;
    const next = list.filter((x) => x !== e);
    if (next.length) this.map[path] = next; else delete this.map[path];
    this.plugin.requestSave();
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
c.classList.toggle('up',y>innerHeight-110);c.style.display='block'}
img.onload=function(){var cv=document.createElement('canvas');cv.width=img.naturalWidth;cv.height=img.naturalHeight;
ctx=cv.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);draw();if(!done)document.title='TS-READY'};
img.onerror=function(){finish('TS-ERROR')};
window.__tsShot=function(u){img.src=u};
if(q.get('shot')){var sc=document.createElement('script');sc.onerror=function(){finish('TS-ERROR')};sc.src=q.get('shot');document.body.appendChild(sc)}else finish('TS-ERROR');
addEventListener('mousemove',function(e){x=e.clientX;y=e.clientY;if(!raf)raf=requestAnimationFrame(draw)});
document.documentElement.addEventListener('mouseleave',function(){c.style.display='none';x=-1});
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
    await this.loadAll();
    this.store = new TableStore(this);
    this.ppInfo = new WeakMap();
    this.docTables = new WeakMap();
    this.pending = new Set();
    this.rafId = 0;
    this.windows = new Set();
    this.observers = new Map();
    this.ui = new Map();
    this.hover = null;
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
    this.tableWatch = new Map();
    this.placeFrames = new WeakMap();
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
      this.scanAll(true);
    });

    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => this.onRename(file, oldPath)));
    this.registerEvent(this.app.vault.on('delete', (file) => {
      if (this.data.tables[file.path]) { delete this.data.tables[file.path]; this.requestSave(); }
    }));
  }

  onunload() {
    for (const mo of this.observers.values()) mo.disconnect();
    this.observers.clear();
    for (const mo of this.tableWatch.values()) mo.disconnect();
    this.tableWatch.clear();
    this.cancelEyedropper();
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveData(this.data); }
    if (this.btnHideTimer) clearTimeout(this.btnHideTimer);
    if (this.selTimer) clearTimeout(this.selTimer);
    for (const win of this.windows) {
      const doc = win.document;
      doc.body.classList.remove('tt-col-hover', 'tt-dragging');
      doc.querySelectorAll('table.tt-managed, table.tt-sized').forEach((tb) => this.clearTable(tb));
    }
    for (const u of this.ui.values()) { u.line.remove(); u.tip.remove(); u.btn.remove(); u.bar.remove(); u.pop.remove(); }
    this.ui.clear();
  }

  /* ---------------- 数据 ---------------- */

  async loadAll() {
    const raw = (await this.loadData()) || {};
    const settings = Object.assign({}, DEFAULT_SETTINGS, raw.settings || {});
    delete settings.notionLook;
    if (STYLES.indexOf(settings.style) === -1) settings.style = 'default';
    if (PLACES.indexOf(settings.place) === -1) settings.place = 'auto';
    this.data = {
      settings,
      tables: raw.tables || {},
      seq: raw.seq || 0,
      recentColors: Array.isArray(raw.recentColors) ? raw.recentColors.filter(isHex).slice(0, 8) : [],
    };
    LANG_SETTING = settings.language;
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

  requestSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { this.saveTimer = 0; this.saveData(this.data); }, 400);
  }

  onRename(file, oldPath) {
    const m = this.data.tables;
    let changed = false;
    for (const k of Object.keys(m)) {
      if (k === oldPath || k.startsWith(oldPath + '/')) {
        m[file.path + k.slice(oldPath.length)] = m[k];
        delete m[k];
        changed = true;
      }
    }
    if (changed) this.requestSave();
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
    this.registerDomEvent(doc, 'scroll', () => {
      if (!this.drag) this.hideHover();
      if (this.btnTable) this.positionBtn();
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
    this.pending.add(table);
    if (this.rafId) return;
    const win = (table.ownerDocument && table.ownerDocument.defaultView) || window;
    this.rafId = win.requestAnimationFrame(() => {
      this.rafId = 0;
      const list = Array.from(this.pending);
      this.pending.clear();
      for (const tb of list) this.processTable(tb, false);
    });
  }

  scanAll(force) {
    for (const win of this.windows) {
      win.document.querySelectorAll('table').forEach((tb) => {
        if (tb.closest('.markdown-rendered, .markdown-preview-view, .markdown-source-view')) this.processTable(tb, force);
      });
    }
  }

  refreshAll() {
    for (const tb of Array.from(this.tableWatch.keys())) if (!tb.isConnected) this.unwatchTable(tb);
    for (const win of this.windows) {
      win.document.querySelectorAll('table').forEach((tb) => {
        if (tb.closest('.markdown-rendered, .markdown-preview-view, .markdown-source-view')) {
          tb.dataset.ttState = '';
          this.queue(tb);
        }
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
      const row = table.rows[0];
      if (row) for (const c of Array.from(row.cells)) if (!c.style.width) return false;
    }
    for (const tr of Array.from(table.rows)) {
      if (!this.cellState.get(tr)) return false;
      for (const c of Array.from(tr.cells)) {
        const st = this.cellState.get(c);
        if (!st) return false;
        if ((c.getAttribute('data-tt-bg') || null) !== st.bg) return false;
        if (isHex(st.bg) && c.style.getPropertyValue('--tt-cell-bg') !== st.bg) return false;
        if ((c.getAttribute('data-tt-align') || null) !== st.align) return false;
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
    if (!force && table.dataset.ttState === 'ok' && this.stateIntact(table)) return;
    const now = Date.now();
    const rate = this.decorateRate.get(table) || { t: now, n: 0 };
    if (now - rate.t > 1000) { rate.t = now; rate.n = 0; }
    rate.n++;
    this.decorateRate.set(table, rate);
    if (rate.n > 30 && !force) { this.unwatchTable(table); return; }
    const r = this.resolve(table);
    const entry = r ? this.store.find(r.path, r.t, r.tables) : null;
    this.decorate(table, entry, r);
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
    const adjusted = !!entry;
    cl.toggle('tt-adjusted', adjusted);
    const dens = adjusted ? (entry.density || s.density) : null;
    DENSITIES.forEach((d) => cl.toggle('tt-d-' + d, dens === d));
    cl.toggle('tt-va-middle', adjusted && s.valign === 'middle');
    cl.toggle('tt-va-top', adjusted && s.valign === 'top');
    cl.toggle('tt-frz-row', !!(entry && entry.freezeRow));
    cl.toggle('tt-frz-col', !!(entry && entry.freezeCol));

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
    Array.from(table.rows).forEach((tr, i) => {
      const rowColor = rowRecordFor(e.rowColors, keys, i);
      const rowAlign = rowRecordFor(e.rowAlign, keys, i);
      setAttr(tr, 'data-tt-align', null); // 旧版本留下的行属性
      setAttr(tr, 'data-tt-color', null);
      Array.from(tr.cells).forEach((cell, j) => {
        let bg = entry ? latestValue([colRec('colColors', j), rowColor, cellRecordFor(e.cellColors, keys, ckeys, i, j)]) : null;
        if (!paintOf(bg)) bg = null;
        // 内置颜色只靠 data 属性（CSS 里取色），不怕 Obsidian 重置单元格的 style；自定义颜色才用行内变量
        setAttr(cell, 'data-tt-bg', bg);
        if (isHex(bg)) {
          if (cell.style.getPropertyValue('--tt-cell-bg') !== bg) cell.style.setProperty('--tt-cell-bg', bg);
        } else if (cell.style.getPropertyValue('--tt-cell-bg')) {
          cell.style.removeProperty('--tt-cell-bg');
        }
        if (bg) hasColor = true;
        let a = entry ? latestValue([colRec('colAlign', j), rowAlign, cellRecordFor(e.cellAlign, keys, ckeys, i, j)]) : null;
        if (ALIGNS.indexOf(a) === -1) a = null;
        setAttr(cell, 'data-tt-align', a);
        this.cellState.set(cell, { bg, align: a });
      });
      this.cellState.set(tr, true);
    });
    cl.toggle('tt-has-color', hasColor);
    this.tableState.set(table, Array.from(cl).filter((c) => c.startsWith('tt-')));
    this.watchTable(table);
    this.schedulePlace(table, place);
  }

  /** 监听表格自身的属性变化（Obsidian 重新渲染单元格时可能重置 class / style），发现被改动就重新应用。 */
  watchTable(table) {
    if (this.tableWatch.has(table)) return;
    const win = table.ownerDocument.defaultView || window;
    const mo = new win.MutationObserver(() => this.queue(table));
    mo.observe(table, { attributes: true, subtree: true, attributeFilter: ['class', 'style', 'data-tt-bg', 'data-tt-align'] });
    this.tableWatch.set(table, mo);
  }

  unwatchTable(table) {
    const mo = this.tableWatch.get(table);
    if (mo) { mo.disconnect(); this.tableWatch.delete(table); }
  }

  /* ---------------- 表格位置 ---------------- */

  schedulePlace(table, place) {
    const win = table.ownerDocument.defaultView || window;
    win.requestAnimationFrame(() => this.fixPlace(table, place));
  }

  /**
   * 表格位置：先只给表格加外边距；如果实际位置不对（外面包着按表格宽度收缩的容器），
   * 就从里往外给这些容器也加上居中 / 靠右，直到表格位置正确。
   */
  fixPlace(table, place) {
    const old = this.placeFrames.get(table) || [];
    old.forEach((el) => el.classList.remove('tt-place-frame', 'tt-pf-left', 'tt-pf-center', 'tt-pf-right', 'tt-pf-block'));
    this.placeFrames.delete(table);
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
    if (live) return live;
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
    return tb ? { path: view.file.path, t: tb, tables } : null;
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

  measure(table) {
    const row = table.rows[0];
    if (!row) return [];
    return Array.from(row.cells).map((c) => Math.round(c.getBoundingClientRect().width));
  }

  applyWidths(table, widths) {
    const row = table.rows[0];
    if (!row) return;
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
    table.classList.add('tt-sized');
    table.style.width = total + 'px';
    table.style.minWidth = total + 'px';
  }

  clearWidths(table) {
    table.classList.remove('tt-sized');
    ['width', 'min-width'].forEach((p) => table.style.removeProperty(p));
    const row = table.rows[0];
    if (row) {
      for (const c of Array.from(row.cells)) {
        c.style.removeProperty('width');
        c.style.removeProperty('min-width');
        c.style.removeProperty('max-width');
      }
    }
  }

  clearTable(table) {
    this.unwatchTable(table);
    this.fixPlace(table, 'auto');
    this.tableState.delete(table);
    this.clearWidths(table);
    table.classList.remove('tt-managed', 'tt-hrow', 'tt-hcol', 'tt-adjusted', 'tt-va-middle', 'tt-va-top',
      'tt-frz-row', 'tt-frz-col', 'tt-has-color',
      ...DENSITIES.map((d) => 'tt-d-' + d), ...STYLES.map((x) => 'tt-st-' + x), ...PLACES.map((x) => 'tt-place-' + x));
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

  /** 列内容的自然宽度（不换行时的宽度），用于「适应内容」。 */
  naturalWidth(table, col) {
    const doc = table.ownerDocument;
    const win = doc.defaultView;
    const box = doc.createElement('div');
    box.className = 'tt-measure';
    doc.body.appendChild(box);
    let max = 0;
    for (const row of Array.from(table.rows)) {
      const cell = row.cells[col];
      if (!cell) continue;
      const cs = win.getComputedStyle(cell);
      const wrap = doc.createElement('div');
      wrap.style.font = cs.font;
      wrap.style.letterSpacing = cs.letterSpacing;
      for (const ch of Array.from(cell.childNodes)) wrap.appendChild(ch.cloneNode(true));
      box.appendChild(wrap);
      let extra = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)
        + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
      const inner = cell.querySelector(':scope > .table-cell-wrapper');
      if (inner) {
        const ics = win.getComputedStyle(inner);
        extra += (parseFloat(ics.paddingLeft) || 0) + (parseFloat(ics.paddingRight) || 0);
      }
      max = Math.max(max, wrap.getBoundingClientRect().width + extra);
    }
    box.remove();
    const s = this.settings;
    return Math.min(s.maxAutoWidth, Math.max(s.minWidth, Math.ceil(max) + 4));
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
    const row = table.rows[0];
    if (!row) return null;
    const tr = table.getBoundingClientRect();
    if (e.clientY < tr.top - 2 || e.clientY > tr.bottom + 2) return null;
    const cells = row.cells;
    for (let i = 0; i < cells.length; i++) {
      const r = cells[i].getBoundingClientRect();
      if (Math.abs(e.clientX - r.right) <= HIT_ZONE) return { table, col: i, x: r.right };
    }
    return null;
  }

  onPointerMove(e) {
    if (this.drag) { this.onDragMove(e); return; }
    if (e.pointerType === 'touch' || e.buttons) { this.hideHover(); return; }
    const hit = this.hitTest(e);
    if (!hit) this.hideHover();
    else {
      this.hover = hit;
      this.showLine(hit.table, hit.x);
      hit.table.ownerDocument.body.classList.add('tt-col-hover');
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

  hideHover() {
    if (!this.hover) return;
    const doc = this.hover.table.ownerDocument;
    this.hover = null;
    doc.body.classList.remove('tt-col-hover');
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
    if (e.button !== 0 || e.pointerType === 'touch') return;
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
      this.applyWidths(d.table, d.widths);
    }
    const cell = d.table.rows[0] && d.table.rows[0].cells[d.col];
    if (cell) this.showLine(d.table, cell.getBoundingClientRect().right);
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
    this.store.patch(d.r.path, d.r.t, d.r.tables, { widths: d.widths });
    this.refreshAll();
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
    const left = Math.max(cr.left + 2, r.left - 26);
    const top = r.top - 26;
    if (top < cr.top || r.bottom < cr.top) { u.btn.classList.remove('is-visible'); return; }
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

    const menu = new Menu();
    menu.addItem((i) => checked(i.setTitle(t('headerRow')).setIcon('panel-top'), hrow)
      .onClick(() => this.patchTable(table, { headerRow: !hrow })));
    menu.addItem((i) => checked(i.setTitle(t('headerCol')).setIcon('panel-left'), hcol)
      .onClick(() => this.patchTable(table, { headerCol: !hcol })));
    menu.addItem((i) => i.setTitle(t('styleMenu')).setIcon('paintbrush')
      .onClick(() => this.sub(() => this.styleMenu(table, e), pos)));
    menu.addItem((i) => i.setTitle(t('densitySub')).setIcon('rows')
      .onClick(() => this.sub(() => this.densityMenu(table, e), pos)));
    menu.addItem((i) => i.setTitle(t('placeMenu')).setIcon('align-center-horizontal')
      .onClick(() => this.sub(() => this.placeMenu(table, e), pos)));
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
    menu.addItem((i) => i.setTitle(t('transpose')).setIcon('repeat')
      .onClick(() => this.transposeTable(table)));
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
    menu.addItem((i) => checked(i.setTitle(t('stFollow', { v: placeName(this.settings.place) })), !own)
      .onClick(() => this.patchTable(table, { place: undefined, touched: true })));
    menu.addSeparator();
    for (const x of ['left', 'center', 'right']) {
      menu.addItem((i) => checked(i.setTitle(t(x)).setIcon('align-' + x), own === x)
        .onClick(() => this.patchTable(table, { place: x, touched: true })));
    }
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
      const html = path.join(dir, 'picker.html');
      fs.writeFileSync(html, PICKER_HTML);
      const pt = remote.screen.getCursorScreenPoint();
      const stamp = Date.now().toString(36);
      displays.forEach((d, i) => {
        let src = (sources || []).find((s) => s.display_id && String(s.display_id) === String(d.id));
        if (!src && sources && sources.length === displays.length) src = sources[i];
        if (!src || !src.thumbnail || src.thumbnail.isEmpty()) return;
        // 截图以 data URL 交给取色页面：本地文件里的图片在 file:// 页面里算跨域，读不到像素
        const name = 'shot-' + stamp + '-' + i + '.js';
        const file = path.join(dir, name);
        fs.writeFileSync(file, 'window.__tsShot(' + JSON.stringify(src.thumbnail.toDataURL()) + ');');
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
        const lp = win.loadFile(html, { query: { shot: name, cur, hint: t('edHint'), x: inside ? String(pt.x - b.x) : '-1', y: inside ? String(pt.y - b.y) : '-1' } });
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
    const down = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.button !== 0) { this.cancelEyedropper(); return; }
      ed.x = e.clientX;
      ed.y = e.clientY;
      sample();
      const hex = ed.picked && ed.picked.hex;
      this.cancelEyedropper();
      if (isHex(hex)) { this.rememberColor(hex); this.applyColor(table, tg, hex); }
    };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.cancelEyedropper(); } };
    const ctx = (e) => { e.preventDefault(); e.stopPropagation(); this.cancelEyedropper(); };
    shield.addEventListener('pointermove', move);
    shield.addEventListener('pointerdown', down);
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
    this.store.patch(r.path, r.t, r.tables, fields);
    await this.editTable(r, alignTransform(cols, align));
    this.refreshAll();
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
    this.store.patch(r.path, r.t, r.tables, { [field]: list.length ? list : undefined, touched: true });
    this.processTable(table, true);
    this.refreshAll();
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
    this.store.patch(r.path, r.t, r.tables, { [field]: Object.keys(obj).length ? obj : undefined, touched: true });
    this.processTable(table, true);
    this.refreshAll();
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
    this.store.patch(r.path, r.t, r.tables, { [field]: list.length ? list : undefined, touched: true });
    this.processTable(table, true);
    this.refreshAll();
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
    this.store.patch(r.path, r.t, r.tables, fields);
    this.processTable(table, true);
    this.refreshAll();
  }

  fitColumns(table, cols) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    const widths = this.measure(table);
    for (const c of cols) widths[c] = this.naturalWidth(table, c);
    this.applyWidths(table, widths);
    this.store.patch(r.path, r.t, r.tables, { widths });
    this.processTable(table, true);
    this.refreshAll();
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
    this.store.patch(r.path, r.t, r.tables, { widths });
    this.processTable(table, true);
    this.refreshAll();
  }

  resetWidths(table) {
    const r = this.resolve(table);
    this.clearWidths(table);
    if (!r) return;
    this.store.patch(r.path, r.t, r.tables, { widths: null });
    this.processTable(table, true);
    this.refreshAll();
  }

  clearAdjustments(table) {
    const r = this.resolve(table);
    if (!r) return;
    this.store.remove(r.path, r.t, r.tables);
    this.processTable(table, true);
    this.refreshAll();
  }

  async copyAs(table, fmt) {
    const r = this.resolve(table);
    if (!r) { new Notice(t('unresolved')); return; }
    const grid = tableGrid(r.t);
    const aligns = r.t.aligns || [];
    const labels = { csv: 'CSV', tsv: 'TSV', html: 'HTML', latex: 'LaTeX' };
    let text = '';
    let html = null;
    if (fmt === 'csv') text = toCSV(grid);
    else if (fmt === 'tsv') text = toTSV(grid);
    else if (fmt === 'latex') text = toLaTeX(grid, aligns);
    else { html = toHTML(grid, aligns); text = html; }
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
      ed.replaceRange(res.replacement, { line: res.start, ch: 0 }, { line: res.end, ch: ed.getLine(res.end).length });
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
    const e = this.store.find(r.path, r.t, r.tables);
    const carry = {};
    if (e) {
      for (const k of ['density', 'headerRow', 'headerCol', 'style', 'place', 'freezeRow', 'freezeCol']) {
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
    this.refreshAll();
  }

  /* ---------------- 命令 ---------------- */

  addCommands() {
    this.addCommand({
      id: 'reset-all-tables-in-note',
      name: t('cmdResetNote'),
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f) return false;
        if (!checking) {
          delete this.data.tables[f.path];
          this.requestSave();
          this.refreshAll();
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
      id: 'reset-table-at-cursor',
      name: t('cmdResetCursor'),
      editorCheckCallback: (checking, editor, view) => {
        const r = tableAtCursor(editor, view);
        if (!r) return false;
        if (!checking) { this.store.remove(r.path, r.t, r.tables); this.refreshAll(); }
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

    new Setting(containerEl).setName(t('secWidth')).setHeading();

    const num = (name, desc, key, lo, hi) => new Setting(containerEl).setName(name).setDesc(desc)
      .addText((x) => {
        x.inputEl.type = 'number';
        x.setValue(String(s[key])).onChange((v) => {
          const n = parseInt(v, 10);
          if (!isNaN(n) && n >= lo && n <= hi) { s[key] = n; save(); }
        });
      });
    num(t('minW'), t('minWDesc'), 'minWidth', 20, 400);
    num(t('defW'), t('defWDesc'), 'defaultWidth', 40, 1000);
    num(t('maxW'), t('maxWDesc'), 'maxAutoWidth', 100, 2000);

    new Setting(containerEl).setName(t('secGeneral')).setHeading();

    new Setting(containerEl).setName(t('enableReading')).addToggle((x) =>
      x.setValue(s.enableReading).onChange((v) => { s.enableReading = v; save(); }));

    new Setting(containerEl).setName(t('enableLive')).addToggle((x) =>
      x.setValue(s.enableLivePreview).onChange((v) => { s.enableLivePreview = v; save(); }));

    new Setting(containerEl)
      .setName(t('clear'))
      .setDesc(t('clearDesc', { n: p.store.count() }))
      .addButton((b) => b.setButtonText(t('clearBtn')).setWarning().onClick(() => {
        p.data.tables = {};
        p.requestSave();
        p.refreshAll();
        new Notice(t('cleared'));
        this.display();
      }));
  }
}

module.exports = TableStudioPlugin;
