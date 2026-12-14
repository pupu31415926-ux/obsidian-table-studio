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
  addSettingTab(){} addCommand(c){ (this.__cmds = this.__cmds || []).push(c); } async loadData(){ return window.__saved; } async saveData(d){ window.__saved = JSON.parse(JSON.stringify(d)); } }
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


    toasts = lambda: pg.evaluate("(window.__toasts||[]).map(f => f.m ? f.m.textContent : (f.textContent||''))")
    last_toast = lambda: pg.evaluate("(()=>{const a=window.__toasts||[]; const n=a[a.length-1]; return n ? n.m.textContent : null})()")
    def click_toast_undo(k=-1):
        pg.evaluate("(k)=>{const a=window.__toasts; const n=a[(k+a.length)%a.length]; n.m.querySelector('.tt-undo-link').click();}", k); pg.wait_for_timeout(150)
    run_cmd = lambda cid: (pg.evaluate("(id)=>{const c=window.__p.__cmds.find(x=>x.id===id); (c.callback||c.checkCallback)(false);}", cid), pg.wait_for_timeout(150))
    entry = lambda: pg.evaluate("JSON.stringify(window.__p.data.tables['note.md'] || null)")

    check(pg.evaluate("window.__p.__cmds.some(c => c.id === 'undo-table-settings')"), 'command "撤销上一次表格设置" is registered')

    # ---- toast with an undo link after a change ----
    before = entry()
    color_target(T2, 1, 1, '单元格'); pick('red'); pg.wait_for_timeout(100)
    check(bgv(T2, 1, 1) == 'var(--tt-red)' and last_toast() == '已更改背景色 · 撤销', 'after coloring a cell a toast offers undo (%s)' % last_toast())
    click_toast_undo()
    check(bgv(T2, 1, 1) == '' and entry() == before and pg.evaluate("window.__notices[window.__notices.length-1]") == '已撤销', 'clicking 撤销 restores the previous settings exactly')
    check(pg.evaluate("window.__toasts[window.__toasts.length-1].hidden === true"), 'the toast closes after undo')

    # ---- several steps, undone one by one with the command ----
    s0 = entry()
    open_menu(T1); click_item('样式…'); click_item('斑马纹'); pg.wait_for_timeout(50); s1 = entry()
    open_menu(T1); click_item('行距…'); click_item('宽松'); pg.wait_for_timeout(50); s2 = entry()
    open_menu(T1); click_item('冻结标题行'); pg.wait_for_timeout(50)
    check(toasts()[-3:] == ['已更改表格样式 · 撤销', '已更改行距 · 撤销', '已更改冻结设置 · 撤销'], 'each change gets a toast that says what changed %s' % toasts()[-3:])
    check(pg.evaluate("window.__toasts.slice(-3, -1).every(t => t.hidden)"), 'only the newest toast stays on screen')
    run_cmd('undo-table-settings'); check(entry() == s2 and 'tt-frz-row' not in cls(T1), 'undo command: freezing undone')
    run_cmd('undo-table-settings'); check(entry() == s1, 'undo command again: spacing undone')
    run_cmd('undo-table-settings'); check(entry() == s0 and 'tt-st-zebra' not in cls(T1), 'and again: style undone')
    n0 = len(toasts())
    pg.evaluate("window.__notices = []"); run_cmd('undo-table-settings')
    check(pg.evaluate("window.__notices") == ['没有可以撤销的表格设置'], 'nothing left: says so')

    # ---- an old toast can't undo something newer by accident ----
    open_menu(T1); click_item('样式…'); click_item('三线表'); pg.wait_for_timeout(50)
    open_menu(T1); click_item('行距…'); click_item('舒适'); pg.wait_for_timeout(50); s4 = entry()
    click_toast_undo(-2)
    check(entry() == s4, 'clicking 撤销 on an older toast does nothing (only the latest step can be undone)')

    # ---- changes that change nothing don't create a step ----
    n1 = len(toasts())
    open_menu(T1); click_item('行距…'); click_item('舒适'); pg.wait_for_timeout(100)
    check(len(toasts()) == n1, 'choosing the value that is already set: no toast, no undo step')

    # ---- column widths and clearing adjustments are undoable too ----
    open_menu(T1); click_item('平均分配列宽'); pg.wait_for_timeout(100)
    check(last_toast() == '已调整列宽 · 撤销' and 'tt-sized' in cls(T1), 'column widths: toast')
    click_toast_undo(); check('tt-sized' not in cls(T1), 'column widths undone')
    s5 = entry()
    open_menu(T1); click_item('清除此表格的所有调整'); pg.wait_for_timeout(100)
    check(last_toast() == '已清除这张表格的调整 · 撤销' and 'tt-st-three' not in cls(T1), 'clearing a table: toast')
    click_toast_undo(); check(entry() == s5 and 'tt-st-three' in cls(T1), 'clearing undone: style and spacing are back')

    # ---- rewriting the note (sort, merge, transpose…) ends the undo history for that note ----
    open_menu(T1); click_item('样式…'); click_item('斑马纹'); pg.wait_for_timeout(50)
    md0 = md()
    click_cell(T1, 1, 0); open_menu(T1); click_item('排序…'); click_item('降序'); pg.wait_for_timeout(200)
    check(md() != md0, 'the sort really reordered the rows')
    pg.evaluate("window.__notices = []"); run_cmd('undo-table-settings')
    check(pg.evaluate("window.__notices") == ['没有可以撤销的表格设置'] and 'tt-st-zebra' in cls(T1), 'after sorting, older steps are dropped (use Ctrl+Z for the sort itself)')

    # ---- toast can be turned off; the command still works ----
    pg.evaluate("window.__p.settings.undoToast = false"); n2 = len(toasts())
    open_menu(T1); click_item('样式…'); click_item('无边框'); pg.wait_for_timeout(100)
    check(len(toasts()) == n2, 'with the toast turned off, no toast appears')
    run_cmd('undo-table-settings'); check('tt-st-zebra' in cls(T1), 'but the undo command still works')
    pg.evaluate("window.__p.settings.undoToast = true")

    # ---- unused settings: found conservatively, cleaned, undoable ----
    pg.evaluate("""() => { const v = window.__p.app.vault, TF = v.getAbstractFileByPath('note.md').constructor;
        v.getAbstractFileByPath = (p) => p === 'gone.md' ? null : new TF();
        const d = window.__p.data.tables;
        d['note.md'].push({ sig: 'x|y|z', names: ['完全', '不同', '表头'], occ: 0, dups: 1, ord: 0, style: 'zebra', widths: null });
        d['gone.md'] = [{ sig: 'a', names: ['a'], occ: 0, dups: 1, ord: 0, style: 'zebra', widths: null }];
        // 在笔记里改了表格 1 的一个表头（还没重新显示过）：它原来的记录不再完全对得上，但下次打开还能认回来
        const first = window.__md.split('\\n').find(l => l.trim().startsWith('|'));
        window.__t1head = first;
        const cells = first.split('|'); cells[cells.length - 2] = ' 改过的列 '; window.__md = window.__md.replace(first, cells.join('|')); }""")
    t1_names = pg.evaluate("(window.__p.data.tables['note.md'].find(e => e.style === 'zebra' && e.sig !== 'x|y|z') || {}).names")
    found = pg.evaluate("window.__p.findOrphans().then(r => r.map(x => x.path + ':' + (x.e.names||[]).join('/')).sort())")
    check(found == ['gone.md:a', 'note.md:完全/不同/表头'], 'finds settings for a deleted note and a vanished table, keeps table 1 whose header was only edited %s (table 1: %s)' % (found, t1_names))
    before = pg.evaluate("JSON.stringify(window.__p.data.tables)")
    n = pg.evaluate("window.__p.cleanOrphans()"); pg.wait_for_timeout(100)
    left = pg.evaluate("Object.keys(window.__p.data.tables).sort().concat(window.__p.data.tables['note.md'].map(e => (e.names||[]).join('/')))")
    check(n == 2 and 'gone.md' not in left and '完全/不同/表头' not in left and '/'.join(t1_names) in left, 'cleaning removes exactly those two, table 1 keeps its settings %s' % left)
    pg.evaluate("window.__renderAll()"); pg.wait_for_timeout(200)
    check('tt-st-zebra' in cls(T1), 'table 1 with the edited header still shows its style')
    check(last_toast() == '已清理失效的表格设置 · 撤销', 'cleanup can be undone from the toast')
    click_toast_undo()
    back = pg.evaluate("[!!window.__p.data.tables['gone.md'], window.__p.data.tables['note.md'].some(e => (e.names||[]).join('/') === '完全/不同/表头')]")
    check(back == [True, True], 'undo brings the two cleaned records back %s' % back)
    check(pg.evaluate("window.__p.findOrphans().then(r => r.length)") == 2 and pg.evaluate("window.__p.cleanOrphans()") == 2, 'and they can be cleaned again')
    check(not errs, 'no page errors %s' % errs[:3])
    b.close()
print('ALL OK' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
