import sys, json
from playwright.sync_api import sync_playwright
import os, tempfile
OUT = os.environ.get('TT_OUT') or tempfile.gettempdir()  # screenshots go here
PLUG = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..') + os.sep
main = open(PLUG + 'main.js').read(); css = open(PLUG + 'styles.css').read()
MD = "# t\n| Name | Description | N |\n| --- | --- | --- |\n| apple | a fairly long description of an apple that wraps | 1 |\n| b | short | 22 |\n\n| 参数 | 符号 | 值 |\n| --- | --- | --- |\n| 半径 | r | 120 |\n| 长度 | L | 25 |\n"
mock = r"""
window.__saved = null; window.__notices = []; window.__menus = []; window.__clip = []; window.__lang = 'zh';Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__clip.push(['text', t]); }, write: async (items) => { window.__clip.push(['items', items.map(i => i.types.join(','))]); } } });if (!window.ClipboardItem) window.ClipboardItem = class { constructor(o){ this.types = Object.keys(o); } };
class Plugin { constructor(app){ this.app = app; this.pps = []; this.__l=[]; }
  registerDomEvent(el,t,cb,o){ el.addEventListener(t,cb,o); this.__l.push([el,t,cb,o]); } registerEvent(){} registerMarkdownPostProcessor(f){ this.pps.push(f); }
  addSettingTab(){} addCommand(){} async loadData(){ return window.__saved; } async saveData(d){ window.__saved = JSON.parse(JSON.stringify(d)); } }
class Item { setTitle(t){this.title=t;return this} setIcon(i){this.icon=i;return this} setChecked(c){this.checked=c;return this} onClick(c){this.cb=c;return this} }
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
    # 1. defaults
    c = cls(T2); print('T2 classes', c)
    check('tt-managed' in c and 'tt-hrow' in c and 'tt-adjusted' not in c, 'fresh table: header row highlighted, not "adjusted"')
    bg = pg.evaluate(f"getComputedStyle({T2}.querySelector('th')).backgroundColor")
    check(bg == 'rgb(238, 238, 238)', 'header row background applied (%s)' % bg)
    pad0 = pg.evaluate(f"getComputedStyle({T2}.querySelector('td')).paddingTop")
    check(pad0 == '4px', 'untouched table keeps original padding (%s)' % pad0)
    # 2. menu: header column
    check(open_menu(T2), 'hovering a table shows the ⋯ button')
    print('menu', menu())
    check(click_item('标题列高亮'), 'menu has header column toggle')
    c = cls(T2); check('tt-hcol' in c and 'tt-adjusted' in c and 'tt-d-c' in c and 'tt-va-middle' in c, 'header column on; table now adjusted with comfortable spacing')
    pad1 = pg.evaluate(f"getComputedStyle({T2}.querySelector('td')).paddingTop"); h1 = pg.evaluate(f"{T2}.rows[1].getBoundingClientRect().height")
    check(pad1 == '8px' and h1 >= 36, 'comfortable spacing: padding %s, row height %.0f' % (pad1, h1))
    fc = pg.evaluate(f"getComputedStyle({T2}.rows[1].cells[0]).backgroundColor"); check(fc == 'rgb(238, 238, 238)', 'first column highlighted')
    # 3. align current column via menu
    r = pg.evaluate(f"(()=>{{const r={T2}.rows[1].cells[2].getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
    pg.mouse.click(r[0], r[1])
    open_menu(T2); click_item('文字对齐')
    pg.wait_for_timeout(50); items = menu(); print('align menu', items)
    check(any('第 3 列「值」' in i for i in items) and any('第 1 行' in i for i in items) and any('整个表格' in i for i in items), 'align menu offers this column / this row / whole table')
    click_item('第 3 列「值」：居中')
    check('| --- | --- | :---: |' in md(), 'column alignment written into Markdown separator')
    al = pg.evaluate(f"getComputedStyle({T2}.rows[1].cells[2]).textAlign"); check(al == 'center', 're-rendered column is centered')
    check('tt-hcol' in cls(T2), 'table settings survive re-render after edit')
    # 4. row align
    r = pg.evaluate(f"(()=>{{const r={T2}.rows[2].cells[0].getBoundingClientRect();return [r.left+5,r.top+5]}})()")
    pg.mouse.click(r[0], r[1]); open_menu(T2); click_item('文字对齐'); click_item('第 2 行：靠右')
    ra = pg.evaluate(f"[{T2}.rows[2].cells[0].getAttribute('data-tt-align'), getComputedStyle({T2}.rows[2].cells[2]).textAlign, getComputedStyle({T2}.rows[1].cells[0]).textAlign]")
    check(ra[0] == 'right' and ra[1] == 'right' and ra[2] != 'right', 'row alignment applies to that row only and overrides column alignment %s' % ra)
    # 5. whole table
    open_menu(T2); click_item('文字对齐'); click_item('整个表格：靠左')
    check('| :--- | :--- | :--- |' in md(), 'whole-table alignment written to all columns')
    check(pg.evaluate(f"{T2}.rows[2].cells[0].getAttribute('data-tt-align')") == 'left', 'whole-table alignment overrides row alignment')
    # 6. density spacious, then transpose
    open_menu(T2); click_item('行距…'); click_item('宽松')
    pad2 = pg.evaluate(f"getComputedStyle({T2}.querySelector('td')).paddingTop"); check(pad2 == '12px', 'per-table spacious spacing (%s)' % pad2)
    open_menu(T2); click_item('行列互换')
    m = md(); print(m)
    check('| 参数 | 半径 | 长度 |\n| --- | --- | --- |\n| 符号 | r | L |\n| 值 | 120 | 25 |' in m, 'transpose rewrote the table')
    c = cls(T2); check('tt-hcol' in c and 'tt-d-s' in c, 'header column + spacing carried over after transpose')
    check(any('转置' in n for n in pg.evaluate("window.__notices")), 'transpose notice shown')
    # 7. LP selection toolbar: select first column of the LP copy of table 1
    pg.evaluate("document.querySelectorAll('#lp table tr').forEach(tr=>tr.cells[1].classList.add('is-selected'))")
    pg.evaluate("window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))"); pg.wait_for_timeout(150)
    bar = pg.evaluate("[document.querySelector('.tt-sel-bar').classList.contains('is-visible'), document.querySelector('.tt-sel-bar .tt-sel-label').textContent]")
    check(bar[0] and bar[1] == '1 列', 'selecting a whole column shows the toolbar (%s)' % bar[1])
    pg.click('.tt-sel-bar .tt-sel-btn[aria-label="靠右"]'); pg.wait_for_timeout(150)
    check('| --- | ---: | --- |' in md(), 'toolbar right-aligned the selected column')
    # rows selection
    pg.evaluate("document.querySelectorAll('#lp table tr').forEach((tr,i)=>{ Array.from(tr.cells).forEach(c=>c.classList.toggle('is-selected', i===1)); })")
    pg.evaluate("window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))"); pg.wait_for_timeout(150)
    check(pg.evaluate("document.querySelector('.tt-sel-bar .tt-sel-label').textContent") == '1 行', 'selecting a whole row switches toolbar to row mode')
    pg.click('.tt-sel-bar .tt-sel-btn[aria-label="居中"]'); pg.wait_for_timeout(150)
    check(pg.evaluate("Array.from(document.querySelectorAll('#lp table')[0].rows[1].cells).every(c=>c.getAttribute('data-tt-align')==='center')"), 'toolbar centered the selected row')
    # 8. header row off for table 1
    T1 = "document.querySelectorAll('#view table')[0]"
    open_menu(T1); click_item('标题行高亮')
    check('tt-hrow' not in cls(T1), 'header row highlight can be turned off per table')
    # 9. resize still works
    rr = pg.evaluate(f"(()=>{{const r={T1}.rows[0].cells[0].getBoundingClientRect();return [r.right,(r.top+r.bottom)/2, r.width]}})()")
    pg.mouse.move(rr[0]-20, rr[1]); pg.mouse.move(rr[0], rr[1]); pg.mouse.down(); pg.mouse.move(rr[0]+50, rr[1], steps=5); pg.mouse.up(); pg.wait_for_timeout(600)
    w = pg.evaluate(f"{T1}.rows[0].cells[0].getBoundingClientRect().width"); check(abs(w - rr[2] - 50) <= 2, 'column resizing still works (%.0f -> %.0f)' % (rr[2], w))

    # ---------- 1.2.0 features ----------
    T1 = "document.querySelectorAll('#view table')[0]"
    # styles: three-line on T1
    open_menu(T1); click_item('样式…'); print('style menu', menu()); click_item('三线表')
    st = pg.evaluate(f"(()=>{{const th={T1}.querySelector('th'), td={T1}.querySelector('td'); const a=getComputedStyle(th), b=getComputedStyle(td); return [a.borderTopWidth, a.borderBottomWidth, b.borderLeftStyle, a.backgroundColor]}})()")
    check(st[0] == '2px' and st[1] == '1px' and st[2] == 'none' and st[3] == 'rgba(0, 0, 0, 0)', 'three-line style: top 2px, header rule 1px, no vertical lines, no fill %s' % st)
    # zebra on T2
    open_menu(T2); click_item('样式…'); click_item('斑马纹')
    z = pg.evaluate(f"[getComputedStyle({T2}.rows[2].cells[1]).backgroundColor, getComputedStyle({T2}.rows[1].cells[1]).backgroundColor]")
    check(z[0] != 'rgba(0, 0, 0, 0)' and z[1] == 'rgba(0, 0, 0, 0)', 'zebra stripes on even body rows %s' % z)
    # freeze header row + first column on T2
    open_menu(T2); click_item('冻结标题行'); open_menu(T2); click_item('冻结首列')
    fz = pg.evaluate(f"[getComputedStyle({T2}.querySelector('th')).position, getComputedStyle({T2}.rows[1].cells[0]).position, getComputedStyle({T2}.parentElement).overflowY, getComputedStyle({T2}.parentElement).maxHeight]")
    check(fz[0] == 'sticky' and fz[1] == 'sticky' and fz[2] == 'auto' and fz[3].endswith('px'), 'freeze header row and first column (sticky inside a scroll box) %s' % fz)
    # ⋯ button stays at the visible top-left corner while the frozen table scrolls inside its box
    pg.evaluate(f"(()=>{{const b={T2}.parentElement; b.style.maxHeight='70px'; b.style.maxWidth='120px'; }})()")
    hb = pg.evaluate(f"(()=>{{const r={T2}.rows[1].cells[1].getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
    pg.mouse.move(hb[0], hb[1]); pg.wait_for_timeout(50)
    btn = lambda: pg.evaluate("(()=>{const b=document.querySelector('.tt-table-btn'); const r=b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), b.classList.contains('is-visible')]})()")
    b0 = btn()
    pg.evaluate(f"(()=>{{const b={T2}.parentElement; b.scrollTop=40; b.scrollLeft=60; }})()"); pg.wait_for_timeout(100)
    b1 = btn()
    moved = pg.evaluate(f"(()=>{{const b={T2}.parentElement; return [b.scrollTop, b.scrollLeft]}})()")
    check(moved[0] > 0 and moved[1] > 0 and b0 == b1 and b1[2], 'frozen table scrolled %s inside its box, ⋯ button stays put %s -> %s' % (moved, b0, b1))
    pg.evaluate(f"(()=>{{const b={T2}.parentElement; b.scrollTop=0; b.scrollLeft=0; b.style.maxHeight=''; b.style.maxWidth=''; }})()")
    # column color via ⋯ menu on T2 column 2
    r = pg.evaluate(f"(()=>{{const r={T2}.rows[1].cells[1].getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
    pg.mouse.click(r[0], r[1]); open_menu(T2); click_item('背景色…'); print('color targets', menu())
    click_item('第 2 列'); pg.wait_for_timeout(100); pick('blue')
    bgi = pg.evaluate(f"[getComputedStyle({T2}.rows[2].cells[1]).backgroundImage, getComputedStyle({T2}.rows[2].cells[2]).backgroundImage, {T2}.rows[2].cells[1].getAttribute('data-tt-bg')]")
    check('rgba' in bgi[0] and bgi[1] == 'none' and bgi[2] == 'blue', 'column 2 tinted blue, column 3 untouched %s' % bgi)
    # row color via LP selection toolbar
    pg.evaluate("document.querySelectorAll('#lp table tr').forEach((tr,i)=>{ Array.from(tr.cells).forEach(c=>c.classList.toggle('is-selected', i===2)); })")
    pg.evaluate("window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))"); pg.wait_for_timeout(150)
    pg.click('.tt-sel-bar .tt-sel-btn[aria-label="背景色"]'); pg.wait_for_timeout(100); pick('red')
    check(pg.evaluate("Array.from(document.querySelectorAll('#lp table')[0].rows[2].cells).every(c=>c.getAttribute('data-tt-bg')==='red')"), 'selection toolbar colors the selected row')
    pg.evaluate("document.querySelectorAll('#lp table td,#lp table th').forEach(c=>c.classList.remove('is-selected'))")
    # per-column wrap via border right-click on T1 column 2 (Description)
    rb = pg.evaluate(f"(()=>{{const r={T1}.rows[0].cells[1].getBoundingClientRect();return [r.right,(r.top+r.bottom)/2]}})()")
    pg.mouse.move(rb[0]-15, rb[1]); pg.mouse.move(rb[0], rb[1]); pg.mouse.click(rb[0], rb[1], button='right'); pg.wait_for_timeout(100)
    print('border menu', menu())
    click_item('此列：自动换行')
    # make the column narrow so truncation is visible
    pg.mouse.move(rb[0]-15, rb[1]); pg.mouse.move(rb[0], rb[1]); pg.mouse.down(); pg.mouse.move(rb[0]-180, rb[1], steps=5); pg.mouse.up(); pg.wait_for_timeout(500)
    nw = pg.evaluate(f"[{T1}.getAttribute('data-tt-nw'), getComputedStyle({T1}.rows[1].cells[1]).whiteSpace, getComputedStyle({T1}.rows[1].cells[1]).textOverflow, {T1}.rows[1].cells[1].scrollWidth > {T1}.rows[1].cells[1].clientWidth]")
    check(nw[0] == 'c2' and nw[1] == 'nowrap' and nw[2] == 'ellipsis' and nw[3], 'per-column no-wrap truncates with ellipsis %s' % nw)
    # editing a truncated LP cell: content floats over, row height unchanged
    LP1 = "document.querySelectorAll('#lp table')[0]"
    h0 = pg.evaluate(f"{LP1}.rows[1].getBoundingClientRect().height")
    pg.evaluate(f"(()=>{{const w={LP1}.rows[1].cells[1].querySelector('.table-cell-wrapper'); w.innerHTML='<div class=\"cm-editor\"><div class=\"cm-scroller\"><div class=\"cm-content\" contenteditable=\"true\" style=\"padding-top:4px;padding-bottom:4px\"><div class=\"cm-line\">a fairly long description of an apple that wraps</div></div></div></div>'; w.querySelector('.cm-content').focus(); }})()")
    pg.wait_for_timeout(100)
    ov = pg.evaluate(f"[getComputedStyle({LP1}.rows[1].cells[1].querySelector('.table-cell-wrapper')).position, {LP1}.rows[1].getBoundingClientRect().height]")
    check(ov[0] == 'absolute' and abs(ov[1] - h0) < 1, 'editing a truncated cell floats its content without growing the row (%s, %.1f -> %.1f)' % (ov[0], h0, ov[1]))
    pg.evaluate("document.activeElement.blur()")
    # the jump: editor inside a normal (wrapping) cell of an adjusted LP table must not change the row height
    h1 = pg.evaluate(f"{LP1}.rows[2].getBoundingClientRect().height")
    pg.evaluate(f"(()=>{{const w={LP1}.rows[2].cells[0].querySelector('.table-cell-wrapper'); const txt=w.textContent; w.innerHTML='<div class=\"cm-editor\"><div class=\"cm-scroller\"><div class=\"cm-content\" contenteditable=\"true\" style=\"padding-top:4px;padding-bottom:4px\"><div class=\"cm-line\">'+txt+'</div></div></div></div>'; w.querySelector('.cm-content').focus(); }})()")
    pg.wait_for_timeout(100)
    h2 = pg.evaluate(f"{LP1}.rows[2].getBoundingClientRect().height")
    check(abs(h2 - h1) < 0.5, 'editing a cell does not change the row height (no jump): %.1f -> %.1f' % (h1, h2))
    # copy formats
    open_menu(T2); click_item('复制为…'); print('copy menu', menu()); click_item('LaTeX'); pg.wait_for_timeout(100)
    clip = pg.evaluate("window.__clip"); print(clip[-1][1])
    check(clip and clip[-1][0] == 'text' and '\\toprule' in clip[-1][1] and '\\begin{tabular}' in clip[-1][1], 'copy as LaTeX (booktabs)')
    open_menu(T2); click_item('复制为…'); click_item('HTML'); pg.wait_for_timeout(100)
    clip = pg.evaluate("window.__clip"); check(clip[-1][0] == 'items' and 'text/html' in clip[-1][1][0], 'copy as HTML puts rich HTML on the clipboard')
    open_menu(T2); click_item('复制为…'); click_item('TSV'); pg.wait_for_timeout(100)
    clip = pg.evaluate("window.__clip"); check('\t' in clip[-1][1], 'copy as TSV')
    # language switching
    pg.evaluate("window.__p.setLanguage('ja')"); open_menu(T2); ja = menu(); print('ja menu', ja[:5])
    check(ja[0].startswith('見出し行を強調'), 'language setting switches menus to Japanese')
    pg.evaluate("window.__p.setLanguage('auto'); window.__lang='ko'"); open_menu(T2); ko = menu()
    check(ko[0].startswith('머리글 행 강조'), '"Same as Obsidian" follows the app language (Korean)')
    pg.evaluate("window.__lang='zh'")

    # 10. persistence after reload
    pg.wait_for_timeout(500); pg.evaluate("window.__boot()"); pg.evaluate("window.__renderAll()"); pg.wait_for_timeout(150)
    c = cls(T2); check('tt-hcol' in c and 'tt-d-s' in c and 'tt-st-zebra' in c and 'tt-frz-row' in c and 'tt-has-color' in c and 'tt-hrow' not in cls(T1) and 'tt-st-three' in cls(T1), 'all table settings survive plugin reload')
    print(json.dumps(pg.evaluate("window.__saved.tables"), ensure_ascii=False))
    pg.screenshot(path=os.path.join(OUT, 'shot3.png'))
    check(not errs, 'no page errors ' + str(errs))
    b.close()
sys.exit(0 if ok else 1)
