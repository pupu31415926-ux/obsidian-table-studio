"""Settings follow their rows while the note is edited, survive syncing, and the menu is reachable by touch."""
import sys, os, json
from playwright.sync_api import sync_playwright
PLUG = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..') + os.sep
main = open(PLUG + 'main.js', encoding='utf8').read(); css = open(PLUG + 'styles.css', encoding='utf8').read()
H = '| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n'
BASE = '# t\n' + H + '| 一 | 1 | a |\n| 二 | 2 | b |\n| 三 | 3 | c |\n\n| 名称 | 数量 | 地区 |\n| --- | --- | --- |\n| 甲 | 9 | z |\n'
mock = r"""
window.__notices = []; window.__menus = []; window.__saved = null; window.__saves = 0; window.__edits = [];
const reg = {}; const on = (n, f) => { (reg[n] = reg[n] || []).push(f); return {}; };
window.__fire = (n, ...a) => (reg[n] || []).forEach(f => f(...a));
class Plugin { constructor(app){ this.app = app; this.pps = []; this.__l = []; this.__cmds = []; }
  registerDomEvent(el,t,cb,o){ el.addEventListener(t,cb,o); this.__l.push([el,t,cb,o]); } registerEvent(){} registerMarkdownPostProcessor(f){ this.pps.push(f); }
  addSettingTab(){} addCommand(c){ this.__cmds.push(c); } async loadData(){ return JSON.parse(JSON.stringify(window.__saved)); }
  async saveData(d){ window.__saves++; window.__saved = JSON.parse(JSON.stringify(d)); } }
class Item { setDisabled(d){this.disabled=d;return this} setTitle(t){this.title=t;return this} setIcon(i){return this} setChecked(c){this.checked=c;return this} onClick(c){this.cb=c;return this} }
class TFile { constructor(p){ this.path = p; } }
class MarkdownView { constructor(){ this.file = new TFile('note.md'); } getMode(){ return 'source'; } }
const obs = { getLanguage: () => 'zh', Plugin, PluginSettingTab: class{}, Setting: class{}, MarkdownView, TFile,
  setIcon(el, name){ el.textContent = '•'; }, Notice: class{ constructor(m){ if (typeof m === 'string') window.__notices.push(m); } hide(){} },
  Menu: class{ constructor(){ this.items=[]; window.__menus.push(this); } addItem(f){ const it=new Item(); f(it); this.items.push(it); return this; } addSeparator(){return this} showAtMouseEvent(){} showAtPosition(p){ this.pos=p; } } };
let md = '', doc = null, cursor = { line: 0, ch: 0 };
const newDoc = () => { const text = md; doc = { toString: () => text, lineAt: (pos) => ({ number: pos + 1 }) }; };
const view = new MarkdownView(); const off = (p) => md.split('\n').slice(0, p.line).join('\n').length + (p.line ? 1 : 0) + p.ch;
view.editor = { getValue: () => md, getLine: (n) => md.split('\n')[n], getCursor: () => cursor, setCursor: (p) => { cursor = p; },
  replaceRange(text, from, to){ window.__edits.push({ text, from, to }); window.__edit(md.slice(0, off(from)) + text + md.slice(off(to))); },
  cm: { get contentDOM(){ return document.querySelector('#lp'); }, state: { get doc(){ return doc; } }, posAtDOM: (tb) => +tb.dataset.line } };
window.__live = true; // is the note open in an editor?
const app = { workspace: { onLayoutReady(cb){ cb(); }, on, iterateAllLeaves(f){ if (window.__live) f({ view }); }, getActiveFile(){ return view.file; }, getActiveViewOfType(){ return view; } },
  vault: { on, getAbstractFileByPath(p){ return new TFile(p); }, async process(f, fn){ window.__edit(fn(md)); return md; }, async cachedRead(){ return md; } } };
window.__boot = async function(){ const module = { exports: {} }; (new Function('require','module','exports', window.__src))(()=>obs, module, module.exports); view.containerEl = document.querySelector('#pane'); const p = new module.exports(app); await p.onload(); window.__p = p; };
const cells = (line) => { let s = line.replace(/^[>\s]*/, '').trim(); s = s.slice(1, -1); return s.split(/(?<!\\)\|/).map(x => x.trim()); };
function build(lines, s, e, wrap){ const tb = document.createElement('table'); const row = (l, tag) => { const tr = document.createElement('tr'); cells(l).forEach(c => { const x = document.createElement(tag); if (wrap) { const w = document.createElement('div'); w.className = 'table-cell-wrapper'; w.textContent = c; x.appendChild(w); } else x.textContent = c; tr.appendChild(x); }); return tr; };
  const h = document.createElement('thead'); h.appendChild(row(lines[s], 'th')); const b = document.createElement('tbody'); for (let k = s + 2; k <= e; k++) b.appendChild(row(lines[k], 'td')); tb.appendChild(h); tb.appendChild(b); return tb; }
window.__render = function(){ const host = document.querySelector('#view'), lp = document.querySelector('#lp'); host.innerHTML = ''; lp.innerHTML = ''; const lines = md.split('\n'), text = md;
  for (let i = 0; i < lines.length - 1; i++) { if (!/^[>\s]*\|/.test(lines[i]) || !/^[>\s]*\|\s*:?-+/.test(lines[i + 1])) continue; let e = i + 1; while (e + 1 < lines.length && lines[e + 1].includes('|')) e++;
    const el = document.createElement('div'); el.className = 'el-table'; el.appendChild(build(lines, i, e)); const a = i, z = e; window.__p.pps.forEach(f => f(el, { sourcePath: 'note.md', getSectionInfo: () => ({ text, lineStart: a, lineEnd: z }) })); host.appendChild(el);
    if (window.__live) { const w = document.createElement('div'); w.className = 'cm-table-widget'; const t = build(lines, i, e, true); t.dataset.line = i; w.appendChild(t); lp.appendChild(w); } i = e; } };
// the note changes: Obsidian redraws it and tells plugins
window.__edit = function(next, quiet){ md = next; newDoc(); if (!quiet) window.__render(); if (window.__live) window.__fire('editor-change', view.editor, view); else window.__fire('modify', view.file); };
window.__md = () => md; window.__cursor = (l, c) => { cursor = { line: l, ch: c }; };
"""
page_html = f"""<html><head><style>{css}
*{{box-sizing:border-box}} html,body{{font:16px "DejaVu Sans","Noto Sans CJK SC",sans-serif;margin:0}} :root{{--background-primary:#fff;--interactive-accent:#2383e2;--background-modifier-border:#ccc}} table{{border-collapse:collapse}} th,td{{border:1px solid #999;padding:4px 8px}}
.markdown-preview-view{{width:700px;height:400px;overflow:auto;padding:40px;box-sizing:border-box}} .markdown-source-view{{width:700px;padding:40px;box-sizing:border-box}}</style></head>
<body><div class="markdown-preview-view markdown-rendered"><div id="view"></div></div><div id="pane" class="markdown-source-view is-live-preview"><div id="lp" class="cm-content"></div></div></body></html>"""
ok = True
def check(cond, msg):
    global ok; print(('PASS ' if cond else 'FAIL ') + msg); ok = ok and bool(cond)
with sync_playwright() as pw:
    b = pw.chromium.launch(); cx = b.new_context(viewport={'width': 900, 'height': 900}, has_touch=True)
    def fresh(md, live=True):
        global pg, errs
        pg = cx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.set_content(page_html); pg.evaluate("([s,mk]) => { window.__src = s; (new Function(mk))(); }", [main, mock])
        pg.evaluate("window.__boot()"); pg.evaluate("(l) => { window.__live = l; }", live); pg.evaluate("(m) => window.__edit(m)", md); pg.wait_for_timeout(400)
        return pg
    md = lambda: pg.evaluate("window.__md()")
    def edit(a, b_, n=1):
        t = md(); assert a in t, a
        pg.evaluate("(m) => window.__edit(m)", t.replace(a, b_, n)); pg.wait_for_timeout(420)
    # colors as a grid: first letter of the color per cell
    grid = lambda where='#lp', k=0: pg.evaluate("([w,k]) => Array.from(document.querySelectorAll(w + ' table')[k].rows).map(tr => Array.from(tr.cells).map(c => (c.getAttribute('data-tt-bg') || '.')[0]).join(''))", [where, k])
    both = lambda want, k=0: grid('#lp', k) == want and grid('#view', k) == want
    T = "document.querySelectorAll('#lp table')[%d]"
    js = lambda code: (pg.evaluate("() => { const p = window.__p; %s }" % code), pg.wait_for_timeout(120))
    row = lambda k, i, c: js("p.setRowField(%s, 'rowColors', [%d], '%s')" % (T % k, i, c))

    # ---- rows ----
    fresh(BASE); row(0, 2, 'red')
    check(both(['...', '...', 'rrr', '...']), 'row 二 is red in both views')
    edit('| 二 | 2 | b |\n', '')
    check(both(['...', '...', '...']), 'deleting the red row leaves the next row uncolored %s' % grid())
    edit('| 三 | 3 | c |', '| 二 | 2 | b |\n| 三 | 3 | c |')
    check(both(['...', '...', 'rrr', '...']), 'Ctrl+Z of the deletion brings the color back %s' % grid())
    edit('| 二 | 2 | b |', '| 二二 | 22 | b |'); edit('| 一 | 1 | a |', '| 零 | 0 | n |\n| 一 | 1 | a |')
    check(both(['...', '...', '...', 'rrr', '...']), 'edit the red row, then insert one above: color stays with it %s' % grid())
    pg.evaluate("window.__p.undo()"); pg.wait_for_timeout(120)
    check(both(['...'] * 5), 'plugin undo still works after those edits')
    row(0, 3, 'red'); row(0, 3, 'blue'); edit('| 零 | 0 | n |\n', '| 前 | 0 | n |\n| 零 | 0 | n |\n')
    pg.evaluate("window.__p.undo()"); pg.wait_for_timeout(120)
    check(both(['...', '...', '...', '...', 'rrr', '...']), 'undoing a color after rows were inserted hits the right row %s' % grid())

    fresh('# t\n' + H + '|  |  |  |\n' * 3); row(0, 1, 'red'); edit('|  |  |  |', '| 填 | 1 |  |')
    check(both(['...', 'rrr', '...', '...']), 'color an empty row, then fill it in: color does not jump to the next empty row %s' % grid())

    # ---- columns ----
    fresh(BASE); js("p.setCellField(%s, 'cellColors', [[1, 1], [2, 2]], 'green')" % (T % 0))
    check(both(['...', '.g.', '..g', '...']), 'two cells colored')
    edit(BASE, BASE.replace(H + '| 一 | 1 | a |\n| 二 | 2 | b |\n| 三 | 3 | c |', '| 名称 | 备注 |\n| --- | --- |\n| 一 | a |\n| 二 | b |\n| 三 | c |'))
    check(both(['..', '..', '.g', '..']), 'deleting a column does not shift its cell color to the neighbor %s' % grid())
    fresh(BASE); js("p.patchTable(%s, { style: 'zebra' })" % (T % 0))
    for a, c in (('名称', '甲'), ('数量', '乙'), ('备注', '丙')): edit(a, c)
    check(pg.evaluate((T % 0) + ".classList.contains('tt-st-zebra')") and not pg.evaluate((T % 1) + ".classList.contains('tt-st-zebra')"), 'renaming every header one by one keeps the table style')
    fresh(BASE); js("p.patchTable(%s, { style: 'zebra' })" % (T % 0)); edit('| --- | --- | --- |\n| 一', '| --- | --- \n| 一'); edit('| --- | --- \n| 一', '| --- | --- | --- |\n| 一')
    names = pg.evaluate("window.__p.data.tables['note.md'].map(e => e.names.join('/'))")
    check(names == ['名称/数量/备注'], 'a half-typed table does not lose its settings to a similar one %s' % names)
    two = '# t\n' + H + '| x | 1 | a |\n\n' + H + '| y | 2 | b |\n'
    fresh(two); row(0, 1, 'red'); row(1, 1, 'blue'); edit('# t\n', '# t\n| p |\n| --- |\n| q |\n\n'); edit('| q |', '| q2 |')
    check(both(['...', 'rrr'], 1) and both(['...', 'bbb'], 2), 'two tables with the same header keep their own colors when a table is added above')

    # ---- typing does not write data.json over and over ----
    fresh(BASE); row(0, 1, 'red'); pg.wait_for_timeout(500); n0 = pg.evaluate("window.__saves")
    for k in range(4): edit('| 一' + 'x' * k + ' ', '| 一' + 'x' * (k + 1) + ' ')
    n1 = pg.evaluate("window.__saves"); pg.evaluate("window.__fire('quit', { addPromise(p) { window.__q = !!p; } })"); pg.wait_for_timeout(50)
    k = pg.evaluate("window.__saved.tables['note.md'][0].rowColors[0].k")
    check(n1 - n0 <= 1 and k.startswith('一xxxx') and grid()[1] == 'rrr', 'four edits to a colored row: at most one save meanwhile (%d), saved when Obsidian quits' % (n1 - n0))

    # ---- reading view only: the file changes on disk ----
    fresh(BASE, live=False); js("p.setRowField(document.querySelector('#view table'), 'rowColors', [2], 'red')"); edit('| 二 | 2 | b |\n', '')
    check(grid('#view') == ['...', '...', '...'], 'reading view: row deleted on disk, no other row takes the color %s' % grid('#view'))

    # ---- editing only what changed ----
    fresh(BASE); pg.evaluate("window.__edits.length = 0"); js("p.doAlign(%s, { kind: 'cols', idx: [1] }, 'center')" % (T % 0)); pg.wait_for_timeout(100)
    ed = pg.evaluate("window.__edits")
    check(len(ed) == 1 and ed[0]['from'] == {'line': 2, 'ch': 0} and ed[0]['to']['line'] == 2 and '| --- | :---: | --- |' in md(), 'aligning a column rewrites only the separator line, so the cursor stays %s' % ed)
    fresh('- 项目\n\n  | a | b |\n  | --- | --- |\n  | 1 | 2 |\n'); js("p.doAlign(%s, { kind: 'cols', idx: [0] }, 'right')" % (T % 0)); js("p.insertRows(%s, 1, 1)" % (T % 0))
    check(all(l.startswith('  |') for l in md().split('\n')[2:6]), 'a table in a list stays in the list %s' % md().split('\n')[2:6])

    # ---- data.json changed by another device ----
    fresh(BASE); row(0, 1, 'red'); pg.wait_for_timeout(500)
    remote = "const d = JSON.parse(JSON.stringify(window.__saved)); d.tables['other.md'] = [{ sig: 'q', names: ['q'], occ: 0, dups: 1, ord: 0, style: 'zebra' }]; d.tables['note.md'][0].rowColors[0].v = 'blue'; d.settings.crosshair = true; window.__saved = d;"
    pg.evaluate("async () => { %s if (window.__p.onExternalSettingsChange) await window.__p.onExternalSettingsChange(); }" % remote); pg.wait_for_timeout(150)
    check(both(['...', 'bbb', '...', '...']), 'settings synced from another device show right away')
    row(1, 1, 'pink'); pg.wait_for_timeout(500)
    check(pg.evaluate("!!window.__saved.tables['other.md'] && window.__saved.settings.crosshair === true"), 'and the next local change does not overwrite them')
    pg.evaluate("async () => { const p = window.__p; p.setRowField(%s, 'rowColors', [3], 'green'); %s if (p.onExternalSettingsChange) await p.onExternalSettingsChange(); }" % (T % 0, remote.replace("'zebra'", "'three'").replace("= true;", "= false;", 1))); pg.wait_for_timeout(600)
    s = pg.evaluate("({ o: (window.__saved.tables['other.md'] || [{}])[0].style, c: window.__saved.settings.crosshair })")
    check(grid()[3] == 'ggg' and s == {'o': 'three', 'c': False}, 'a sync that lands before the local change is saved: both are kept %s %s' % (grid(), s))
    pg.evaluate("async () => { const p = window.__p; p.loadData = async () => { throw new Error('half-synced file'); }; if (p.onExternalSettingsChange) await p.onExternalSettingsChange(); }")
    check(pg.evaluate("Object.keys(window.__p.data.tables).length") == 2, 'an unreadable half-synced file is ignored')
    pg.evaluate("window.__fire('delete', { path: 'note.md' }); window.__fire('create', { path: 'note.md' })"); pg.wait_for_timeout(100)
    check(pg.evaluate("!!window.__p.data.tables['note.md']") and grid()[3] == 'ggg', 'sync tools that delete and re-create a note: its settings survive')

    # ---- touch ----
    long = '# t\n' + H + ''.join('| 行%d | %d | x |\n' % (i, i) for i in range(1, 60))
    fresh(long)
    btn = lambda: pg.evaluate("(() => { const x = document.querySelector('.tt-table-btn'); if (!x || !x.classList.contains('is-visible')) return null; const r = x.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.width)]; })()")
    at = lambda i, j: pg.evaluate("([i,j]) => { const r = document.querySelector('#view table').rows[i].cells[j].getBoundingClientRect(); return [r.left + 5, r.top + 5]; }", [i, j])
    pg.evaluate("document.body.classList.add('is-mobile')")
    pg.touchscreen.tap(*at(3, 1)); pg.wait_for_timeout(80)
    check(btn() is not None and btn()[1] == 34, 'touch: tapping a table shows the ⋯ button, large enough for a finger %s' % btn())
    if btn():
        r = pg.evaluate("(() => { const r = document.querySelector('.tt-table-btn').getBoundingClientRect(); return [r.left + 10, r.top + 10]; })()"); pg.touchscreen.tap(*r); pg.wait_for_timeout(80)
    items = pg.evaluate("window.__menus.length ? window.__menus[window.__menus.length - 1].items.map(i => i.title) : []")
    cc = pg.evaluate("window.__p.currentCell && [window.__p.currentCell.row, window.__p.currentCell.col]")
    check('背景色…' in items and cc == [3, 1], 'touch: the button opens the menu for the tapped cell %s' % cc)
    pg.touchscreen.tap(690, 20); pg.wait_for_timeout(80); check(btn() is None, 'touch: tapping elsewhere hides it')
    pg.evaluate("document.body.classList.remove('is-mobile')")

    # ---- long tables ----
    pg.evaluate("document.querySelector('.markdown-preview-view').scrollTop = 700"); pg.wait_for_timeout(80)
    pg.mouse.move(100, 200); pg.mouse.move(104, 204); pg.wait_for_timeout(80)
    check(btn() is not None and 0 <= btn()[0] <= 30, 'long table scrolled down: the ⋯ button stays at the top of the visible part %s' % btn())
    pg.evaluate("document.querySelector('.markdown-preview-view').scrollTop = 0")

    # ---- keyboard ----
    pg.evaluate("window.__cursor(4, 9)")
    has = pg.evaluate("() => { const c = window.__p.__cmds.find(x => x.id === 'open-table-menu'); if (!c) return null; window.__menus.length = 0; const v = { file: { path: 'note.md' }, containerEl: document.querySelector('#pane'), editor: null }; const ed = { getValue: window.__md, getCursor: () => ({ line: 4, ch: 9 }), getLine: (n) => window.__md().split('\\n')[n] }; c.editorCheckCallback(false, ed, v); return [window.__menus.length, window.__p.currentCell.row, window.__p.currentCell.col]; }")
    check(has == [1, 2, 1], 'command: open the table menu at the cursor, for the cell the cursor is in %s' % has)

    # ---- eyedropper inside the window ----
    start = "p.startDomEyedropper(document.querySelector('#view table'), { kind: 'cells', cells: [[1, 0]], label: 'x' })"
    js(start); pg.mouse.move(300, 300); pg.keyboard.press('Enter'); pg.wait_for_timeout(100)
    check(pg.evaluate("!window.__p.eyedropper && window.__p.data.recentColors.length === 1"), 'eyedropper: Enter picks, as the README says')
    js(start)
    pt = "(t, x, y) => document.querySelector('.tt-eyedropper') && document.querySelector('.tt-eyedropper').dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerType: 'touch', button: 0, clientX: x, clientY: y }))"
    pg.evaluate("() => (%s)('pointerdown', 200, 200)" % pt); mid = pg.evaluate("!!window.__p.eyedropper")
    pg.evaluate("() => { const f = %s; f('pointermove', 320, 320); f('pointerup', 320, 320); }" % pt); pg.wait_for_timeout(80)
    check(mid and pg.evaluate("!window.__p.eyedropper"), 'eyedropper by touch: drag to aim, release to pick')

    # ---- dragging a column under a merged header ----
    fresh('# t\n| A | < | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n')
    r = pg.evaluate("(() => { const r = document.querySelector('#view table').rows[1].cells[1].getBoundingClientRect(); return [r.right, r.top + 6]; })()")
    pg.mouse.move(r[0], r[1]); pg.mouse.down(); pg.mouse.move(r[0] + 30, r[1]); pg.wait_for_timeout(50)
    x = pg.evaluate("parseFloat(document.querySelector('.tt-resize-line').style.left)"); pg.mouse.up()
    check(abs(x - r[0] - 30) <= 3, 'the blue line follows the column while dragging under a merged header (%s, pointer %s)' % (x, r[0] + 30))

    # ---- memory, other windows, turning the plugin off ----
    fresh(BASE)
    for _ in range(80): pg.evaluate("window.__render()"); pg.wait_for_timeout(17)
    pg.wait_for_timeout(60); n = pg.evaluate("window.__p.tableWatch.size")
    check(n <= 70, 'tables that are gone are released (%d kept after 80 redraws, 4 on the page)' % n)
    alive = pg.evaluate("""async () => { const f = document.createElement('iframe'); document.body.appendChild(f); const w = f.contentWindow;
        w.requestAnimationFrame = () => 1; w.document.body.innerHTML = '<div class="markdown-rendered"></div>'; window.__p.attachWindow(w);
        w.document.querySelector('.markdown-rendered').innerHTML = '<table><tr><th>a</th></tr></table>'; await new Promise(r => setTimeout(r, 60));
        window.__render(); await new Promise(r => setTimeout(r, 120)); const good = document.querySelector('#view table').classList.contains('tt-managed'); f.remove(); return good; }""")
    check(alive, 'a hidden pop-out window does not stop tables in the main window from being styled')
    left = pg.evaluate("async () => { window.__render(); await Promise.resolve(); window.__p.windows.forEach(w => { if (w !== window) window.__p.windows.delete(w); }); window.__p.onunload(); await new Promise(r => setTimeout(r, 150)); return document.querySelectorAll('.tt-managed, .tt-table-btn').length; }")
    check(left == 0, 'turning the plugin off right after an edit leaves nothing behind (%d)' % left)
    check(not errs, 'no page errors %s' % errs[:3])
    b.close()
print('ALL OK' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
