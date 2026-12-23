#!/usr/bin/env python3
"""Run every Table Studio test and print a summary.

    python3 build.py            # after editing src/, rebuild main.js and styles.css first
    python3 tests/run_tests.py  # run everything (about 3-5 minutes)
    python3 tests/run_tests.py merge line   # only suites whose name contains "merge" or "line"

Needs Node.js and Python 3 with Playwright (pip install playwright, then
python -m playwright install chromium). Browser tests use the fonts
"DejaVu Sans" and "Noto Sans CJK SC" so text widths match on every machine.
Exit code is 0 only if every suite passes.
"""
import json
import os
import subprocess
import sys
import tempfile
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
TESTS = os.path.join(ROOT, 'tests')
ONLY = [a.lower() for a in sys.argv[1:]]

# Functions from main.js that the unit tests call.
EXPORTS = (
    'module.exports.__test = { parseTables, splitRow, findTableAtLine, mapWidths, nameSimilarity, '
    'WidthStore: TableStore, looseText, mdToPlain, alignTransform, transposeTransform, applyTableEdit, '
    "rowAlignFor: (e, k, i) => rowFieldFor(e, 'rowAlign', k, i), tableRowKeys, isEmptyEntry, tableGrid, "
    'toCSV, toTSV, toHTML, toLaTeX, remapNameKeyed, mapLang, mergeModel, rawGrid, mergeTransform, '
    'unmergeTransform, sortTransform, insertRowsTransform, growRect, statsOf, fmtNum, parseNumber, parseDate, '
    'diagParts, hasVerticalMerge, migrateEntry, insertRowMap, identityRows, colKeys, cellIndexAt, cellStartCh, '
    'rowRecordFor, cellRecordFor, rowRecordIndex, cellRecordIndex, matchRows, rawRowKeys, reanchorRows, '
    'reanchorCols, minimalEdit, cellPlain };\n'
)

results = []


def wanted(name):
    return not ONLY or any(o in name.lower() for o in ONLY)


def run(name, cmd, env=None, check=None):
    if not wanted(name):
        return
    t0 = time.time()
    try:
        p = subprocess.run(cmd, cwd=ROOT, env=dict(os.environ, PYTHONUTF8='1', **(env or {})), capture_output=True, text=True, timeout=900)
        out, code = p.stdout + p.stderr, p.returncode
    except subprocess.TimeoutExpired as e:
        out, code = (e.stdout or '') + (e.stderr or '') + '\nTIMEOUT', 1
    if isinstance(out, bytes):
        out = out.decode('utf8', 'replace')
    passed = sum(1 for line in out.splitlines() if line.startswith('PASS'))
    failed = [line for line in out.splitlines() if line.startswith('FAIL')]
    ok = code == 0 and not failed
    if ok and check:
        msg = check()
        if msg:
            ok, failed = False, [msg]
    results.append((name, ok, passed, time.time() - t0))
    count = ('%4d passed' % passed) if passed else '    —      '
    print('%s  %-36s %s  %5.1fs' % ('ok  ' if ok else 'FAIL', name, count, time.time() - t0), flush=True)
    if not ok:
        for line in failed[:20]:
            print('      ' + line[:300])
        if not failed:
            print('\n'.join('      ' + line for line in out.strip().splitlines()[-25:]))


# Unit tests run against main.js with the internal functions exported.
tmp = tempfile.mkdtemp(prefix='table-studio-tests-')
mod = os.path.join(tmp, 'table-studio-under-test.js')
with open(os.path.join(ROOT, 'main.js'), encoding='utf8') as f:
    code = f.read()
with open(mod, 'w', encoding='utf8') as f:
    f.write(code + '\n' + EXPORTS)
for name in sorted(os.listdir(os.path.join(TESTS, 'unit'))):
    if name.endswith('.js'):
        run('unit/' + name[:-3], ['node', os.path.join(TESTS, 'unit', name), mod])
run('locales', ['node', os.path.join(TESTS, 'locales_check.js')])

# Browser tests (Playwright, headless Chromium) against the plugin in this repository.
plugin = ROOT + os.sep
browser = os.path.join(TESTS, 'browser')
env = {'TT_OUT': tmp}
for name in sorted(os.listdir(browser)):
    if not name.endswith('.py') or name == 'layout_snapshot.py':
        continue
    script = os.path.join(browser, name)
    run('browser/' + name[:-3], [sys.executable, script, plugin], env)
    if name == 'line_width.py':
        # Obsidian's Live Preview table may or may not offset its padding with a negative margin
        run('browser/line_width (negative margin)', [sys.executable, script, plugin], dict(env, NEGMARGIN='1'))

# Screen layout of adjusted tables must stay exactly as recorded (features left off).
snap = os.path.join(tmp, 'layout.json')
baseline = os.path.join(browser, 'layout_snapshot_baseline.json')


def compare_layout():
    with open(snap) as a, open(baseline) as b:
        got, want = json.load(a), json.load(b)
    diff = [w[0] for g, w in zip(got, want) if g != w]
    if len(got) != len(want) or diff:
        return 'FAIL layout differs from the baseline at: %s' % (diff or 'step count')
    return None


run('browser/layout_snapshot', [sys.executable, os.path.join(browser, 'layout_snapshot.py'), plugin, snap], env, compare_layout)

bad = [r for r in results if not r[1]]
total = sum(r[2] for r in results)
print('\n%d suites, %d checks passed, %d suites failed' % (len(results), total, len(bad)))
sys.exit(1 if bad else 0)
