import json, sys
from playwright.sync_api import sync_playwright
import os, tempfile
OUT = os.environ.get('TT_OUT') or tempfile.gettempdir()  # screenshots go here
PLUG = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..') + os.sep
main = open(PLUG + 'main.js').read(); css = open(PLUG + 'styles.css').read()
MD = "# t\n| Name | Description | N |\n| --- | --- | --- |\n| apple | a fairly long description of an apple that wraps | 1 |\n| b | short | 22 |\n"
mock = r"""
window.__saved = null; window.__notices = [];
class Plugin { constructor(app){ this.app = app; this.pps = []; }
  registerDomEvent(el,t,cb,o){ el.addEventListener(t,cb,o); (this.__l||(this.__l=[])).push([el,t,cb,o]); } registerEvent(){} registerMarkdownPostProcessor(f){ this.pps.push(f); }
  addSettingTab(){} addCommand(){} async loadData(){ return window.__saved; } async saveData(d){ window.__saved = JSON.parse(JSON.stringify(d)); } }
const obs = { Plugin, PluginSettingTab: class{}, Setting: class{}, MarkdownView: class{}, TFile: class{},
  Notice: class{ constructor(m){ if (typeof m === 'string') window.__notices.push(m); else (window.__toasts = window.__toasts || []).push(this); this.m = m; } hide(){ this.hidden = true; } },
  Menu: class{ constructor(){ this.items=[]; window.__menu=this; } addItem(f){ const it={ setTitle(t){this.title=t;return this}, setIcon(){return this}, onClick(c){this.cb=c;return this} }; f(it); this.items.push(it); return this; } addSeparator(){return this} showAtMouseEvent(){ } } };
const app = { workspace: { onLayoutReady(cb){ cb(); }, on(){ return {}; }, iterateAllLeaves(){}, getActiveFile(){ return null; } },
  vault: { on(){ return {}; }, getAbstractFileByPath(){ return null; } } };
window.__boot = async function(){ if (window.__p){ window.__p.onunload(); (window.__p.__l||[]).forEach(([e,t,c,o])=>e.removeEventListener(t,c,o)); }
  const module = { exports: {} };
  (new Function('require','module','exports', window.__src))((m)=>obs, module, module.exports);
  const P = module.exports; const p = new P(app); await p.onload(); window.__p = p; };
window.__render = function(){
  const host = document.querySelector('#view'); host.innerHTML='';
  const el = document.createElement('div'); el.className='el-table';
  el.innerHTML = '<table><thead><tr><th>Name</th><th>Description</th><th>N</th></tr></thead><tbody><tr><td>apple</td><td>a fairly long description of an apple that wraps</td><td>1</td></tr><tr><td>b</td><td>short</td><td>22</td></tr></tbody></table>';
  const ctx = { sourcePath:'note.md', getSectionInfo(){ return { text: window.__md, lineStart: 1, lineEnd: 4 }; } };
  window.__p.pps.forEach(f=>f(el, ctx));
  host.appendChild(el); };
"""
page_html = f"""<html><head><style>html,body,table{{font-family:"DejaVu Sans","Noto Sans CJK SC",sans-serif}} {css}
body{{font:16px sans-serif;margin:0}} table{{border-collapse:collapse}} th,td{{border:1px solid #999;padding:4px 8px}}
.markdown-preview-view{{width:700px;height:500px;overflow:auto;padding:20px}}</style></head>
<body><div class="markdown-preview-view markdown-rendered"><div id="view"></div></div></body></html>"""
ok = True
def check(cond, msg):
    global ok; print(('PASS ' if cond else 'FAIL ') + msg); ok = ok and cond
with sync_playwright() as pw:
    b = pw.chromium.launch(); pg = b.new_page(viewport={'width':900,'height':700})
    errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.set_content(page_html)
    pg.evaluate("([s,m,mk]) => { window.__src=s; window.__md=m; (new Function(mk))(); }", [main, MD, mock])
    pg.evaluate("window.__boot()"); pg.evaluate("window.__render()"); pg.wait_for_timeout(100)
    ths = lambda: pg.evaluate("Array.from(document.querySelectorAll('th')).map(c=>Math.round(c.getBoundingClientRect().width))")
    w0 = ths(); print('initial', w0)
    check(not pg.evaluate("document.querySelector('table').classList.contains('tt-sized')"), 'untouched table not modified')
    r = pg.evaluate("(()=>{const r=document.querySelectorAll('th')[0].getBoundingClientRect();return [r.right,(r.top+r.bottom)/2]})()")
    x, y = r
    pg.mouse.move(x-30, y); pg.mouse.move(x+1, y+20)
    check(pg.evaluate("document.querySelector('.tt-resize-line').classList.contains('is-visible')"), 'hover shows resize line')
    cursor = lambda px, py: pg.evaluate("([a, b]) => getComputedStyle(document.elementFromPoint(a, b)).cursor", [px, py])
    check(cursor(x+1, y+20) == 'col-resize', 'resize cursor on a border (%s)' % cursor(x+1, y+20))
    pg.mouse.move(x-30, y); check(cursor(x+1, y+20) != 'col-resize', 'and only there: gone after moving away'); pg.mouse.move(x+1, y+20)
    # simple click on border without moving should not freeze widths
    pg.mouse.down(); pg.mouse.up(); pg.wait_for_timeout(500)
    check(not pg.evaluate("document.querySelector('table').classList.contains('tt-sized')"), 'click without drag leaves table untouched')
    pg.mouse.move(x, y+20); pg.mouse.down(); pg.mouse.move(x+60, y+20, steps=6)
    check(pg.evaluate("document.querySelector('.tt-width-tip').textContent").endswith('px'), 'width tooltip shown while dragging')
    pg.mouse.up(); pg.wait_for_timeout(600)
    w1 = ths(); print('after drag', w1)
    check(abs(w1[0] - (w0[0]+60)) <= 2, 'column 0 grew by ~60px')
    check(all(abs(a-b)<=2 for a,b in zip(w1[1:], w0[1:])), 'other columns kept width (Notion-style, table grows)')
    saved = pg.evaluate("window.__saved"); print('saved', json.dumps(saved['tables']))
    check(saved and saved['tables']['note.md'][0]['widths'][0] == w1[0], 'width persisted')
    # re-render the section (like Obsidian does) -> width restored
    pg.evaluate("window.__render()"); pg.wait_for_timeout(100)
    check(ths() == w1, 're-rendered table gets saved widths back')
    # reload plugin from saved data (simulates restarting Obsidian)
    pg.evaluate("window.__boot()"); pg.evaluate("window.__render()"); pg.wait_for_timeout(100)
    check(ths() == w1, 'widths survive plugin reload')
    # Esc cancels drag
    r = pg.evaluate("(()=>{const r=document.querySelectorAll('th')[1].getBoundingClientRect();return [r.right,(r.top+r.bottom)/2]})()")
    pg.mouse.move(r[0]-20, r[1]); pg.mouse.move(r[0], r[1]); pg.mouse.down(); pg.mouse.move(r[0]-80, r[1], steps=4)
    pg.keyboard.press('Escape'); pg.mouse.up(); pg.wait_for_timeout(500)
    check(ths() == w1, 'Esc reverts the drag')
    pg.mouse.move(r[0]-20, r[1]); pg.mouse.move(r[0], r[1]); pg.mouse.down(); pg.mouse.move(r[0]-200, r[1], steps=5); pg.mouse.up(); pg.wait_for_timeout(500)
    w1 = ths(); print('after shrink', w1)
    r = pg.evaluate("(()=>{const r=document.querySelectorAll('th')[1].getBoundingClientRect();return [r.right,(r.top+r.bottom)/2]})()")
    # double-click border of Description -> fit content (should be wider: long text unwrapped, capped at 480)
    pg.mouse.move(r[0]-20, r[1]); pg.mouse.move(r[0], r[1])
    pg.mouse.down(); pg.mouse.up(); pg.mouse.down(); pg.mouse.up(); pg.wait_for_timeout(500)
    w2 = ths(); print('after dblclick fit', w2)
    one_line = pg.evaluate("(()=>{const td=document.querySelectorAll('tbody tr')[0].cells[1];return td.getBoundingClientRect().height})()")
    check(w2[1] > w1[1] and w2[1] <= 480, 'double-click fits column to content (capped)')
    check(one_line < 50, 'long cell now fits on one line (height %d)' % one_line)
    # context menu -> reset
    pg.mouse.move(r[0]-20, r[1]); 
    r = pg.evaluate("(()=>{const r=document.querySelectorAll('th')[1].getBoundingClientRect();return [r.right,(r.top+r.bottom)/2]})()")
    pg.mouse.move(r[0], r[1]); pg.mouse.click(r[0], r[1], button='right'); pg.wait_for_timeout(100)
    titles = pg.evaluate("window.__menu.items.map(i=>i.title)"); print('menu', titles)
    pg.evaluate("window.__menu.items.find(i=>i.title==='Reset column widths').cb()"); pg.wait_for_timeout(500)
    print('sized?', pg.evaluate("document.querySelector('table').classList.contains('tt-sized')"), 'saved', pg.evaluate("JSON.stringify(window.__saved.tables)"))
    check(not pg.evaluate("document.querySelector('table').classList.contains('tt-sized')") and pg.evaluate("!window.__saved.tables['note.md']"), 'reset restores default & removes saved entry')
    check(not errs, 'no page errors ' + str(errs))
    pg.screenshot(path=os.path.join(OUT, 'shot.png'))
    b.close()
sys.exit(0 if ok else 1)
