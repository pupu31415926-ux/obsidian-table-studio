import { SALES, expect, test, type Obsidian } from './ob.ts';

const body = async (ob: Obsidian, from = 4, n = 4) => (await ob.text()).split('\n').slice(from, from + n);
const span = (ob: Obsidian, row: number, col: number, view = 0) => ob.cell([row, col], 0, view).evaluate((c: HTMLTableCellElement) => [c.rowSpan, c.colSpan, getComputedStyle(c).display === 'none' ? 'hidden' : 'shown'].join(' '));

test.describe('选区工具条', () => {
  test('按选中的内容给出操作，统计里显示数字', async ({ ob }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.select([[1, 1], [1, 2]]);
    await expect(ob.bar.locator('.tt-sel-label')).toHaveText('2 格');
    await expect(ob.bar.locator('.tt-sel-stats')).toHaveText('计数 2 · 求和 200 · 平均 100 · 最小 80 · 最大 120');
    await expect(ob.barButton('在下方插入 1 行')).toHaveCount(0);
    await ob.select([[1, 0], [1, 1], [1, 2], [1, 3]]);
    await expect(ob.bar.locator('.tt-sel-label')).toHaveText('1 行');
    await ob.barButton('居中').click();
    await ob.settle();
    expect(await ob.style(ob.cell([1, 2]), 'text-align')).toBe('center');
    await expect(ob.bar).toHaveCount(0);
    await ob.select([[0, 1], [1, 1], [2, 1], [3, 1], [4, 1]]);
    await expect(ob.bar.locator('.tt-sel-label')).toHaveText('1 列');
    await ob.barButton('背景色').click();
    await ob.pickColor('green');
    expect(await ob.columnBg(1)).toEqual(new Array(5).fill('green'));
  });

  test('设置里可以关掉统计；窗口很窄时也不会伸出去', async ({ ob, page }) => {
    await ob.open(SALES, { views: ['source'], data: { settings: { selStats: false } } });
    await page.setViewportSize({ width: 420, height: 500 });
    await ob.select([[1, 0], [1, 1]]);
    await expect(ob.bar.locator('.tt-sel-stats')).toHaveCount(0);
    const b = await ob.box(ob.bar);
    expect(b.x).toBeGreaterThanOrEqual(4);
    expect(b.right).toBeLessThanOrEqual(416);
    await page.keyboard.press('Escape');
    await expect(ob.bar).toHaveCount(0);
  });
});

test.describe('合并单元格', () => {
  test('写成 < 和 ^，两种视图都显示成一格；颜色留在原来的行列上；可以取消', async ({ ob }) => {
    await ob.open(SALES, { views: ['preview', 'source'] });
    await ob.color([2, 0], /^第 2 行/, 'red');
    await ob.select([[1, 1], [1, 2], [2, 1], [2, 2]], 0, 1);
    await ob.barButton('合并单元格').click();
    expect((await ob.menuTitles())).toEqual(['这些格子里也有内容：', '只保留左上角内容', '合并全部内容']);
    await ob.choose('只保留左上角内容');
    await ob.settle(120);
    expect((await body(ob)).slice(0, 2)).toEqual(['| 华北 | 120 | < | 95 |', '| 华东 | ^ | ^ | 175 |']);
    for (const view of [0, 1]) expect([await span(ob, 1, 1, view), await span(ob, 1, 2, view), await span(ob, 2, 1, view)]).toEqual(['2 2 shown', expect.stringContaining('hidden'), expect.stringContaining('hidden')]);
    expect([await ob.bg([2, 0]), await ob.bg([2, 3])]).toEqual(['red', 'red']);
    await ob.select([[1, 1]], 0, 1);
    await ob.select([[1, 1], [1, 2]], 0, 1);
    await expect(ob.barButton('合并单元格')).toHaveCount(0);
    await ob.barButton('取消合并').click();
    await ob.settle(120);
    expect((await body(ob)).slice(0, 2)).toEqual(['| 华北 | 120 |  | 95 |', '| 华东 |  |  | 175 |']);
    expect(await span(ob, 1, 1, 1)).toBe('1 1 shown');
  });

  test('不能合并时说明原因', async ({ ob }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.select([[1, 1], [1, 2], [2, 1]]);
    await expect(ob.barButton('只能合并矩形区域')).toHaveAttribute('aria-disabled', 'true');
    await ob.select([[0, 1], [1, 1]]);
    await expect(ob.barButton('标题行不能和下面的行合并')).toHaveClass(/is-disabled/);
  });

  test('合并标题格后，列的颜色还在；列宽设在没有合并的行上', async ({ ob }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.color([1, 2], /^第 3 列/, 'blue');
    await ob.select([[0, 1], [0, 2]]);
    await ob.barButton('合并单元格').click();
    await ob.choose('只保留左上角内容');
    await ob.settle(120);
    expect((await ob.text()).split('\n')[2]).toBe('| 地区 | 一月 | < | 三月 |');
    expect(await ob.bg([3, 2])).toBe('blue');
    await ob.tableMenu(0, '平均分配列宽');
    await expect(ob.table()).toHaveClass(/tt-layout-auto/);
    const w = await ob.table().evaluate((t: HTMLTableElement) => Array.from(t.rows[3].cells, (c) => c.getBoundingClientRect().width));
    expect(Math.max(...w) - Math.min(...w)).toBeLessThanOrEqual(2);
  });

  test('正在编辑的格子里打出 <，等光标离开再隐藏', async ({ ob, page }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.tableMenu(0, '样式…', '斑马纹');
    const edited = ob.cell([1, 2]).locator('.table-cell-wrapper');
    await edited.evaluate((el) => { el.setAttribute('contenteditable', 'true'); el.focus(); });
    await ob.type('| 120 | 80 |', '| 120 | < |');
    expect(await span(ob, 1, 2)).toBe('1 1 shown');
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await ob.settle(120);
    expect([await span(ob, 1, 1), await span(ob, 1, 2)]).toEqual(['1 2 shown', '1 1 hidden']);
  });
});

test.describe('排序和行操作', () => {
  test('在编辑器里排序：颜色跟着行走，Ctrl+Z 一起回去', async ({ ob }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.color([2, 0], /^第 2 行/, 'red');
    await ob.cell([1, 1]).click();
    await ob.tableMenu(0, '排序…', '升序：第 2 列「一月」');
    await ob.settle(120);
    expect((await body(ob)).map((l) => l.split('|')[1].trim())).toEqual(['西南', '华南', '华北', '华东']);
    expect(await ob.columnBg(0)).toEqual([null, null, null, null, 'red']);
    await ob.write(SALES);
    expect(await ob.columnBg(0)).toEqual([null, null, 'red', null, null]);
  });

  test('用命令排序：按光标所在的列', async ({ ob }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.cursorAt('150');
    await ob.run('sort-table-descending');
    await ob.settle(120);
    expect((await body(ob)).map((l) => l.split('|')[3].trim())).toEqual(['150', '80', '60', '45']);
  });

  test('有跨行合并时拒绝排序，笔记不变', async ({ ob }) => {
    const md = SALES.replace('| 华东 |', '| ^ |');
    await ob.open(md);
    await ob.tableMenu(0, '排序…', /^升序/);
    await expect(ob.notices.last()).toHaveText(/跨行合并/);
    expect(await ob.text()).toBe(md);
  });

  test('比表头多出来的格子，排序、插行后都还在', async ({ ob }) => {
    await ob.open('| a | b |\n| --- | --- |\n| 2 | $|x|$ | 注 |\n| 1 | y |\n');
    await ob.tableMenu(0, '排序…', /^升序/);
    expect(await body(ob, 2, 2)).toEqual(['| 1 | y |', '| 2 | $|x|$ | 注 |']);
    await ob.cell([2, 0]).click();
    await ob.tableMenu(0, '复制当前行');
    expect(await body(ob, 3, 2)).toEqual(['| 2 | $|x|$ | 注 |', '| 2 | $|x|$ | 注 |']);
  });

  test('复制当前行、在下方插入多行', async ({ ob }) => {
    await ob.open(SALES);
    await ob.color([2, 0], /^第 2 行/, 'red');
    await ob.tableMenu(0, '复制当前行');
    expect((await body(ob, 5, 2))).toEqual(['| 华东 | 200 | 150 | 175 |', '| 华东 | 200 | 150 | 175 |']);
    expect(await ob.columnBg(0)).toEqual([null, null, 'red', 'red', null, null]);
    await ob.cell([1, 0]).click();
    await ob.tableMenu(0, '在下方插入行…', /^3 行/);
    expect((await body(ob, 5, 3))).toEqual(new Array(3).fill('|  |  |  |  |'));
    expect(await ob.columnBg(0)).toEqual([null, null, null, null, null, 'red', 'red', null, null]);
    await ob.cell([0, 0]).click();
    await ob.tableMenu(0);
    await expect(ob.menuItem('复制当前行')).toHaveClass(/is-disabled/);
  });

  test('转置：保留整张表的设置，不影响别的表格', async ({ ob }) => {
    await ob.open(SALES);
    await ob.tableMenu(0, '样式…', '三线表');
    await ob.tableMenu(1, '样式…', '斑马纹');
    await ob.tableMenu(0, '行列互换');
    expect((await ob.text()).split('\n').slice(2, 7)).toEqual(['| 地区 | 华北 | 华东 | 华南 | 西南 |', '| --- | --- | --- | --- | --- |', '| 一月 | 120 | 200 | 90 | 30 |', '| 二月 | 80 | 150 | 60 | 45 |', '| 三月 | 95 | 175 | 70 | 50 |']);
    await expect(ob.table(0)).toHaveClass(/tt-st-three/);
    await expect(ob.table(1)).toHaveClass(/tt-st-zebra/);
  });

  test('列表里的表格排序后还在列表里', async ({ ob }) => {
    await ob.open('- 项\n\n  | a | b |\n  | --- | --- |\n  | 2 | y |\n  | 1 | x |\n');
    await ob.tableMenu(0, '排序…', /^升序/);
    expect(await body(ob, 2, 4)).toEqual(['  | a | b |', '  | --- | --- |', '  | 1 | x |', '  | 2 | y |']);
  });
});

test('复制为 CSV、TSV、HTML、LaTeX', async ({ ob, page }) => {
  await ob.open('| 名称 | 值 |\n| --- | --: |\n| a,b | **1** |\n');
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  await ob.tableMenu(0, '复制为…', 'CSV');
  expect(await clip()).toBe('名称,值\n"a,b",1');
  await ob.tableMenu(0, '复制为…', 'LaTeX');
  expect(await clip()).toContain('\\begin{tabular}{lr}');
  await ob.tableMenu(0, '复制为…', 'HTML');
  const types = await page.evaluate(async () => (await navigator.clipboard.read())[0].types);
  expect(types).toEqual(expect.arrayContaining(['text/html', 'text/plain']));
  await expect(ob.notices.last()).toHaveText('已复制为 HTML');
});

test.describe('实时预览里的光标', () => {
  const MD = '| A | B | C | D |\n| --- | --- | --- | --- |\n| a | b | < | d |\n| e | ^ | ^ | h |\n| i | j | k | l |\n';
  /** 假装 Obsidian 按了 key 之后把光标移到了 to。 */
  const press = async (ob: Obsidian, key: string, from: string, to: [number, number]) => {
    await ob.cursorAt(from);
    await ob.page.evaluate(([k, line, col]) => {
      const { editor } = window.ob.app.workspace.views[0];
      document.querySelector('table td')!.dispatchEvent(new KeyboardEvent('keydown', { key: k as string, bubbles: true }));
      const text = editor.getLine(line as number);
      let at = 0;
      for (let i = 0; i <= (col as number); i++) at = text.indexOf('|', at) + 1;
      editor.setCursor({ line: line as number, ch: at + 1 });
    }, [key, ...to] as const);
    await ob.settle();
    return ob.page.evaluate(() => { const { editor } = window.ob.app.workspace.views[0]; const c = editor.getCursor(); return editor.getLine(c.line).slice(c.ch, c.ch + 1); });
  };

  test('不会停在被合并盖住的格子里', async ({ ob }) => {
    await ob.open(MD, { views: ['source'] });
    await expect(ob.table()).toHaveClass(/tt-merged/);
    expect(await press(ob, 'Tab', 'b |', [2, 2]), '往右：跳过合并区域').toBe('d');
    expect(await press(ob, 'ArrowLeft', 'd |', [2, 2]), '往左：进到合并后的格子').toBe('b');
    expect(await press(ob, 'ArrowDown', 'b |', [3, 1]), '往下：到合并区域下面').toBe('j');
    expect(await press(ob, 'ArrowUp', 'k |', [3, 2]), '从下面往上').toBe('b');
  });

  test('没有合并的表格不解析笔记', async ({ ob, page }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.cell([1, 1]).click();
    const reads = await page.evaluate(() => {
      const { editor } = window.ob.app.workspace.views[0];
      let n = 0;
      const real = editor.getValue.bind(editor);
      editor.getValue = () => { n++; return real(); };
      for (let i = 0; i < 20; i++) document.querySelector('table td')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      return n;
    });
    expect(reads).toBe(0);
  });
});
