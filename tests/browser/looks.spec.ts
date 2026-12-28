import { SALES, expect, test, type Obsidian } from './ob.ts';

test.describe('样式、标题、行距', () => {
  /** 某个格子四条边上有没有线，按上右下左：1 有，0 没有。 */
  const edges = (ob: Obsidian, row: number, col: number) => ob.cell([row, col]).evaluate((c) => {
    const s = getComputedStyle(c);
    return [s.borderTopStyle, s.borderRightStyle, s.borderBottomStyle, s.borderLeftStyle].map((x) => (x === 'none' ? '0' : '1')).join('');
  });

  test('各种边框样式只画该画的线', async ({ ob }) => {
    await ob.open('| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n');
    const expected: Record<string, [string, string, string]> = { // 左上角、正中间、右下角
      '无边框': ['0000', '0000', '0000'],
      '仅外框（无内线）': ['1001', '0000', '0110'],
      '仅上下线': ['1000', '0000', '0010'],
      '仅左右线': ['0001', '0000', '0100'],
      '三线表': ['1010', '0000', '0010'],
    };
    for (const [name, want] of Object.entries(expected)) {
      await ob.tableMenu(0, '样式…', new RegExp(`^${name.replace(/[()（）]/g, '.')}$`));
      expect([await edges(ob, 0, 0), await edges(ob, 1, 1), await edges(ob, 2, 2)], name).toEqual(want);
    }
    await ob.tableMenu(0, '样式…', '极简');
    expect(await edges(ob, 1, 1)).toBe('1010');
    await ob.tableMenu(0, '样式…', '斑马纹');
    expect(await ob.style(ob.cell([2, 0]), 'background-color')).not.toBe(await ob.style(ob.cell([1, 0]), 'background-color'));
    await ob.tableMenu(0, '样式…');
    expect(await ob.checkedItems()).toEqual(['斑马纹']);
    await ob.choose('跟随设置');
    await expect(ob.table()).not.toHaveClass(/tt-st-/);
  });

  test('标题行、标题列高亮；只影响这一张表', async ({ ob }) => {
    await ob.open(SALES);
    await ob.tableMenu(0, '标题列高亮');
    expect(await ob.style(ob.cell([2, 0]), 'background-color')).toBe('rgb(246, 246, 246)');
    await expect(ob.table(1)).not.toHaveClass(/tt-hcol/);
    await ob.tableMenu(0);
    expect(await ob.checkedItems()).toEqual(['标题行高亮', '标题列高亮']);
    await ob.choose('标题行高亮');
    expect(await ob.style(ob.cell([0, 1]), 'background-color')).toBe('rgba(0, 0, 0, 0)');
  });

  test('行距只作用于调整过的表格', async ({ ob }) => {
    await ob.open(SALES);
    const plain = (await ob.box(ob.cell([1, 0], 1))).height;
    await ob.tableMenu(0, '行距…', '宽松');
    expect((await ob.box(ob.cell([1, 0]))).height).toBeGreaterThanOrEqual(44);
    expect((await ob.box(ob.cell([1, 0], 1))).height).toBe(plain);
  });

  test('斜线表头：左下 / 右上，编辑时显示原文', async ({ ob }) => {
    await ob.open('| 项目/月份 | 一月 |\n| --- | --- |\n| x | 1 |\n', { views: ['source'] });
    await ob.tableMenu(0, '斜线表头');
    const c = ob.cell([0, 0]);
    expect([await ob.style(c, 'content', '::after'), await ob.style(c, 'content', '::before'), await ob.style(c, 'font-size')]).toEqual(['"项目"', '"月份"', '0px']);
    await ob.type('项目/月份', '产品/月份');
    expect(await ob.style(c, 'content', '::after')).toBe('"产品"');
    await c.locator('.table-cell-wrapper').evaluate((el) => { el.setAttribute('contenteditable', 'true'); el.focus(); });
    expect([await ob.style(c, 'content', '::after'), await ob.style(c, 'font-size')]).toEqual(['none', '16px']);
  });

  test('没有写分隔符时，提示怎么写斜线表头', async ({ ob }) => {
    await ob.open(SALES);
    await ob.tableMenu(0, '斜线表头');
    await expect(ob.notices.filter({ hasText: '项目/月份' })).toBeVisible();
  });

  test('冻结：标题行、首列在滚动框里固定不动', async ({ ob, page }) => {
    const rows = Array.from({ length: 60 }, (_, i) => `| r${i} | ${i} |`).join('\n');
    await ob.open(`| a | b |\n| --- | --- |\n${rows}\n`);
    await ob.tableMenu(0, '冻结标题行');
    const box = page.locator('.el-table');
    await expect(box).toHaveClass(/tt-wrap-frz/);
    await box.evaluate((el) => { el.scrollTop = 500; });
    await ob.settle();
    expect((await ob.box(ob.cell([0, 0]))).y).toBeCloseTo((await ob.box(box)).y, 0);
    // ⋯ 按钮停在看得见的地方
    await ob.tableMenu(0, '冻结首列');
    await expect(ob.table()).toHaveClass(/tt-frz-row.*tt-frz-col|tt-frz-col.*tt-frz-row/);
  });
});

test.describe('对齐', () => {
  const align = (ob: Obsidian, row: number, col: number) => ob.style(ob.cell([row, col]), 'text-align');

  test('列和整张表写进 Markdown；行和单元格存在设置里，最后设置的生效', async ({ ob }) => {
    await ob.open(SALES);
    await ob.cell([1, 1]).click();
    await ob.tableMenu(0, '文字对齐…', /^第 2 列.*居中/);
    expect((await ob.text()).split('\n')[3]).toBe('| --- | :---: | --- | --- |');
    expect(await align(ob, 3, 1)).toBe('center');
    await ob.cell([2, 1]).click();
    await ob.tableMenu(0, '文字对齐…', /^第 2 行.*靠右/);
    expect([await align(ob, 2, 1), await align(ob, 2, 3), await align(ob, 3, 1)]).toEqual(['right', 'right', 'center']);
    await ob.tableMenu(0, '文字对齐…', /^第 2 行.*清除对齐/);
    expect(await align(ob, 2, 1)).toBe('center');
    await ob.tableMenu(0, '文字对齐…', /^单元格.*靠右/);
    await ob.tableMenu(0, '文字对齐…', /^整个表格.*靠左/);
    expect((await ob.text()).split('\n')[3]).toBe('| :--- | :--- | :--- | :--- |');
    expect(await align(ob, 2, 1)).toBe('left');
  });

  test('撤销列对齐时，Markdown 里的对齐也恢复；重做也一样', async ({ ob }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.cell([1, 1]).click();
    await ob.tableMenu(0, '文字对齐…', /^第 2 列.*居中/);
    expect((await ob.text()).split('\n')[3]).toBe('| --- | :---: | --- | --- |');
    await ob.run('undo-table-settings');
    await ob.settle(120);
    expect(await ob.text()).toBe(SALES);
    await ob.run('redo-table-settings');
    await ob.settle(120);
    expect((await ob.text()).split('\n')[3]).toBe('| --- | :---: | --- | --- |');
  });

  test('在别处改了 Markdown 的对齐，以 Markdown 为准', async ({ ob }) => {
    await ob.open(SALES);
    await ob.cell([1, 1]).click();
    await ob.tableMenu(0, '文字对齐…', /^第 2 列.*居中/);
    await ob.write((await ob.text()).replace(':---:', '---:'));
    expect(await align(ob, 1, 1)).toBe('right');
  });
});

test.describe('数据条和色阶', () => {
  test('只列出数字列；数据条长短按数值，改了数字跟着变，再点一次取消', async ({ ob }) => {
    await ob.open(SALES, { views: ['preview', 'source'] });
    await ob.tableMenu(0, '数据条与色阶…');
    expect((await ob.menuTitles()).every((s) => !s.includes('地区'))).toBe(true);
    await ob.choose(/一月.*数据条/);
    const bar = (row: number, view = 0) => ob.cell([row, 1], 0, view).evaluate((c) => c.style.getPropertyValue('--tt-v1'));
    expect([await bar(1), await bar(2), await bar(4)]).toEqual(['60.0%', '100.0%', '15.0%']);
    expect(await ob.style(ob.cell([1, 1]), 'background-image')).toContain('60%');
    await ob.type('| 华东 | 200', '| 华东 | 400');
    expect([await bar(1, 1), await bar(2, 1)], '实时预览里只改一格，整列重新计算').toEqual(['30.0%', '100.0%']);
    expect(await bar(1), '阅读视图').toBe('30.0%');
    await ob.tableMenu(0, '数据条与色阶…');
    expect((await ob.checkedItems())).toEqual([expect.stringContaining('数据条')]);
    await ob.choose(/一月.*数据条/);
    expect(await ob.cell([1, 1]).getAttribute('data-tt-viz')).toBe(null);
  });

  test('负数往另一边画；可以和背景色叠在一起', async ({ ob }) => {
    await ob.open('| a | 变化 |\n| --- | --- |\n| x | -25% |\n| y | 75% |\n');
    await ob.cell([1, 1]).click();
    await ob.tableMenu(0, '数据条与色阶…', '数据条');
    expect(await ob.cell([1, 1]).getAttribute('data-tt-viz')).toBe('bar-neg');
    expect(await ob.cell([1, 1]).evaluate((c) => [c.style.getPropertyValue('--tt-v0'), c.style.getPropertyValue('--tt-v1')])).toEqual(['0.0%', '25.0%']);
    await ob.color([1, 1], /^单元格/, 'yellow');
    expect((await ob.style(ob.cell([1, 1]), 'background-image')).match(/linear-gradient/g)).toHaveLength(2);
  });

  test('右键列边框设置色阶；没有数字的列没有这一项', async ({ ob, page }) => {
    await ob.open(SALES);
    const rightClick = async (col: number) => { const b = await ob.box(ob.cell([0, col])); await page.mouse.click(b.right, b.y + 6, { button: 'right' }); };
    await rightClick(0);
    expect(await ob.menuTitles()).not.toContain('此列：数据条与色阶…');
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await rightClick(2);
    await ob.choose('此列：数据条与色阶…', '色阶');
    const shades = await ob.table().evaluate((t: HTMLTableElement) => Array.from(t.rows, (r) => parseFloat(r.cells[2].style.getPropertyValue('--tt-v1'))));
    expect(shades).toEqual([NaN, 16.9, 42, 10.3, 5].map((x) => (Number.isNaN(x) ? NaN : expect.closeTo(x, 0))));
  });

  test('整张表没有数字列时，菜单里说明', async ({ ob }) => {
    await ob.open('| a | b |\n| --- | --- |\n| x | y |\n');
    await ob.tableMenu(0, '数据条与色阶…');
    expect(await ob.menuTitles()).toEqual(['这张表格里没有数字列']);
  });
});

test.describe('外观的复制和套用', () => {
  const THREE = `${SALES}\n| 地区 | 一月 | 二月 | 三月 |\n| --- | --- | --- | --- |\n| 台北 | 1 | 2 | 3 |\n`;

  test('复制到另一张表：样式、行距、冻结；列数相同时连列宽一起', async ({ ob, page }) => {
    await ob.open(THREE);
    await ob.tableMenu(0, '样式…', '三线表');
    await ob.tableMenu(0, '行距…', '宽松');
    await ob.dragBorder(0, 40);
    await page.waitForTimeout(400);
    await ob.tableMenu(1, '外观复制与套用…');
    await expect(ob.menuItem('粘贴外观到此表格')).toHaveClass(/is-disabled/);
    await page.mouse.click(5, 5);
    await ob.tableMenu(0, '外观复制与套用…', '复制此表格的外观');
    await ob.tableMenu(1, '外观复制与套用…', '粘贴外观到此表格');
    await expect(ob.table(1)).toHaveClass(/tt-st-three/);
    await expect(ob.table(1)).not.toHaveClass(/tt-sized/);
    await ob.tableMenu(2, '外观复制与套用…', '粘贴外观到此表格');
    expect(await ob.widths(2)).toEqual(await ob.widths(0));
  });

  test('一次套用到整篇笔记，可以一步撤销', async ({ ob }) => {
    await ob.open(THREE);
    await ob.tableMenu(1, '样式…', '斑马纹');
    await ob.tableMenu(0, '样式…', '仅上下线');
    await ob.tableMenu(0, '外观复制与套用…', '将此外观套用到本笔记的所有表格');
    for (const n of [0, 1, 2]) await expect(ob.table(n)).toHaveClass(/tt-st-hlines/);
    await expect(ob.notices.filter({ hasText: '已套用到 2 张表格' })).toBeVisible();
    await ob.run('undo-table-settings');
    await expect(ob.table(1)).toHaveClass(/tt-st-zebra/);
    await expect(ob.table(2)).not.toHaveClass(/tt-st-/);
  });
});
