"""Build main.js and styles.css from src/.  Usage: python3 build.py"""
import pathlib
ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / 'src'; OUT = ROOT
N = 32


def read(p):
    # Always UTF-8: Chinese Windows would otherwise use GBK and fail
    return p.read_bytes().decode('utf-8').replace('\r\n', '\n')


def write(p, text):
    # Always LF, so the result is identical on every system
    p.write_bytes(text.encode('utf-8'))


core = read(SRC / 'core.js'); loc = read(SRC / 'locales.js')
assert '/*__LOCALES__*/' in core
write(OUT / 'main.js', core.replace('/*__LOCALES__*/', loc.strip()))

def sel(attr, i, tail=''):
    return f'table.tt-managed[{attr}~="c{i}"] > * > tr > :nth-child({i}){tail}'
def group(attr, tail):
    return ',\n'.join(sel(attr, i, tail) for i in range(1, N + 1))

css = [read(SRC / 'base.css').rstrip(), '',
       '/* =========================================================',
       f'   以下由 build.py 生成：按列换行（最多 {N} 列）',
       '   ========================================================= */', '',
       '/* 按列不换行：截断显示为省略号 */',
       group('data-tt-nw', ':not(:focus-within)') + ' {\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}',
       group('data-tt-nw', ':not(:focus-within) *') + ' {\n  white-space: nowrap !important;\n}',
       group('data-tt-nw', ':not(:focus-within) .table-cell-wrapper') + ' {\n  overflow: hidden;\n  text-overflow: ellipsis;\n}',
       '/* 编辑被截断的单元格：内容浮起完整显示，不撑高整行 */',
       group('data-tt-nw', ':focus-within') + ' {\n  position: relative;\n  overflow: visible;\n}',
       group('data-tt-nw', ':focus-within > .table-cell-wrapper') + ''' {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 5;
  box-sizing: border-box;
  min-width: 100%;
  width: max-content;
  max-width: min(480px, 70vw);
  min-height: 100%;
  background-color: var(--background-primary);
  box-shadow: var(--shadow-s);
  border-radius: var(--radius-s, 4px);
}''',
       'table.tt-managed.tt-frz-col > * > tr > :first-child:focus-within {\n  position: sticky;\n}']
write(OUT / 'styles.css', '\n'.join(css) + '\n')
print('built', (OUT / 'main.js').stat().st_size, 'bytes js,', (OUT / 'styles.css').stat().st_size, 'bytes css')
