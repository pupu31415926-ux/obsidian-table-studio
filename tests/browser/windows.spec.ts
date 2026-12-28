import { SALES, expect, test } from './ob.ts';

test('弹出窗口里一样能用，菜单出现在那个窗口里；关掉之后不留下任何引用', async ({ ob, page, context }) => {
  await ob.open(SALES, { views: ['source'] });
  const opened = context.waitForEvent('page');
  await page.evaluate(() => { const win = window.ob.popout(); (window as any).pop = win; window.ob.open('note.md', 'source', win); });
  const pop = await opened;
  await ob.settle(120);
  const table = pop.locator('table').first();
  await expect(table).toHaveClass(/tt-managed/);
  await pop.locator('tr').nth(1).locator('td').nth(1).click();
  await table.hover({ position: { x: 14, y: 8 } });
  await pop.locator('.tt-table-btn.is-visible').click();
  await expect(pop.locator('.menu')).toBeVisible();
  await expect(page.locator('.menu')).toHaveCount(0);
  await pop.locator('.menu-item', { hasText: '样式…' }).click();
  await pop.locator('.menu-item', { hasText: '三线表' }).click();
  await ob.settle();
  await expect(table).toHaveClass(/tt-st-three/);
  await expect(ob.table(), '主窗口里的同一张表也变了').toHaveClass(/tt-st-three/);

  const left = await page.evaluate(async () => {
    const win = (window as any).pop as Window;
    const doc = win.document;
    window.ob.closePopout(win);
    await new Promise((r) => setTimeout(r, 100));
    const p = window.ob.plugin as any;
    const inside = (n: Node | null | undefined) => !!n && n.ownerDocument === doc;
    return {
      scopes: p.windows.size,
      watched: Array.from(p.tracker.watched.keys() as Iterable<Node>).filter(inside).length,
      queues: p.tracker.queues.size,
      frames: p.placement.frameIds.size + p.placement.pending.size,
      current: inside(p.current.at?.table),
      button: inside(p.tableButton.table),
      hovered: inside(p.resizer.hovered?.el),
      lastEdited: !!p.resolver.lastEdited && inside(p.resolver.lastEdited.containerEl),
      children: Array.from(p.children as Iterable<{ win?: Window }>).filter((c) => c.win === win).length,
    };
  });
  expect(left).toEqual({ scopes: 1, watched: 0, queues: 0, frames: 0, current: false, button: false, hovered: false, lastEdited: false, children: 0 });
  // 主窗口照常工作
  await ob.tableMenu(0, '样式…', '斑马纹');
  await expect(ob.table()).toHaveClass(/tt-st-zebra/);
});

test('关闭弹出窗口时，吸管和拖动一起结束', async ({ ob, page, context }) => {
  await ob.open(SALES, { before: (p) => p.evaluate(() => { window.ob.platform.isDesktopApp = false; }) });
  const opened = context.waitForEvent('page');
  await page.evaluate(() => { const win = window.ob.popout(); (window as any).pop = win; window.ob.open('note.md', 'preview', win); });
  const pop = await opened;
  await ob.settle(120);
  const cell = pop.locator('td').first();
  await cell.click();
  await pop.locator('table').first().hover({ position: { x: 14, y: 8 } });
  await pop.locator('.tt-table-btn.is-visible').click();
  await pop.locator('.menu-item', { hasText: '背景色…' }).click();
  await pop.locator('.menu-item', { hasText: /^单元格/ }).click();
  await pop.locator('.tt-pop-item', { hasText: '吸管取色' }).click();
  await expect(pop.locator('.tt-eyedropper')).toHaveCount(1);
  await page.evaluate(() => window.ob.closePopout((window as any).pop));
  await ob.settle(100);
  expect(await ob.entries()).toEqual([]);
});

test('切换笔记几十次，不会一直监视旧表格', async ({ ob, page }) => {
  const many = Array.from({ length: 12 }, (_, i) => `| t${i} | b |\n| --- | --- |\n| 1 | 2 |\n`).join('\n');
  await ob.open(many);
  const n = await page.evaluate(async (md) => {
    for (let i = 0; i < 40; i++) {
      window.ob.note('note.md', md.replace(/t(\d+)/g, `v${i}_$1`));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    return (window.ob.plugin as any).tracker.watched.size;
  }, many);
  expect(n).toBeLessThanOrEqual(64 + 12);
});
