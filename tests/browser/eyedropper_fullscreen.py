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
const obs = window.__obs = { getLanguage: () => window.__lang, Plugin, PluginSettingTab: class{}, Setting: class{}, MarkdownView: class{}, TFile,
  setIcon(el, name){ el.setAttribute('data-icon', name); el.textContent = '•'; },
  Notice: class{ constructor(m){ if (typeof m === 'string') window.__notices.push(m); else (window.__toasts = window.__toasts || []).push(this); this.m = m; } hide(){ this.hidden = true; } },
  Menu: class{ constructor(){ this.items=[]; window.__menus.push(this); } addItem(f){ const it=new Item(); f(it); this.items.push(it); return this; } addSeparator(){return this} showAtMouseEvent(){} showAtPosition(p){ this.pos=p; } } };
const app = { workspace: { onLayoutReady(cb){ cb(); }, on(){ return {}; }, iterateAllLeaves(){}, getActiveFile(){ return null; } },
  vault: { on(){ return {}; }, getAbstractFileByPath(){ return new TFile(); }, async process(f, fn){ window.__md = fn(window.__md); window.__renderAll(); return window.__md; }, async cachedRead(){ return window.__md; } } };
window.__boot = async function(){
  if (window.__p){ window.__p.onunload(); window.__p.__l.forEach(([e,t,c,o])=>e.removeEventListener(t,c,o)); }
  const module = { exports: {} };
  (new Function('require','module','exports', window.__src))((m)=> m==='obsidian' ? obs : (window.__mods||{})[m], module, module.exports);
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


    import base64, zlib, struct
    def png(w, h, fn):
        raw = b''.join(b'\x00' + b''.join(bytes(fn(x, y)) for x in range(w)) for y in range(h))
        chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
        return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')
    # display 1 is HiDPI (scale 2): 2000x2000 physical pixels, top half red, bottom half blue
    row_r = bytes((255, 0, 0)) * 2000; row_b = bytes((0, 0, 255)) * 2000
    raw = b''.join(b'\x00' + (row_r if y < 1000 else row_b) for y in range(2000))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    P1 = base64.b64encode(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 2000, 2000, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')).decode()
    P2 = base64.b64encode(png(8, 6, lambda x, y: (0, 200, 0))).decode()
    pg.evaluate(r"""([p1, p2]) => {
      const bytes = (b64) => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const thumb = (b64) => ({ isEmpty: () => false, toDataURL: () => 'data:image/png;base64,' + b64 });
      window.__files = {}; window.__unlinked = []; window.__ew = []; window.__capCalls = []; window.__hostFocus = 0; window.__hostFocused = false;
      window.__mods = {
        fs: { mkdirSync(){}, writeFileSync(p, d){ window.__files[p] = d; }, unlinkSync(p){ delete window.__files[p]; window.__unlinked.push(p); } },
        path: { join: (...a) => a.join('/'), basename: (p) => p.split('/').pop() },
        os: { tmpdir: () => '/tmp' } };
      const blob = (d, type) => URL.createObjectURL(new Blob([d], { type }));
      class BW {
        constructor(o){ this.o = o; this.destroyed = false; this.calls = []; this.shown = false; window.__ew.push(this);
          this.webContents = { focus(){} }; }
        loadFile(f, opt){ this.file = f; this.query = opt.query; const dir = f.slice(0, f.lastIndexOf('/'));
          const q = Object.assign({}, opt.query);
          const fr = this.frame = document.createElement('iframe');
          const idx = window.__ew.indexOf(this);
          fr.style.cssText = 'position:fixed;top:0;left:' + (idx === 0 ? 0 : 2000) + 'px;width:1000px;height:1000px;border:0;z-index:99999;visibility:hidden';
          fr.srcdoc = window.__files[f].replace('location.search.slice(1)||location.hash.slice(1)', JSON.stringify(new URLSearchParams(q).toString()));
          document.body.appendChild(fr); return Promise.resolve(); }
        isDestroyed(){ return this.destroyed; } destroy(){ this.destroyed = true; this.frame && this.frame.remove(); }
        getTitle(){ try { return this.frame.contentDocument.title; } catch (e) { return ''; } }
        setAlwaysOnTop(...a){ this.calls.push(['top', ...a]); } setVisibleOnAllWorkspaces(...a){ this.calls.push(['ws', ...a]); }
        setBounds(b){ this.calls.push(['bounds', b]); } show(){ this.shown = true; this.frame.style.visibility = 'visible'; }
        focus(){ window.__focusedWin = this; this.frame.contentWindow.focus(); } isFocused(){ return window.__focusedWin === this; } }
      window.__remote = {
        screen: { getAllDisplays: () => [
            { id: 1, bounds: { x: 0, y: 0, width: 1000, height: 1000 }, size: { width: 1000, height: 1000 }, scaleFactor: 2 },
            { id: 2, bounds: { x: 1000, y: 0, width: 800, height: 600 }, size: { width: 800, height: 600 }, scaleFactor: 1 } ],
          getCursorScreenPoint: () => ({ x: 300, y: 200 }) },
        desktopCapturer: { getSources: async (o) => { window.__capCalls.push(o); if (window.__capFail) throw new Error('no capture');
          return [{ display_id: '2', thumbnail: thumb(p2) }, { display_id: '1', thumbnail: thumb(p1) }]; } },
        systemPreferences: { getMediaAccessStatus: () => window.__mediaStatus },
        getCurrentWindow: () => ({ isDestroyed: () => false, focus(){ window.__hostFocus++; }, isFocused: () => window.__hostFocused }),
        BrowserWindow: BW };
      window.electron = { remote: window.__remote };
      window.__obs.Platform = { isWin: true, isMacOS: false, isMobile: false };
    }""", [P1, P2])
    frame = lambda: pg.frames[-1]
    def start(i, j):
        color_target(T2, i, j, '单元格')
        pg.click('.tt-color-pop.is-visible .tt-pop-item:has-text("吸管取色")'); pg.wait_for_timeout(400)
    ov = lambda js: pg.evaluate("(js) => { const w = window.__ew[window.__ew.length === 0 ? 0 : 0]; return new Function('d', 'return ' + js)(w.frame.contentDocument); }", js)

    # ---- Windows: screenshot + one overlay per display ----
    start(2, 1)
    cap = pg.evaluate("window.__capCalls")
    check(cap == [{'types': ['screen'], 'thumbnailSize': {'width': 2000, 'height': 2000}}], 'captures all screens at full physical resolution %s' % cap)
    wins = pg.evaluate("window.__ew.map(w => [w.o.x, w.o.y, w.o.width, w.o.height, w.o.frame, w.o.alwaysOnTop, w.o.skipTaskbar, w.query.x, w.query.y, w.shown])")
    check(wins == [[0, 0, 1000, 1000, False, True, True, '300', '200', True], [1000, 0, 800, 600, False, True, True, '-1', '-1', True]],
          'one frameless always-on-top window per display, cursor position passed to the display it is on %s' % wins)
    tops = pg.evaluate("window.__ew.map(w => w.calls.filter(c => c[0] === 'top').map(c => c[2]))")
    check(tops == [['screen-saver'], ['screen-saver']] and pg.evaluate("window.__focusedWin === window.__ew[0]"), 'overlays raised above everything; the one under the cursor gets focus')
    st = ov("[d.title, (d.getElementById('c').classList.contains('on') ? 'block' : ''), d.querySelector('.h').textContent, d.querySelector('.t').textContent]")
    check(st == ['TS-READY', 'block', '#FF0000', '单击取色 · Esc 取消'], 'ring appears at the cursor right away and samples the screenshot %s' % st)
    pg.mouse.move(300, 700); pg.wait_for_timeout(100)
    st = ov("[d.querySelector('.h').textContent, d.querySelector('.r').style.getPropertyValue('--new'), d.getElementById('c').style.transform]")
    check(st == ['#0000FF', '#0000ff', 'translate(300px, 700px)'], 'moving the mouse samples the HiDPI screenshot at the right pixel %s' % st)
    pg.mouse.move(300, 960); pg.wait_for_timeout(80)
    check(ov("d.getElementById('c').classList.contains('up')"), 'label flips above the ring near the bottom edge of the screen')
    pg.mouse.move(300, 700); pg.wait_for_timeout(80)
    pg.screenshot(path=os.path.join(OUT, 'fullscreen-ring.png'), clip={'x': 220, 'y': 620, 'width': 160, 'height': 175})
    shots = pg.evaluate("Object.keys(window.__files).filter(f => f.includes('picker-'))")
    pg.mouse.click(300, 700); pg.wait_for_timeout(200)
    after = pg.evaluate("[window.__ew.every(w => w.destroyed), window.__unlinked.length, window.__hostFocus]")
    check(bgv(T2, 2, 1) == '#0000ff', 'click picks the screen color for the target cell (%s)' % bgv(T2, 2, 1))
    check(after[0] and after[1] == len(shots) == 2 and after[2] == 1, 'overlays closed, screenshots deleted, focus back to Obsidian %s' % after)

    pg.evaluate("window.__ew = []; window.__capCalls = []")
    start(1, 2); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    check(pg.evaluate("window.__ew.every(w => w.destroyed)") and bgv(T2, 1, 2) == '', 'Esc cancels the full-screen eyedropper')
    pg.evaluate("window.__ew = []")
    start(1, 2); pg.mouse.click(300, 300, button='right'); pg.wait_for_timeout(200)
    check(pg.evaluate("window.__ew.every(w => w.destroyed)") and bgv(T2, 1, 2) == '', 'right-click cancels the full-screen eyedropper')
    pg.evaluate("window.__ew = []")
    start(1, 2); pg.mouse.move(500, 100); pg.wait_for_timeout(80); pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
    check(bgv(T2, 1, 2) == '#ff0000', 'Enter picks the color under the ring')
    # switching back to Obsidian (Alt+Tab) closes the overlays
    pg.evaluate("window.__ew = []")
    start(2, 2); pg.wait_for_timeout(900); pg.evaluate("window.__hostFocused = true"); pg.wait_for_timeout(150)
    check(pg.evaluate("window.__ew.every(w => w.destroyed)"), 'switching back to the Obsidian window cancels it')
    pg.evaluate("window.__hostFocused = false; window.__ew = []")
    # overlay never got focus (Windows refused to switch): it must stay open
    pg.evaluate("window.__remote.BrowserWindow.prototype.focus = function(){}; window.__hostFocused = true")
    start(2, 2); pg.wait_for_timeout(1000)
    check(pg.evaluate("window.__ew.length === 2 && !window.__ew[0].destroyed"), 'stays open when the system refused to give it focus')
    pg.mouse.click(300, 100); pg.wait_for_timeout(200)
    check(bgv(T2, 2, 2) == '#ff0000', 'and a click still picks')
    pg.evaluate("window.__hostFocused = false; window.__ew = []")

    # ---- capture failing → in-window eyedropper ----
    pg.evaluate("window.__capFail = true")
    start(2, 2)
    check(pg.evaluate("!!document.querySelector('.tt-eyedropper') && window.__ew.length === 0"), 'if screen capture fails it falls back to the in-window eyedropper')
    pg.keyboard.press('Escape'); pg.evaluate("window.__capFail = false")

    # ---- macOS ----
    pg.evaluate("window.__obs.Platform = { isWin: false, isMacOS: true, isMobile: false }; window.__mediaStatus = 'granted'; window.__ew = []")
    start(2, 2)
    check(pg.evaluate("window.__ew.length === 2 && window.__ew[0].calls.some(c => c[0] === 'ws')"), 'macOS with screen recording permission: full-screen overlays (also over full-screen apps)')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
    pg.evaluate("""() => { window.__mediaStatus = 'not-determined'; window.__ew = []; window.__capCalls = []; window.__notices = [];
      window.EyeDropper = class { open(){ window.__nativeOpened = true; return Promise.resolve({ sRGBHex: '#12AB34' }); } }; }""")
    pg.mouse.click(5, 990); pg.wait_for_timeout(50)
    start(1, 1)
    res = pg.evaluate("[window.__nativeOpened, window.__ew.length, window.__capCalls, window.__notices.length]")
    check(res[0] and res[1] == 0 and res[2] == [{'types': ['screen'], 'thumbnailSize': {'width': 1, 'height': 1}}] and res[3] == 1,
          'macOS without permission: asks the system once, explains in a notice, uses the system picker %s' % res)
    check(bgv(T2, 1, 1) == '#12ab34', 'system picker result is applied (%s)' % bgv(T2, 1, 1))
    pg.evaluate("window.__mediaStatus = 'denied'; window.__capCalls = []; window.__notices = []")
    start(1, 0)
    check(pg.evaluate("window.__capCalls.length === 0 && window.__notices.length === 0"), 'denied: no repeated prompts or notices in the same session')

    # ---- no Electron (mobile / web) → in-window eyedropper ----
    pg.evaluate("window.__obs.Platform = { isMobile: true }")
    start(1, 0)
    check(pg.evaluate("!!document.querySelector('.tt-eyedropper')"), 'mobile keeps the in-window eyedropper')
    pg.keyboard.press('Escape')
    pg.evaluate("window.__obs.Platform = { isWin: true }; delete window.electron")
    start(1, 0)
    check(pg.evaluate("!!document.querySelector('.tt-eyedropper')"), 'without Electron access it keeps the in-window eyedropper')
    pg.keyboard.press('Escape')
    # unloading the plugin while picking closes the overlays
    pg.evaluate("window.electron = { remote: window.__remote }; window.__ew = []")
    start(1, 0); pg.evaluate("window.__p.onunload()"); pg.wait_for_timeout(100)
    check(pg.evaluate("window.__ew.length === 2 && window.__ew.every(w => w.destroyed)"), 'disabling the plugin while picking closes the overlays')

    # ---- the overlay page itself, opened from a file with a query string like Electron's loadFile ----
    import os, re, tempfile
    d = tempfile.mkdtemp()
    shot_url = 'data:image/png;base64,' + base64.b64encode(png(10, 10, lambda x, y: (255, 136, 0) if x < 5 else (16, 32, 48))).decode()
    open(os.path.join(d, 'picker.html'), 'w').write(re.search(r"const PICKER_HTML = `(.*?)`;", main, re.S).group(1).replace('<img id="shot" alt="">', '<img id="shot" alt="" src="' + shot_url + '">'))
    p2 = b.new_page(viewport={'width': 400, 'height': 300})
    p2.goto('file://' + d + '/picker.html?cur=%23ffffff&hint=%E5%8D%95%E5%87%BB&x=50&y=50'); p2.wait_for_timeout(200)
    r = p2.evaluate("[document.title, document.querySelector('.h').textContent, document.querySelector('.t').textContent, document.querySelector('.r').style.getPropertyValue('--cur')]")
    check(r == ['TS-READY', '#FF8800', '单击', '#ffffff'], 'overlay page reads its parameters from the file URL and samples the shot %s' % r)
    p2.mouse.move(350, 150); p2.wait_for_timeout(80); p2.mouse.click(350, 150); p2.wait_for_timeout(50)
    check(p2.title() == 'TS-PICK:#102030', 'overlay reports the pick through its title (%s)' % p2.title())
    p2.close()
    check(not errs, 'no page errors %s' % errs[:3])
    b.close()
print('ALL OK' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
