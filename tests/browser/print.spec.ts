import { SALES, expect, test } from './ob.ts';

test('导出 PDF：样式当场加好；列宽按纸张缩放；冻结展开', async ({ ob, page }) => {
  await ob.open(SALES);
  await ob.tableMenu(0, '冻结标题行');
  await ob.dragBorder(1, 700);
  await ob.color([1, 1], /^单元格/, 'red');
  await ob.tableMenu(1, '样式…', '仅上下线');
  // 打印时整篇笔记在页面外渲染；返回之前样式就要在
  const ready = await page.evaluate(async () => { const root = await window.ob.print(); return Array.from(root.querySelectorAll('table'), (t) => t.className); });
  expect(ready[0]).toMatch(/tt-sized.*tt-frz-row|tt-frz-row.*tt-sized/);
  expect(ready[1]).toMatch(/tt-st-hlines/);
  await page.addStyleTag({ content: '@media print { .workspace, .notice-container { display: none } .print { width: 640px } }' });
  await page.emulateMedia({ media: 'print' });
  await ob.settle();
  const table = page.locator('.print table').first();
  const box = await ob.box(table);
  expect(box.width).toBeLessThanOrEqual(640);
  const widths = await table.evaluate((t: HTMLTableElement) => Array.from(t.rows[0].cells, (c) => c.getBoundingClientRect().width));
  expect(widths[1]).toBeGreaterThan(widths[0] * 4);
  expect(await ob.style(table.locator('th').first(), 'position')).toBe('static');
  expect(await ob.style(table.locator('td').nth(1), 'print-color-adjust')).toBe('exact');
  expect(await page.locator('.print .el-table').first().evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
});
