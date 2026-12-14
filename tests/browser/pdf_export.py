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
window.__buildTable = buildTable;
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
<body><div class="markdown-preview-view markdown-rendered"><div id="view" class="markdown-rendered"></div></div>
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


    # settings made in the app
    open_menu(T1); click_item('样式…'); click_item('无边框')
    open_menu(T1); click_item('平均分配列宽（铺满宽度）')
    open_menu(T2); click_item('样式…'); click_item('仅上下线')
    open_menu(T2); click_item('冻结标题行')
    color_target(T2, 2, 0, '单元格'); pick('red')
    pg.wait_for_timeout(300)
    # ---- simulate Obsidian's PDF export: render off-page, getSectionInfo() is null, await post-processor promises ----
    res = pg.evaluate("""async () => {
      const root = document.createElement('div'); root.className = 'markdown-preview-view markdown-rendered'; root.id = 'export';
      const lines = window.__md.split('\\n');
      for (let i = 0; i < lines.length - 1; i++) { if (!lines[i].includes('|') || !/^\\s*\\|?\\s*:?-+/.test(lines[i+1])) continue;
        let e = i + 1; while (e + 1 < lines.length && lines[e+1].includes('|')) e++;
        const el = document.createElement('div'); el.className = 'el-table'; el.appendChild(window.__buildTable(lines, i, e)); root.appendChild(el); i = e; }
      const promises = [];
      const ctx = { sourcePath: 'note.md', docId: 'x', getSectionInfo(){ return null; }, addChild(){} };
      window.__p.pps.forEach(f => { const r = f(root, ctx); if (r && r.then) promises.push(r); });
      const awaited = promises.length;
      await Promise.all(promises);
      const tbs = root.querySelectorAll('table');
      const before = [tbs[0].className, tbs[1].className, tbs[1].rows[2].cells[0].getAttribute('data-tt-bg')];
      const pr = document.createElement('div'); pr.className = 'print'; root.style.cssText = 'width:500px !important;max-width:500px !important'; pr.appendChild(root); document.body.appendChild(pr);
      return { awaited, before };
    }""")
    print('export result', res)
    check(res['awaited'] >= 1, 'export: the plugin hands Obsidian a promise to wait for')
    b0 = res['before']
    check('tt-st-borderless' in b0[0] and 'tt-sized' in b0[0], 'export: borderless style and column widths are applied before printing (%s)' % b0[0])
    check('tt-st-hlines' in b0[1] and 'tt-frz-row' in b0[1] and b0[2] == 'red', 'export: top-and-bottom-lines style, freeze and cell color applied %s' % b0[1:])
    pg.wait_for_timeout(300)
    E1, E2 = "document.querySelectorAll('#export table')[0]", "document.querySelectorAll('#export table')[1]"
    check('tt-st-borderless' in cls(E1) and 'tt-st-hlines' in cls(E2), 'classes survive when Obsidian attaches the export to the page')
    pg.emulate_media(media='print'); pg.wait_for_timeout(100)
    bl = pg.evaluate(f"(()=>{{const t={E1}; return [getComputedStyle(t).borderTopStyle, ...Array.from(t.rows).flatMap(r=>Array.from(r.cells).map(c=>{{const s=getComputedStyle(c); return s.borderTopStyle+s.borderLeftStyle+s.borderRightStyle+s.borderBottomStyle}}))].every(x=>/^(none)+$/.test(x))}})()")
    check(bl, 'print: borderless table has no lines at all')
    hl = pg.evaluate(f"""(()=>{{const t={E2}, n=t.rows.length, m=t.rows[0].cells.length, cs=(i,j)=>getComputedStyle(t.rows[i].cells[j]);
        return [cs(0,1).borderTopWidth, cs(n-1,1).borderBottomWidth, cs(1,0).borderLeftStyle, cs(1,m-1).borderRightStyle, cs(0,1).borderBottomStyle]}})()""")
    check(hl == ['1px', '1px', 'none', 'none', 'none'], 'print: only the top and bottom lines are printed %s' % hl)
    fz = pg.evaluate(f"[getComputedStyle({E2}.parentElement).overflowY, getComputedStyle({E2}.parentElement).maxHeight, getComputedStyle({E2}.rows[0].cells[0]).position]")
    check(fz == ['visible', 'none', 'static'], 'print: frozen table is printed in full, not as a clipped scroll box %s' % fz)
    pc = pg.evaluate(f"[getComputedStyle({E2}.rows[2].cells[0]).printColorAdjust || getComputedStyle({E2}.rows[2].cells[0]).webkitPrintColorAdjust, getComputedStyle({E2}.rows[2].cells[0]).backgroundImage]")
    check(pc[0] == 'exact' and 'gradient' in pc[1], 'print: cell background color is printed %s' % pc)
    wd = pg.evaluate(f"(()=>{{const t={E1}; const ws=Array.from(t.rows[0].cells).map(c=>c.getBoundingClientRect().width); return [Math.round(t.getBoundingClientRect().width), ws.map(Math.round), t.style.getPropertyValue('--tt-total')]}})()")
    tot = int(wd[2].replace('px', ''))
    check(tot > 500 and wd[0] <= 500 and abs(wd[1][0] / wd[0] - 1 / len(wd[1])) < 0.02, 'print: columns wider than the paper shrink proportionally to fit (%dpx → %s)' % (tot, wd[:2]))
    pg.evaluate("document.querySelector('#export').style.cssText = 'width:1400px !important;max-width:1400px !important'"); pg.wait_for_timeout(50)
    wd2 = pg.evaluate(f"Math.round({E1}.getBoundingClientRect().width)")
    check(wd2 == tot, 'print: tables narrower than the paper keep their dragged width (%d)' % wd2)
    pg.emulate_media(media='screen'); pg.wait_for_timeout(50)
    scr = pg.evaluate(f"[getComputedStyle({T2}.parentElement).maxHeight, Math.round({T1}.getBoundingClientRect().width)]")
    check(scr[0] != 'none' and scr[1] == tot, 'screen: frozen scroll box and widths unchanged on screen %s' % scr)
    check(not errs, 'no page errors %s' % errs[:3])
    b.close()
print('ALL OK' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
