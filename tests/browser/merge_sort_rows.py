import sys, json
from playwright.sync_api import sync_playwright
import os, tempfile
OUT = os.environ.get('TT_OUT') or tempfile.gettempdir()  # screenshots go here
PLUG = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..') + os.sep
main = open(PLUG + 'main.js').read(); css = open(PLUG + 'styles.css').read()
MD = "# t\n| 地区 | 一月 | 二月 | 三月 |\n| --- | --- | --- | --- |\n| 华北 | 120 | 80 | 95 |\n| 华东 | 200 | 150 | 175 |\n| 华南 | 90 | 60 | 70 |\n| 西南 | 30 | 45 | 50 |\n\n| 项目 | 值 |\n| --- | --- |\n| x | 1 |\n| y | 2 |\n"
mock = r"""
window.__saved = null; window.__notices = []; window.__menus = []; window.__clip = []; window.__lang = 'zh';Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__clip.push(['text', t]); }, write: async (items) => { window.__clip.push(['items', items.map(i => i.types.join(','))]); } } });if (!window.ClipboardItem) window.ClipboardItem = class { constructor(o){ this.types = Object.keys(o); } };
class Plugin { constructor(app){ this.app = app; this.pps = []; this.__l=[]; }
  registerDomEvent(el,t,cb,o){ el.addEventListener(t,cb,o); this.__l.push([el,t,cb,o]); } registerEvent(){} registerMarkdownPostProcessor(f){ this.pps.push(f); }
  addSettingTab(){} addCommand(){} async loadData(){ return window.__saved; } async saveData(d){ window.__saved = JSON.parse(JSON.stringify(d)); } }
class Item { setDisabled(d){this.disabled=d;return this} setTitle(t){this.title=t;return this} setIcon(i){this.icon=i;return this} setChecked(c){this.checked=c;return this} onClick(c){this.cb=c;return this} }
class TFile {}
const obs = { getLanguage: () => window.__lang, Plugin, PluginSettingTab: class{}, Setting: class{}, MarkdownView: class{}, TFile,
  setIcon(el, name){ el.setAttribute('data-icon', name); el.textContent = '•'; },
  Notice: class{ constructor(m){ if (typeof m === 'string') window.__notices.push(m); else (window.__toasts = window.__toasts || []).push(this); this.m = m; } hide(){ this.hidden = true; } },
  Menu: class{ constructor(){ this.items=[]; window.__menus.push(this); } addItem(f){ const it=new Item(); f(it); this.items.push(it); return this; } addSeparator(){return this} showAtMouseEvent(){} showAtPosition(p){ this.pos=p; } } };
const app = { workspace: { onLayoutReady(cb){ cb(); }, on(){ return {}; }, iterateAllLeaves(){}, getActiveFile(){ return null; } },
  vault: { on(){ return {}; }, getAbstractFileByPath(){ return new TFile(); }, async process(f, fn){ window.__md = fn(window.__md); window.__renderAll(); return window.__md; }, async cachedRead(){ return window.__md; } } };
window.__boot = async function(){
  if (window.__p){ window.__p.onunload(); window.__p.__l.forEach(([e,t,c,o])=>e.removeEventListener(t,c,o)); }
  const module = { exports: {} };
  (new Function('require','module','exports', window.__src))((m)=>obs, module, module.exports);
  const P = module.exports; const p = new P(app); await p.onload(); window.__p = p; };
function cellsOf(line){ let s=line.trim(); if(s.startsWith('|')) s=s.slice(1); if(s.endsWith('|')&&!s.endsWith('\\|')) s=s.slice(0,-1); return s.split(/(?<!\\)\|/).map(x=>x.trim().replace(/\\\|/g,'|')); }
function buildTable(lines, s, e, wrap){
  const tb=document.createElement('table'); const sep=cellsOf(lines[s+1]); const al=sep.map(c=>c.startsWith(':')&&c.endsWith(':')?'center':c.endsWith(':')?'right':c.startsWith(':')?'left':'');
  const th=document.createElement('thead'); const tr=document.createElement('tr'); cellsOf(lines[s]).forEach((c,i)=>{const x=document.createElement('th'); if(wrap){const w=document.createElement('div'); w.className='table-cell-wrapper'; w.textContent=c; x.appendChild(w);} else x.textContent=c; if(al[i]) x.style.textAlign=al[i]; tr.appendChild(x);}); th.appendChild(tr); tb.appendChild(th);
  const bd=document.createElement('tbody'); for(let k=s+2;k<=e;k++){ const r=document.createElement('tr'); cellsOf(lines[k]).forEach((c,i)=>{const x=document.createElement('td'); if(wrap){const w=document.createElement('div'); w.className='table-cell-wrapper'; w.textContent=c; x.appendChild(w);} else x.textContent=c; if(al[i]) x.style.textAlign=al[i]; r.appendChild(x);}); bd.appendChild(r);} tb.appendChild(bd); return tb; }
window.__renderAll = function(){
  const host=document.querySelector('#view'), lp=document.querySelector('#lp'); host.innerHTML=''; lp.innerHTML='';
  const lines=window.__md.split('\n'); let first=true;
  for(let i=0;i<lines.length-1;i++){ if(!lines[i].includes('|')||!/^\s*\|?\s*:?-+/.test(lines[i+1])) continue; let e=i+1; while(e+1<lines.length && lines[e+1].includes('|')) e++;
    const ctx={ sourcePath:'note.md', getSectionInfo(){ return { text: window.__md, lineStart:i, lineEnd:e }; } };
    const el=document.createElement('div'); el.className='el-table'; el.appendChild(buildTable(lines,i,e)); window.__p.pps.forEach(f=>f(el,ctx)); host.appendChild(el);
    if(first){ const w=document.createElement('div'); w.className='cm-table-widget'; w.appendChild(buildTable(lines,i,e,true)); window.__p.pps.forEach(f=>f(w,ctx)); lp.appendChild(w); first=false; }
    i=e; } };
"""
page_html = f"""<html><head><style>html,body,table{{font-family:"DejaVu Sans","Noto Sans CJK SC",sans-serif}} 
:root{{--background-secondary:#eeeeee;--background-modifier-border:#cccccc;--background-modifier-border-hover:#999;--interactive-accent:#2383e2;--background-primary:#fff;--background-modifier-hover:#f3f3f3}}
{css}
body{{font:16px sans-serif;margin:0}} table{{border-collapse:collapse}} th,td{{border:1px solid #999;padding:4px 8px}}
.cm-content{{padding:4px 0;line-height:1.4}} .cm-line{{padding:0 2px 0 6px}} .table-cell-wrapper{{padding:4px 8px}} .markdown-source-view td,.markdown-source-view th{{padding:0}} .markdown-preview-view{{width:760px;height:420px;overflow:auto;padding:40px}} .markdown-source-view{{width:760px;padding:40px}}</style></head>
<body><div class="markdown-preview-view markdown-rendered"><div id="view"></div></div>
<div class="markdown-source-view is-live-preview"><div id="lp"></div></div></body></html>"""
ok = True
def check(cond, msg):
    global ok; print(('PASS ' if cond else 'FAIL ') + msg); ok = ok and bool(cond)
with sync_playwright() as pw:
    b = pw.chromium.launch(); pg = b.new_page(viewport={'width': 1000, 'height': 1000})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.set_content(page_html)
    pg.evaluate("([s,m,mk]) => { window.__src=s; window.__md=m; (new Function(mk))(); }", [main, MD, mock])
    pg.evaluate("window.__boot()"); pg.evaluate("window.__renderAll()"); pg.wait_for_timeout(100)
    T2 = "document.querySelectorAll('#view table')[1]"
    cls = lambda sel: pg.evaluate(f"Array.from({sel}.classList)")
    md = lambda: pg.evaluate("window.__md")
    menu = lambda: pg.evaluate("window.__menus[window.__menus.length-1].items.map(i=>i.title + (i.checked?' [x]':''))")
    def click_item(sub):
        found = pg.evaluate("(s)=>{const m=window.__menus[window.__menus.length-1]; const it=m.items.find(i=>i.title.includes(s)); if(!it) return false; it.cb(); return true;}", sub)
        pg.wait_for_timeout(150); return found
    def pick(color):
        pg.click('.tt-color-pop.is-visible .tt-pop-item[data-color="%s"]' % color); pg.wait_for_timeout(150)
    def open_menu(sel):
        r = pg.evaluate(f"(()=>{{const r={sel}.rows[1].cells[0].getBoundingClientRect();return [r.left+10,r.top+10]}})()")
        pg.mouse.move(r[0], r[1]); pg.wait_for_timeout(50)
        vis = pg.evaluate("document.querySelector('.tt-table-btn').classList.contains('is-visible')")
        bx = pg.evaluate("(()=>{const r=document.querySelector('.tt-table-btn').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
        pg.mouse.move(bx[0], bx[1], steps=4); pg.mouse.click(bx[0], bx[1]); pg.wait_for_timeout(50)
        return vis

    T1 = "document.querySelectorAll('#view table')[0]"
    LP1 = "document.querySelectorAll('#lp table')[0]"
    def click_cell(sel, i, j):
        r = pg.evaluate(f"(()=>{{const r={sel}.rows[{i}].cells[{j}].getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
        pg.mouse.click(r[0], r[1]); pg.wait_for_timeout(30)
    bgv = lambda sel, i, j: pg.evaluate(f"(()=>{{const c={sel}.rows[{i}].cells[{j}]; const a=c.getAttribute('data-tt-bg')||''; return a.startsWith('#') ? (c.style.getPropertyValue('--tt-cell-bg')===a ? a : 'STYLE-LOST') : (a ? 'var(--tt-'+a+')' : '')}})()")
    al = lambda sel, i, j: pg.evaluate(f"getComputedStyle({sel}.rows[{i}].cells[{j}]).textAlign")
    def color_target(sel, i, j, target_label):
        click_cell(sel, i, j); open_menu(sel); click_item('背景色…'); pg.wait_for_timeout(60)
        click_item(target_label); pg.wait_for_timeout(100)


    T2 = "document.querySelectorAll('#view table')[1]"
    def select(cells):
        pg.evaluate(f"(cs)=>{{const t={LP1}; t.querySelectorAll('.is-selected').forEach(c=>c.classList.remove('is-selected')); cs.forEach(([i,j])=>t.rows[i].cells[j].classList.add('is-selected'));}}", cells)
        pg.evaluate("window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))"); pg.wait_for_timeout(120)
    def unselect():
        pg.evaluate(f"{LP1}.querySelectorAll('.is-selected').forEach(c=>c.classList.remove('is-selected'))")
    btn = lambda label: pg.evaluate("(l)=>{const b=Array.from(document.querySelectorAll('.tt-sel-bar.is-visible .tt-sel-btn')).find(x=>x.getAttribute('aria-label')===l); return b ? (b.classList.contains('is-disabled') ? 'disabled' : 'enabled') : null}", label)
    labels = lambda: pg.evaluate("Array.from(document.querySelectorAll('.tt-sel-bar.is-visible .tt-sel-btn')).map(x=>x.getAttribute('aria-label'))")
    def press(label):
        pg.click(f'.tt-sel-bar.is-visible .tt-sel-btn[aria-label="{label}"]'); pg.wait_for_timeout(200)
    body = lambda: md().split('\n')[3:7]
    span = lambda sel, i, j: pg.evaluate(f"(()=>{{const c={sel}.rows[{i}].cells[{j}]; return [c.rowSpan, c.colSpan, getComputedStyle(c).display]}})()")

    # colors set before merging must survive the text change
    color_target(T1, 2, 0, '第 2 行'); pick('red')
    color_target(T1, 1, 2, '第 3 列'); pick('blue')

    # ---- merge a 2x2 block that has content → asks what to keep ----
    select([[1, 1], [1, 2], [2, 1], [2, 2]])
    check(btn('合并单元格') == 'enabled', 'selection toolbar offers 合并单元格 for a rectangular selection %s' % labels())
    press('合并单元格')
    check(menu()[:3] == ['这些格子里也有内容：', '只保留左上角内容', '合并全部内容'], 'asks what to do with the other cells\' content %s' % menu()[:3])
    click_item('只保留左上角内容'); pg.wait_for_timeout(200)
    check(body()[:2] == ['| 华北 | 120 | < | 95 |', '| 华东 | ^ | ^ | 175 |'], 'Markdown gets < and ^ (Sheets Extended syntax) %s' % body()[:2])
    check(span(LP1, 1, 1) == [2, 2, 'table-cell'] and span(LP1, 1, 2)[2] == 'none' and span(LP1, 2, 1)[2] == 'none' and span(LP1, 2, 2)[2] == 'none',
          'Live Preview shows one 2x2 cell, covered cells hidden %s' % [span(LP1, 1, 1), span(LP1, 2, 2)])
    check(span(T1, 1, 1) == [2, 2, 'table-cell'] and span(T1, 2, 1)[2] == 'none', 'reading view shows the merge too')
    check(bgv(T1, 2, 0) == 'var(--tt-red)' and bgv(T1, 2, 3) == 'var(--tt-red)' and bgv(T1, 3, 2) == 'var(--tt-blue)',
          'row and column colors set before merging are kept (%s, %s)' % (bgv(T1, 2, 3), bgv(T1, 3, 2)))
    lay = pg.evaluate(f"(()=>{{const t={T1}, a=t.rows[1].cells[1].getBoundingClientRect(), b=t.rows[2].cells[3].getBoundingClientRect(), c=t.rows[1].cells[3].getBoundingClientRect(); return [Math.round(a.bottom), Math.round(b.bottom), Math.round(a.right), Math.round(c.left)]}})()")
    check(lay[0] == lay[1] and lay[2] == lay[3], 'merged cell spans exactly two rows and two columns on screen %s' % lay)

    # ---- invalid selections ----
    select([[3, 1], [3, 2], [4, 1]])
    check(btn('只能合并矩形区域') == 'disabled', 'L-shaped selection: merge disabled, explains why %s' % labels())
    select([[0, 3], [1, 3]])
    check(btn('标题行不能和下面的行合并') == 'disabled', 'header + body: merge disabled, explains why')

    # ---- statistics on the toolbar ----
    select([[3, 1], [3, 2], [3, 3]])
    stats = pg.evaluate("document.querySelector('.tt-sel-bar.is-visible .tt-sel-stats').textContent")
    check(stats == '计数 3 · 求和 220 · 平均 73.333333 · 最小 60 · 最大 90', 'selection statistics %s' % stats)
    pg.evaluate("window.__p.settings.selStats = false"); select([[3, 1], [3, 2], [3, 3]])
    check(not pg.evaluate("!!document.querySelector('.tt-sel-bar.is-visible .tt-sel-stats')"), 'statistics can be turned off in settings')
    pg.evaluate("window.__p.settings.selStats = true")

    # ---- merge joining content ----
    select([[3, 2], [3, 3]]); press('合并单元格'); click_item('合并全部内容'); pg.wait_for_timeout(200)
    check(body()[2] == '| 华南 | 90 | 60 70 | < |', 'merge combining content %s' % body()[2])

    # ---- unmerge ----
    select([[1, 1], [1, 2]])
    check(btn('取消合并') == 'enabled' and btn('合并单元格') is None, 'selecting a merged cell offers 取消合并 %s' % labels())
    press('取消合并')
    check(body()[:2] == ['| 华北 | 120 |  | 95 |', '| 华东 |  |  | 175 |'] and span(LP1, 1, 1) == [1, 1, 'table-cell'], 'unmerge clears the covered cells %s' % body()[:2])
    check(bgv(T1, 2, 3) == 'var(--tt-red)', 'row color still there after unmerging')
    unselect()

    # ---- sort (horizontal merges are fine) ----
    pg.evaluate("window.__md = window.__md.replace('| 华北 | 120 |  | 95 |', '| 华北 | 120 | 80 | 95 |').replace('| 华东 |  |  | 175 |', '| 华东 | 200 | 150 | 175 |'); window.__renderAll()")
    pg.wait_for_timeout(150)
    click_cell(T1, 1, 1); open_menu(T1); click_item('排序…')
    check(menu()[:2] == ['升序：第 2 列「一月」', '降序：第 2 列「一月」'], 'sort menu offers the current column %s' % menu()[:2])
    click_item('升序：第 2 列'); pg.wait_for_timeout(150)
    check([l.split('|')[1].strip() for l in body()] == ['西南', '华南', '华北', '华东'], 'sorted by 一月 ascending %s' % body())
    check(bgv(T1, 4, 0) == 'var(--tt-red)' and bgv(T1, 2, 0) == '', 'row color moves with its row when sorting')
    open_menu(T1); click_item('排序…'); click_item('按第 1 列'); click_item('降序')
    check([l.split('|')[1].strip() for l in body()] == ['西南', '华南', '华东', '华北'], 'sort by another column, descending (pinyin) %s' % [l.split('|')[1].strip() for l in body()])

    # ---- vertical merge blocks sorting ----
    select([[1, 0], [2, 0]]); press('合并单元格'); click_item('只保留左上角内容'); pg.wait_for_timeout(150); unselect()
    before = md()
    open_menu(T1); click_item('排序…'); click_item('升序')
    check(md() == before and '跨行合并' in pg.evaluate("window.__notices[window.__notices.length-1]"), 'sorting refused while rows are merged')

    # ---- duplicate / insert rows ----
    click_cell(T1, 3, 1); open_menu(T1); click_item('复制当前行')
    rows = md().split('\n')[3:9]
    check(rows[2] == rows[3] and '华东' in rows[3] and bgv(T1, 4, 0) == 'var(--tt-red)' and bgv(T1, 5, 0) == '', 'duplicate row inserts a copy below, with its color %s' % rows[2:4])
    click_cell(T1, 1, 1); open_menu(T1); click_item('在下方插入行…'); click_item('2 行')
    rows = md().split('\n')[3:10]
    check(rows[2] == '|  |  |  |  |' and rows[3] == '|  |  |  |  |' and rows[1].startswith('| ^ '), 'insert below a vertically merged cell goes after the merge %s' % rows[:4])
    select([[5, 0], [5, 1], [5, 2], [5, 3], [6, 0], [6, 1], [6, 2], [6, 3]])
    check('复制所选的 2 行' in labels() and '在下方插入 2 行' in labels(), 'whole rows selected: toolbar offers duplicate / insert %s' % labels())
    unselect()

    # ---- crosshair ----
    pg.evaluate("window.__p.settings.crosshair = true")
    r = pg.evaluate(f"(()=>{{const r={T1}.rows[4].cells[2].getBoundingClientRect();return [r.left+5,r.top+5]}})()")
    pg.mouse.move(r[0], r[1]); pg.wait_for_timeout(60)
    xh = pg.evaluate(f"Array.from({T1}.rows).map(tr=>Array.from(tr.cells).map(c=>c.getAttribute('data-tt-xh')||'.').join(''))")
    check(xh[4] == '1121' and all(row[2] == '1' for k, row in enumerate(xh) if k != 4), 'hover highlights the row and column %s' % xh)
    pg.evaluate("window.__p.settings.crosshair = false"); pg.mouse.move(r[0] + 2, r[1] + 2); pg.wait_for_timeout(60)
    check(pg.evaluate(f"{T1}.querySelectorAll('[data-tt-xh]').length") == 0, 'crosshair off: no highlight')

    # ---- diagonal header ----
    open_menu(T2); click_item('斜线表头')
    check('/' in pg.evaluate("window.__notices[window.__notices.length-1]"), 'turning it on explains how to write the two labels')
    pg.evaluate("window.__md = window.__md.replace('| 项目 | 值 |', '| 项目/类别 | 值 |'); window.__renderAll()"); pg.wait_for_timeout(150)
    dg = pg.evaluate(f"(()=>{{const c={T2}.rows[0].cells[0]; return [c.getAttribute('data-tt-diag'), getComputedStyle(c,'::after').content, getComputedStyle(c,'::before').content, getComputedStyle(c).fontSize, getComputedStyle(c,'::after').color, getComputedStyle(c).backgroundImage.includes('linear-gradient')]}})()")
    check(dg[:3] == ['1', '"项目"', '"类别"'] and dg[3] == '0px' and dg[4] != 'rgba(0, 0, 0, 0)' and dg[5], 'diagonal header: line, 项目 bottom-left, 类别 top-right %s' % dg)
    rr = pg.evaluate(f"(()=>{{const r={T2}.rows[0].cells[0].getBoundingClientRect();return [r.left-60,r.top-30,r.width+120,r.height+60]}})()")
    pg.screenshot(path=os.path.join(OUT, 'diag.png'), clip={'x': rr[0], 'y': rr[1], 'width': rr[2], 'height': rr[3]})

    # ---- merged header + column widths ----
    select([[0, 1], [0, 2]]); press('合并单元格'); click_item('只保留左上角内容'); pg.wait_for_timeout(150); unselect()
    check(md().split('\n')[1] == '| 地区 | 一月 | < | 三月 |' and bgv(T1, 3, 2) == 'var(--tt-blue)', 'header cells merge; column color survives the header change %s' % md().split('\n')[1])
    open_menu(T1); click_item('平均分配列宽'); pg.wait_for_timeout(150)
    lw = pg.evaluate(f"(()=>{{const t={T1}; const row=Array.from(t.rows).find(r=>r.cells[0].style.width); return [t.classList.contains('tt-layout-auto'), row ? row.rowIndex : -1, Array.from(t.rows[3].cells).map(c=>Math.round(c.getBoundingClientRect().width))]}})()")
    check(lw[0] and lw[1] > 0 and max(lw[2]) - min(lw[2]) <= 2, 'widths go on a row without merges, columns come out even %s' % lw)
    hit = pg.evaluate(f"(()=>{{const t={T1}; const c=t.rows[3].cells[1].getBoundingClientRect(); const h=window.__p.hitTest({{target:t.rows[0].cells[1], clientX:c.right, clientY:c.top+3}}); return h && h.col}})()")
    check(hit == 1, 'the border inside a merged header still resizes column 2 (%s)' % hit)

    # ---- Live Preview cursor never lands in a hidden cell ----
    res = pg.evaluate(r"""() => {
      const text = window.__md; let cur;
      const view = { editor: { getValue: () => text, getLine: (n) => text.split('\n')[n], getCursor: () => cur, setCursor: (p) => { cur = p; } } };
      const tbStart = 1; const at = (i, j) => { const line = i === 0 ? tbStart : tbStart + 1 + i; const l = text.split('\n')[line]; let n = 0, p = 0; for (; p < l.length; p++) { if (l[p] === '|') { if (n === j + 1) break; n++; } } return { line, ch: p - 1 }; };
      const cellOf = () => window.__p.cursorCell(view);
      const out = [];
      // header: 地区 | 一月 | < | 三月 → Tab from 一月 lands in hidden 二月 → skip to 三月
      cur = at(0, 1); let before = cellOf(); cur = at(0, 2); window.__p.fixCursor(view, before, true, false); let c = cellOf(); out.push([c.i, c.j]);
      // ArrowLeft from 三月 into hidden 二月 → go to 一月 (owner)
      cur = at(0, 3); before = cellOf(); cur = at(0, 2); window.__p.fixCursor(view, before, false, false); c = cellOf(); out.push([c.i, c.j]);
      // ArrowDown from the vertically merged 西南 (row 1) into hidden row 2 → skip below the merge
      cur = at(1, 0); before = cellOf(); cur = at(2, 0); window.__p.fixCursor(view, before, true, true); c = cellOf(); out.push([c.i, c.j]);
      return out;
    }""")
    check(res == [[0, 3], [0, 1], [3, 0]], 'cursor skips hidden cells: Tab past, left to the merged cell, down past the merge %s' % res)

    pg.screenshot(path=os.path.join(OUT, 'merge.png'), clip={'x': 0, 'y': 0, 'width': 780, 'height': 330})
    print(md())
    check(not errs, 'no page errors %s' % errs[:3])
    b.close()
print('ALL OK' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
