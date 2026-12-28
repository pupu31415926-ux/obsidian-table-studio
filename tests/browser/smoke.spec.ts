import { SALES, expect, test } from './ob.ts';

test('starts, styles tables in both views, and leaves nothing behind when disabled', async ({ ob, page }) => {
  await ob.open(SALES, { views: ['preview', 'source'] });
  for (const view of [0, 1]) await expect(ob.table(0, view)).toHaveClass(/tt-managed tt-hrow/);
  await ob.tableMenu(0, '样式…', '三线表');
  await expect(ob.table(0, 1)).toHaveClass(/tt-st-three/);
  await page.evaluate(() => window.ob.stop());
  await ob.settle();
  expect(await page.evaluate(() => document.querySelectorAll('[class*="tt-"], [data-tt-bg], [style*="--tt"]').length)).toBe(0);
});
