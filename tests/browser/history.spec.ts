import { SALES, expect, test } from './ob.ts';

test('改完显示提示，点「撤销」恢复，再点「重做」回来', async ({ ob, page }) => {
  await ob.open(SALES);
  await ob.color([1, 1], /^单元格/, 'red');
  await expect(ob.notices).toHaveText('已更改背景色 · 撤销');
  await page.locator('.tt-undo-link').click();
  await ob.settle();
  expect(await ob.bg([1, 1])).toBe(null);
  expect(await ob.entries()).toEqual([]);
  await expect(ob.notices).toHaveText('已撤销 · 重做');
  await page.locator('.tt-undo-link').click();
  await ob.settle();
  expect(await ob.bg([1, 1])).toBe('red');
});

test('撤销和重做命令可以走多步；没有可撤销的时说明', async ({ ob }) => {
  await ob.open(SALES);
  await ob.tableMenu(0, '样式…', '三线表');
  await ob.tableMenu(0, '样式…', '斑马纹');
  await ob.run('undo-table-settings');
  await expect(ob.table()).toHaveClass(/tt-st-three/);
  await ob.run('undo-table-settings');
  await expect(ob.table()).not.toHaveClass(/tt-st-/);
  await ob.run('undo-table-settings');
  await expect(ob.notices.last()).toHaveText('没有可以撤销的表格设置');
  await ob.run('redo-table-settings');
  await ob.run('redo-table-settings');
  await expect(ob.table()).toHaveClass(/tt-st-zebra/);
});

test('改名后撤销，设置回到新名字的笔记上', async ({ ob, page }) => {
  await ob.open(SALES);
  await ob.tableMenu(0, '样式…', '三线表');
  await ob.tableMenu(0, '样式…', '斑马纹');
  await page.evaluate(() => window.ob.app.vault.rename('note.md', '归档/新名字.md'));
  await ob.settle();
  await ob.run('undo-table-settings');
  const { tables } = await ob.data();
  expect(Object.keys(tables)).toEqual(['归档/新名字.md']);
  expect(tables['归档/新名字.md'][0].style).toBe('three');
  await expect(ob.table(), '打开着的表格也跟着变').toHaveClass(/tt-st-three/);
});

test('排序改写了笔记之后，之前的步骤不能再撤销', async ({ ob }) => {
  await ob.open(SALES);
  await ob.color([1, 1], /^单元格/, 'red');
  await ob.tableMenu(0, '排序…', /^升序/);
  await ob.run('undo-table-settings');
  await expect(ob.notices.last()).toHaveText('没有可以撤销的表格设置');
});

test('关掉提示后仍然可以用命令撤销', async ({ ob }) => {
  await ob.open(SALES, { data: { settings: { undoToast: false } } });
  await ob.tableMenu(0, '样式…', '三线表');
  await expect(ob.notices).toHaveCount(0);
  await ob.run('undo-table-settings');
  await expect(ob.table()).not.toHaveClass(/tt-st-/);
});
