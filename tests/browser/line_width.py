import sys, json
from playwright.sync_api import sync_playwright
import os, tempfile
OUT = os.environ.get('TT_OUT') or tempfile.gettempdir()  # screenshots go here
PLUG = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..') + os.sep
main = open(PLUG + 'main.js').read(); css = open(PLUG + 'styles.css').read()
import os
MARGINCSS = 'margin-left:-16px;margin-right:-16px' if os.environ.get('NEGMARGIN') else ''
MD = "# t\n| 项目 | 说明 | 负责人 | 状态 | 截止日期 | 备注 |\n| --- | --- | --- | --- | --- | --- |\n| 接口设计 | 整理所有对外接口的参数和返回值 | 张三 | 进行中 | 2026-12-20 | 确认字段 |\n| 数据迁移 | 把旧库的历史数据迁移到新库并且核对 | 李四 | 未开始 | 2027-01-10 | 先演练 |\n\n| 键 | 值 |\n| --- | --- |\n| a | 1 |\n\n| 第1列标题比较长 | 第2列标题比较长 | 第3列标题比较长 | 第4列标题比较长 | 第5列标题比较长 | 第6列标题比较长 | 第7列标题比较长 | 第8列标题比较长 | 第9列标题比较长 | 第10列标题比较长 | 第11列标题比较长 | 第12列标题比较长 |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n| 这一格里面的内容也写得比较长一些 | 这一格里面的内容也写得比较长一些 | 这一格里面的内容也写得比较长一些 | 这一格里面的内容也写得比较长一些 | 这一格里面的内容也写得比较长一些 | 这一格里面的内容也写得比较长一些 | 这一格里面的内容也写得比较长一些 | 这一格里面的内容也写得比较长一些 | 这一格里面的内容也写得比较长一些 | 这一格里面的内容也写得比较长一些 | 这一格里面的内容也写得比较长一些 | 这一格里面的内容也写得比较长一些 |\n"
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
    { if(first){ const ln=document.createElement('div'); ln.className='cm-line'; ln.textContent='正文行'; lp.appendChild(ln); } const w=document.createElement('div'); w.className='cm-embed-block cm-table-widget markdown-rendered'; const tw=document.createElement('div'); tw.className='table-wrapper'; tw.appendChild(buildTable(lines,i,e,true)); const cb=document.createElement('div'); cb.className='table-col-btn'; const rb=document.createElement('div'); rb.className='table-row-btn'; tw.appendChild(cb); tw.appendChild(rb); w.appendChild(tw); window.__p.pps.forEach(f=>f(w,ctx)); lp.appendChild(w); first=false; }
    i=e; } };
"""
page_html = f"""<html><head><style>html,body,table{{font-family:"DejaVu Sans","Noto Sans CJK SC",sans-serif}} 
:root{{--background-secondary:#eeeeee;--background-modifier-border:#cccccc;--background-modifier-border-hover:#999;--interactive-accent:#2383e2;--background-primary:#fff;--background-modifier-hover:#f3f3f3}}
{css}
body{{font:16px sans-serif;margin:0}} table{{border-collapse:collapse}} th,td{{border:1px solid #999;padding:4px 8px}}
.cm-content{{padding:4px 0;line-height:1.4}} .cm-line{{padding:0 2px 0 6px}} .table-cell-wrapper{{padding:4px 8px}} .markdown-source-view td,.markdown-source-view th{{padding:0}} .markdown-preview-view{{width:1000px;box-sizing:border-box;overflow:auto;padding:40px}} .markdown-preview-sizer{{max-width:600px;margin:0 auto}} .cm-scroller{{width:1000px;box-sizing:border-box;padding:40px;overflow:auto}} .cm-sizer{{max-width:600px;margin:0 auto}} .cm-table-widget{{padding:16px;overflow:auto hidden;" + MARGINCSS + "}} .table-wrapper{{position:relative;width:fit-content}} .table-col-btn{{position:absolute;left:100%;top:0;width:16px;height:100%}} .table-row-btn{{position:absolute;top:100%;left:0;width:100%;height:16px}} p.para{{margin:0}}</style></head>
<body><div class="markdown-preview-view markdown-rendered is-readable-line-width" id="rv"><div class="markdown-preview-sizer" id="view"></div></div>
<div class="markdown-source-view mod-cm6 is-live-preview is-readable-line-width"><div class="cm-scroller" id="sc"><div class="cm-sizer"><div class="cm-contentContainer"><div class="cm-content" id="lp"></div></div></div></div></div></body></html>"""
ok = True
def check(cond, msg):
    global ok; print(('PASS ' if cond else 'FAIL ') + msg); ok = ok and bool(cond)
with sync_playwright() as pw:
    b = pw.chromium.launch(); pg = b.new_page(viewport={'width': 1200, 'height': 1000})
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


    T3 = "document.querySelectorAll('#view table')[2]"
    def click_exact(title):
        found = pg.evaluate("(s)=>{const m=window.__menus[window.__menus.length-1]; const it=m.items.find(i=>i.title===s); if(!it) return false; it.cb(); return true;}", title)
        pg.wait_for_timeout(200); return found
    pg.evaluate("(()=>{const p=document.createElement('p'); p.className='para'; p.textContent='正文段落'.repeat(40); document.querySelector('#view').appendChild(p);})()")
    geo = lambda sel: pg.evaluate(f"""(()=>{{const t={sel}, pane=t.closest('.cm-scroller')||t.closest('.markdown-preview-view'), col=t.closest('.cm-content')||t.closest('.markdown-preview-sizer');
        const pr=pane.getBoundingClientRect(), cs=getComputedStyle(pane), r=t.getBoundingClientRect();
        const ln=col.querySelector(':scope > .cm-line')||col, ls=getComputedStyle(ln), lr=ln.getBoundingClientRect(); const cr={{left: lr.left+parseFloat(ls.paddingLeft), right: lr.right-parseFloat(ls.paddingRight)}};
        const pl=pr.left+pane.clientLeft+parseFloat(cs.paddingLeft), prr=pr.left+pane.clientLeft+pane.clientWidth-parseFloat(cs.paddingRight);
        let w=t; while(w.parentElement!==col) w=w.parentElement;
        return {{l:Math.round(r.left), r:Math.round(r.right), w:Math.round(r.width), pl:Math.round(pl), pr:Math.round(prr), cl:Math.round(cr.left), cr:Math.round(cr.right), bo:w.classList.contains('tt-bo'), state:t.getAttribute('data-tt-bo')}}; }})()""")
    def settings(**kw):
        for k, v in kw.items(): pg.evaluate(f"window.__p.settings.{k} = {str(v).lower() if isinstance(v, bool) else v}")
        pg.evaluate("window.__p.refreshAll()"); pg.wait_for_timeout(200)

    # ---- off by default: nothing changes ----
    g = geo(T1)
    check(not g['bo'] and g['l'] >= g['cl'] and g['r'] <= g['cr'] + 1, 'off by default: the wide table stays inside the 600px text column %s' % g)

    # ---- on: only tables that don't fit extend, left edge stays with the text ----
    settings(breakout=True)
    g = geo(T1)
    check(g['bo'] and g['l'] == g['cl'] and g['w'] > g['cr'] - g['cl'] and g['r'] <= g['pr'], 'wide table: left edge stays with the text, extends to the right %s' % g)
    gl = geo(LP1)
    check(gl['bo'] and gl['l'] == gl['cl'] and gl['w'] > gl['cr'] - gl['cl'] and gl['r'] <= gl['pr'], 'same in Live Preview %s' % gl)
    g2 = geo(T2)
    check(not g2['bo'] and g2['state'] == 'want' and g2['l'] == g2['cl'], 'narrow table is unchanged %s' % g2)
    g3 = geo(T3)
    check(g3['bo'] and g3['l'] == g3['pl'] and g3['r'] == g3['pr'], 'table wider than the editor uses the full editor width %s' % g3)
    LPn = lambda k: f"document.querySelectorAll('#lp table')[{k}]"
    over = lambda sel: pg.evaluate(f"(()=>{{const w={sel}.closest('.cm-table-widget'); return Math.round(w.scrollWidth - w.clientWidth)}})()")
    for k in range(3):
        gk = geo(LPn(k))
        check(over(LPn(k)) <= 0, 'Live Preview table %d: no horizontal scrollbar (overflow %dpx) %s' % (k, over(LPn(k)), gk))
    gl = geo(LPn(0))
    check(gl['l'] == gl['cl'], 'Live Preview: table left edge lines up with the text despite the 16px button padding %s' % gl)
    para = pg.evaluate("(()=>{const r=document.querySelector('p.para').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width)]})()")
    check(para == [g['cl'], 600], 'text paragraphs keep the readable line length %s' % para)

    # ---- maximum width ----
    settings(breakoutMax=70)
    g3 = geo(T3)
    check(g3['bo'] and abs(g3['r'] - g3['l'] - round(0.7 * (g3['pr'] - g3['pl']))) <= 1 and g3['l'] == g3['cl'],
          'max width 70%%: extra-wide table capped at 70%% of the editor (text wraps inside), left edge with the text %s' % g3)
    settings(breakoutMax=100)

    # ---- positions ----
    def place(sel, label):
        open_menu(sel); click_item('表格位置…'); click_item(label); pg.wait_for_timeout(200)
    print('menu opened:', open_menu(T1)); click_item('表格位置…')
    labels = menu()
    check('以正文为中心' in labels and '与正文左对齐' in labels and '靠编辑栏左侧' in labels and '靠编辑栏右侧' in labels, 'position menu offers text-relative and editor-edge positions %s' % labels)
    place(T1, '以正文为中心'); g = geo(T1)
    check(g['bo'] and abs((g['l'] + g['r']) / 2 - (g['cl'] + g['cr']) / 2) <= 1, 'centered on the text column %s' % g)
    place(T1, '与正文右对齐'); g = geo(T1)
    check(g['bo'] and g['r'] == g['cr'], 'right edge aligned with the text %s' % g)
    place(T1, '靠编辑栏左侧'); g = geo(T1)
    check(g['bo'] and g['l'] == g['pl'], 'editor left edge %s' % g)
    place(T1, '靠编辑栏右侧'); g = geo(T1)
    check(g['bo'] and g['r'] == g['pr'], 'editor right edge %s' % g)
    place(T2, '靠编辑栏右侧'); g2 = geo(T2)
    check(g2['bo'] and g2['r'] == g2['pr'], 'a narrow table can also move to the editor edge %s' % g2)
    for label, test in [('以正文为中心', lambda g: abs((g['l'] + g['r']) / 2 - (g['cl'] + g['cr']) / 2) <= 1), ('与正文右对齐', lambda g: g['r'] == g['cr']),
                        ('靠编辑栏左侧', lambda g: g['l'] == g['pl']), ('靠编辑栏右侧', lambda g: g['r'] == g['pr']), ('与正文左对齐', lambda g: g['l'] == g['cl'])]:
        place(LP1, label); g = geo(LP1)
        check(g['bo'] and test(g) and over(LP1) <= 0, 'Live Preview position %s works, no scrollbar %s' % (label, g))
    place(T1, '与正文左对齐'); place(T2, '跟随')
    # a table only slightly wider than the space inside the component (it used to scroll without extending)
    tw = pg.evaluate(f"Math.round({LP1}.getBoundingClientRect().width)")
    pg.evaluate(f"document.querySelector('.cm-sizer').style.maxWidth = '{tw + 10}px'"); pg.wait_for_timeout(300)
    g = geo(LP1)
    check(g['bo'] and over(LP1) <= 0 and g['l'] == g['cl'], 'a table just a little too wide for the component extends instead of scrolling (column %d, table %d) %s' % (tw + 10, tw, g))
    pg.evaluate("document.querySelector('.cm-sizer').style.maxWidth = ''"); pg.wait_for_timeout(300)

    # ---- per-table override ----
    open_menu(T1); click_item('超出行宽…')
    check(menu()[:1] == ['跟随设置（超出行宽） [x]'], 'per-table menu shows it follows the setting %s' % menu())
    click_item('不超出行宽'); pg.wait_for_timeout(200)
    g = geo(T1)
    check(not g['bo'] and g['r'] <= g['cr'] + 1 and geo(T3)['bo'], 'one table kept inside the line width while others still extend')
    settings(breakout=False)
    open_menu(T3); click_item('超出行宽…'); click_exact('超出行宽')
    check(geo(T3)['bo'] and not geo(LP1)['bo'], 'a single table can extend while the global setting is off')
    open_menu(T1); click_item('表格位置…')
    check(any('开启「超出行宽」后' in x for x in menu()), 'position menu explains how to unlock editor-edge positions %s' % menu()[-1:])
    open_menu(T1); click_item('超出行宽…'); click_item('跟随设置'); pg.wait_for_timeout(100)
    open_menu(T3); click_item('超出行宽…'); click_item('跟随设置'); pg.wait_for_timeout(100)
    settings(breakout=True)

    # ---- follows resizes: narrower editor, readable line length turned off ----
    pg.evaluate("document.querySelector('#rv').style.width = '850px'"); pg.wait_for_timeout(250)
    g3 = geo(T3); g = geo(T1)
    check(g3['r'] == g3['pr'] and g3['l'] == g3['pl'] and g['r'] <= g['pr'], 'editor got narrower: tables re-fit automatically %s' % g3)
    pg.evaluate("document.querySelector('#view').style.maxWidth = '100%'"); pg.wait_for_timeout(250)
    g = geo(T1)
    check(not g['bo'] and g['l'] == g['cl'], 'readable line length off: the table fits again and stops extending %s' % g)
    pg.evaluate("document.querySelector('#view').style.maxWidth = ''; document.querySelector('#rv').style.width = ''"); pg.wait_for_timeout(250)
    check(geo(T1)['bo'], 'readable line length back on: extends again')
    # editing makes a narrow table wider → it starts extending
    pg.evaluate(f"(()=>{{const c={T2}.rows[1].cells[1]; c.textContent='这一格的内容现在变得非常非常长，'.repeat(4);}})()"); pg.wait_for_timeout(250)
    check(geo(T2)['bo'], 'a table that grows while editing starts extending %s' % geo(T2))

    # ---- frozen header still works ----
    open_menu(T1); click_item('冻结标题行'); pg.wait_for_timeout(200)
    g = geo(T1)
    fz = pg.evaluate(f"[getComputedStyle({T1}.parentElement).overflowY, getComputedStyle({T1}.rows[0].cells[0]).position]")
    check(g['bo'] and g['l'] == g['cl'] and fz[1] == 'sticky', 'frozen header row still sticky while extended %s' % fz)

    # ---- print: no offset ----
    pg.emulate_media(media='print'); pg.wait_for_timeout(50)
    pm = pg.evaluate(f"getComputedStyle({T3}.parentElement).marginLeft")
    check(pm == '0px', 'print: extended tables are not shifted (%s)' % pm)
    pg.wait_for_timeout(200)
    pg.emulate_media(media='screen'); pg.wait_for_timeout(250)
    check(geo(T1)['bo'] and geo(T3)['bo'] and geo(T1)['l'] == geo(T1)['cl'], 'after printing, tables still extend on screen %s' % geo(T1))
    pg.screenshot(path=os.path.join(OUT, 'breakout.png'), clip={'x': 0, 'y': 0, 'width': 1000, 'height': 560})

    # ---- off again / unload: everything restored ----
    settings(breakout=False)
    check(not geo(T1)['bo'] and not geo(T3)['bo'] and pg.evaluate("document.querySelectorAll('.tt-bo').length") == 0, 'turning it off restores every table')
    settings(breakout=True)
    pg.evaluate("window.__p.onunload()")
    check(pg.evaluate("document.querySelectorAll('.tt-bo, [data-tt-bo]').length") == 0, 'disabling the plugin removes all changes')
    check(not errs, 'no page errors %s' % errs[:3])
    b.close()
print('ALL OK' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
