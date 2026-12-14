import sys, json
from playwright.sync_api import sync_playwright
import os, tempfile
OUT = os.environ.get('TT_OUT') or tempfile.gettempdir()  # screenshots go here
PLUG = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..') + os.sep
main = open(PLUG + 'main.js').read(); css = open(PLUG + 'styles.css').read()
MD = "# t\n| Name | Description | N |\n| --- | --- | --- |\n| apple | a fairly long description of an apple that wraps | 1 |\n| b | short | 22 |\n\n| 参数 | 符号 | 值 |\n| --- | --- | --- |\n| 半径 | r | 120 |\n| 长度 | L | 25 |\n\n| 项目 | 值 |\n| --- | --- |\n| x | 1 |\n| x | 1 |\n| y | 2 |\n"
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

    # ---- fix 1: later color wins at the intersection (no blending) ----
    color_target(T2, 1, 0, '第 1 行…'); pick('red')
    color_target(T2, 1, 1, '第 2 列'); pick('blue')
    check('tt-blue' in bgv(T2, 1, 1) and 'tt-red' in bgv(T2, 1, 0) and 'tt-blue' in bgv(T2, 2, 1),
          'row red then column blue: intersection is blue only, rest of row red, rest of column blue')
    img = pg.evaluate(f"getComputedStyle({T2}.rows[1].cells[1]).backgroundImage")
    check(img.count('linear-gradient') == 1, 'intersection paints a single color layer (%s)' % img[:60])
    color_target(T2, 1, 0, '第 1 行…'); pick('green')
    check('tt-green' in bgv(T2, 1, 1) and 'tt-blue' in bgv(T2, 2, 1), 'setting the row again (green) now wins at the intersection')
    color_target(T2, 2, 1, '第 2 列'); pick(None) if False else pg.click('.tt-color-pop.is-visible .tt-pop-item:has-text("无颜色")'); pg.wait_for_timeout(150)
    check(bgv(T2, 1, 1) == '' and bgv(T2, 2, 1) == '' and 'tt-green' in bgv(T2, 1, 0), '"No color" on the column clears it, including where the older row color crossed it')

    # ---- fix 2: later alignment wins at the intersection ----
    click_cell(T2, 1, 0); open_menu(T2); click_item('文字对齐'); click_item('第 1 行：靠右')
    click_cell(T2, 2, 2); open_menu(T2); click_item('文字对齐'); click_item('第 3 列「值」：居中')
    check(al(T2, 1, 2) == 'center' and al(T2, 1, 0) == 'right' and al(T2, 2, 2) == 'center',
          'row right then column center: intersection centered, rest of row right (%s, %s, %s)' % (al(T2,1,2), al(T2,1,0), al(T2,2,2)))
    click_cell(T2, 1, 0); open_menu(T2); click_item('文字对齐'); click_item('第 1 行：靠左')
    check(al(T2, 1, 2) == 'left' and al(T2, 2, 2) == 'center', 'setting the row again (left) now wins at the intersection')

    # ---- improvement 4: a single cell ----
    click_cell(T2, 2, 0); open_menu(T2); click_item('文字对齐'); items = menu()
    check(any(x.startswith('单元格（第 2 行，第 1 列）') for x in items), 'align menu offers the clicked cell')
    click_item('单元格（第 2 行，第 1 列）：靠右')
    check(al(T2, 2, 0) == 'right' and al(T2, 2, 1) != 'right', 'only that one cell is right-aligned')
    # palette: swatches, no custom color entry any more
    color_target(T2, 2, 0, '单元格')
    sw = pg.evaluate("getComputedStyle(document.querySelector('.tt-color-pop.is-visible .tt-pop-item[data-color=\"red\"] .tt-swatch')).backgroundImage")
    entries = pg.evaluate("Array.from(document.querySelectorAll('.tt-color-pop.is-visible .tt-pop-label')).map(x=>x.textContent)")
    check('rgba' in sw, 'color list shows a colored swatch before each name')
    check('自定义颜色…' not in entries and '吸管取色' in entries, 'custom color removed, eyedropper offered %s' % entries[-3:])
    # eyedropper: Photoshop-style sampling ring
    pg.evaluate("""() => { const i = document.createElement('img'); i.id = 'redimg'; i.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==';
        i.style.cssText = 'position:absolute;left:900px;top:30px;width:40px;height:40px'; document.body.appendChild(i); }""")
    pg.wait_for_timeout(100)
    pg.click('.tt-color-pop.is-visible .tt-pop-item:has-text("吸管取色")'); pg.wait_for_timeout(100)
    ed = pg.evaluate("[!!document.querySelector('.tt-eyedropper'), !!document.querySelector('.tt-ed-cursor.is-visible'), document.querySelector('.tt-ed-hint').textContent]")
    check(ed[0] and ed[1] and ed[2] == '单击取色 · Esc 取消', 'eyedropper shows the sampling ring and hint %s' % ed)
    pg.mouse.move(920, 50); pg.wait_for_timeout(120)
    ring = pg.evaluate("[document.querySelector('.tt-ed-hex').textContent, document.querySelector('.tt-ed-ring').style.getPropertyValue('--tt-ed-new'), getComputedStyle(document.querySelector('.tt-ed-ring')).backgroundImage]")
    check(ring[0] == '#FF0000' and ring[1] == '#ff0000', 'ring samples the image pixel under the cursor %s' % ring[:2])
    check('rgb(255, 0, 0)' in ring[2], 'top half of the ring shows the sampled color')
    rr = pg.evaluate(f"(()=>{{const r={T2}.rows[1].cells[0].getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}})()")
    pg.mouse.move(rr[0], rr[1]); pg.wait_for_timeout(120)
    tint = pg.evaluate("document.querySelector('.tt-ed-hex').textContent")
    check(tint not in ('#FFFFFF', '#FF0000'), 'sampling a tinted cell composites the tint over the page (%s)' % tint)
    pg.screenshot(path=os.path.join(OUT, 'eyedropper.png'), clip={'x': rr[0]-80, 'y': rr[1]-70, 'width': 160, 'height': 175})
    pg.mouse.click(920, 50); pg.wait_for_timeout(150)
    check(bgv(T2, 2, 0) == '#ff0000' and not pg.evaluate("!!document.querySelector('.tt-eyedropper')"), 'click picks the color for the target cell and closes the eyedropper')
    color_target(T2, 1, 2, '单元格')
    recent = pg.evaluate("Array.from(document.querySelectorAll('.tt-color-pop.is-visible .tt-recent')).map(x=>x.dataset.color)")
    check(recent == ['#ff0000'], 'picked color appears in recent colors (%s)' % recent)
    before = bgv(T2, 1, 2)
    pg.click('.tt-color-pop.is-visible .tt-pop-item:has-text("吸管取色")'); pg.wait_for_timeout(80)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(80)
    check(not pg.evaluate("!!document.querySelector('.tt-eyedropper')") and bgv(T2, 1, 2) == before, 'Esc cancels the eyedropper without changing anything (%s)' % before)
    # palette closes on Esc
    color_target(T2, 1, 2, '单元格')
    bb = pg.evaluate("(()=>{const r=document.querySelector('.tt-color-pop').getBoundingClientRect();return [r.left-10,r.top-10,r.right+10,r.bottom+10]})()")
    pg.screenshot(path=os.path.join(OUT, 'pop.png'), clip={'x':bb[0],'y':bb[1],'width':bb[2]-bb[0],'height':bb[3]-bb[1]})
    pg.keyboard.press('Escape'); pg.wait_for_timeout(50)
    check(not pg.evaluate("document.querySelector('.tt-color-pop').classList.contains('is-visible')"), 'palette closes on Esc')

    # ---- improvement 4: a selected block of cells (Live Preview) ----
    pg.evaluate(f"(()=>{{const t={LP1}; [[1,0],[1,1],[2,0],[2,1]].forEach(([i,j])=>t.rows[i].cells[j].classList.add('is-selected'));}})()")
    pg.evaluate("window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))"); pg.wait_for_timeout(150)
    check(pg.evaluate("document.querySelector('.tt-sel-bar .tt-sel-label').textContent") == '4 格', 'selecting a block shows "4 格" in the toolbar')
    pg.click('.tt-sel-bar .tt-sel-btn[aria-label="居中"]'); pg.wait_for_timeout(150)
    check(all(al(LP1, i, j) == 'center' for i, j in [(1,0),(1,1),(2,0),(2,1)]) and al(LP1, 1, 2) != 'center', 'toolbar centers only the selected cells')
    pg.evaluate("window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))"); pg.wait_for_timeout(150)
    pg.click('.tt-sel-bar .tt-sel-btn[aria-label="背景色"]'); pg.wait_for_timeout(100); pick('purple')
    check(all('tt-purple' in bgv(LP1, i, j) for i, j in [(1,0),(1,1),(2,0),(2,1)]) and bgv(LP1, 1, 2) == '', 'toolbar colors only the selected cells')
    pg.evaluate(f"{LP1}.querySelectorAll('.is-selected').forEach(c=>c.classList.remove('is-selected'))")

    # ---- improvement 2: table position ----
    open_menu(T2); click_item('表格位置…'); print('place menu', menu()); click_item('居中')
    pl = pg.evaluate(f"(()=>{{const t={T2}.getBoundingClientRect(), p={T2}.parentElement.getBoundingClientRect(); return [Math.round(t.left-p.left), Math.round(p.right-t.right)]}})()")
    check(pl[0] > 20 and abs(pl[0] - pl[1]) <= 2, 'table centered in the page (left %d, right %d)' % tuple(pl))
    open_menu(T2); click_item('表格位置…'); click_item('靠右')
    pl = pg.evaluate(f"(()=>{{const t={T2}.getBoundingClientRect(), p={T2}.parentElement.getBoundingClientRect(); return [Math.round(t.left-p.left), Math.round(p.right-t.right)]}})()")
    check(pl[0] > 20 and pl[1] <= 1, 'table right-aligned (left %d, right %d)' % tuple(pl))

    # ---- improvement 3: borderless / outer-border-only styles ----
    open_menu(T1); click_item('样式…'); print('styles', menu()); click_item('无边框')
    bd = pg.evaluate(f"(()=>{{const a=getComputedStyle({T1}.rows[0].cells[0]), b=getComputedStyle({T1}.rows[1].cells[1]); return [a.borderTopStyle, a.borderBottomStyle, b.borderLeftStyle, b.borderRightStyle]}})()")
    check(all(x == 'none' for x in bd), 'borderless style: no lines at all %s' % bd)
    open_menu(T1); click_item('样式…'); click_item('仅外框')
    ob = pg.evaluate(f"""(()=>{{const t={T1}, n=t.rows.length, m=t.rows[0].cells.length, cs=(i,j)=>getComputedStyle(t.rows[i].cells[j]);
        return {{top: cs(0,1).borderTopWidth, headLine: cs(0,1).borderBottomStyle, midLeft: cs(1,1).borderLeftStyle, midTop: cs(1,1).borderTopStyle,
                 left: cs(1,0).borderLeftWidth, right: cs(1,m-1).borderRightWidth, bottom: cs(n-1,1).borderBottomWidth}} }})()""")
    check(ob['top'] == '1px' and ob['bottom'] == '1px' and ob['left'] == '1px' and ob['right'] == '1px'
          and ob['headLine'] == 'none' and ob['midLeft'] == 'none' and ob['midTop'] == 'none', 'outer-border-only style: just the frame, no inner lines %s' % ob)

    # ---- bug 2: Obsidian re-rendering / resetting a colored cell must not lose its color ----
    color_target(T2, 2, 2, '单元格'); pick('yellow')
    pg.evaluate(f"(()=>{{const c={T2}.rows[2].cells[2]; c.removeAttribute('data-tt-bg'); c.setAttribute('style',''); c.textContent='25 edited';}})()")
    pg.wait_for_timeout(150)
    check(bgv(T2, 2, 2) == 'var(--tt-yellow)', 'named color comes back after the cell is re-rendered (%s)' % bgv(T2, 2, 2))
    pg.evaluate(f"(()=>{{const c={T2}.rows[2].cells[0]; c.setAttribute('style','text-align: left');}})()")
    pg.wait_for_timeout(150)
    check(bgv(T2, 2, 0) == '#ff0000', 'picked color comes back after Obsidian resets the cell style (%s)' % bgv(T2, 2, 0))
    pg.evaluate(f"{T2}.className = ''"); pg.wait_for_timeout(150)
    check('tt-managed' in cls(T2) and 'tt-has-color' in cls(T2), 'table classes come back if they are reset')

    # ---- improvement 2: duplicate rows are told apart ----
    T3 = "document.querySelectorAll('#view table')[2]"
    color_target(T3, 2, 0, '第 2 行…'); pick('pink')
    check(bgv(T3, 1, 0) == '' and bgv(T3, 2, 0) == 'var(--tt-pink)' and bgv(T3, 2, 1) == 'var(--tt-pink)', 'coloring the second of two identical rows colors only that row')
    color_target(T3, 1, 1, '单元格'); pick('blue')
    check(bgv(T3, 1, 1) == 'var(--tt-blue)' and bgv(T3, 2, 1) == 'var(--tt-pink)', 'a cell in a duplicated row is colored on its own')
    # selection changed after the toolbar appeared: the color goes to what is selected now
    pg.evaluate(f"(()=>{{const t={LP1}; [[1,0],[1,1]].forEach(([i,j])=>t.rows[i].cells[j].classList.add('is-selected'));}})()")
    pg.evaluate("window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))"); pg.wait_for_timeout(150)
    pg.evaluate(f"(()=>{{const t={LP1}; t.querySelectorAll('.is-selected').forEach(c=>c.classList.remove('is-selected')); [[1,2],[2,2]].forEach(([i,j])=>t.rows[i].cells[j].classList.add('is-selected'));}})()")
    pg.click('.tt-sel-bar .tt-sel-btn[aria-label="背景色"]'); pg.wait_for_timeout(100); pick('orange')
    check(bgv(LP1, 2, 2) == 'var(--tt-orange)' and bgv(LP1, 1, 2) == 'var(--tt-orange)' and bgv(LP1, 1, 1) != 'var(--tt-orange)', 'color goes to the cells selected at the moment you choose it')
    pg.evaluate(f"{LP1}.querySelectorAll('.is-selected').forEach(c=>c.classList.remove('is-selected'))")

    # ---- bug 1: position works even when a wrapper shrinks to the table width (Live Preview) ----
    pg.add_style_tag(content='.cm-table-widget{display:inline-block}')
    pg.wait_for_timeout(50)
    open_menu(LP1); click_item('表格位置…'); click_item('居中'); pg.wait_for_timeout(150)
    lpos = lambda: pg.evaluate(f"""(()=>{{const t={LP1}.getBoundingClientRect(), h=document.querySelector('.markdown-source-view'), hr=h.getBoundingClientRect(), cs=getComputedStyle(h);
        return [Math.round(t.left-(hr.left+parseFloat(cs.paddingLeft))), Math.round((hr.right-parseFloat(cs.paddingRight))-t.right)]}})()""")
    lp = lpos()
    check(lp[0] > 20 and abs(lp[0] - lp[1]) <= 2, 'Live Preview table centered through its shrink-wrapping wrapper (left %d, right %d)' % tuple(lp))
    open_menu(LP1); click_item('表格位置…'); click_item('靠右'); pg.wait_for_timeout(150)
    lp = lpos()
    check(lp[0] > 20 and lp[1] <= 2, 'Live Preview table right-aligned (left %d, right %d)' % tuple(lp))

    # ---- improvement 1: top-and-bottom-lines / left-and-right-lines styles ----
    open_menu(T1); click_item('样式…'); click_item('仅上下线')
    hl = pg.evaluate(f"""(()=>{{const t={T1}, n=t.rows.length, m=t.rows[0].cells.length, cs=(i,j)=>getComputedStyle(t.rows[i].cells[j]);
        return [cs(0,1).borderTopWidth, cs(n-1,1).borderBottomWidth, cs(1,0).borderLeftStyle, cs(1,m-1).borderRightStyle, cs(0,1).borderBottomStyle, cs(1,1).borderLeftStyle]}})()""")
    check(hl[0] == '1px' and hl[1] == '1px' and hl[2:] == ['none'] * 4, 'top-and-bottom lines only %s' % hl)
    open_menu(T1); click_item('样式…'); click_item('仅左右线')
    vl = pg.evaluate(f"""(()=>{{const t={T1}, n=t.rows.length, m=t.rows[0].cells.length, cs=(i,j)=>getComputedStyle(t.rows[i].cells[j]);
        return [cs(1,0).borderLeftWidth, cs(1,m-1).borderRightWidth, cs(0,1).borderTopStyle, cs(n-1,1).borderBottomStyle, cs(1,1).borderLeftStyle]}})()""")
    check(vl[0] == '1px' and vl[1] == '1px' and vl[2:] == ['none'] * 3, 'left-and-right lines only %s' % vl)
    open_menu(T1); click_item('样式…'); click_item('仅外框')

    # ---- everything survives a reload ----
    pg.wait_for_timeout(500); pg.evaluate("window.__boot()"); pg.evaluate("window.__renderAll()"); pg.wait_for_timeout(150)
    print('after reload', bgv(T2,1,1), bgv(T2,2,0), al(T2,1,2), al(T2,2,2), al(T2,2,0), cls(T2), cls(T1))
    check(bgv(T2, 1, 1) == '' and 'tt-green' in bgv(T2, 1, 0) and bgv(T2, 2, 0) == '#ff0000' and al(T2, 1, 2) == 'left' and al(T2, 2, 2) == 'center' and al(T2, 2, 0) == 'right'
          and 'tt-place-right' in cls(T2) and 'tt-st-outline' in cls(T1), 'colors, alignment, position and style survive plugin reload')
    print('seq', pg.evaluate("window.__saved.seq"), 'recent', pg.evaluate("window.__saved.recentColors"))
    pg.screenshot(path=os.path.join(OUT, 'shot4.png'))
    check(not errs, 'no page errors ' + str(errs))
    b.close()
sys.exit(0 if ok else 1)
