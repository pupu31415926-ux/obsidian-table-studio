import { SALES, expect, test } from './ob.ts';

/* 性能的保证用次数来检查，不用时间：机器快慢不影响结果。 */

test('鼠标移动再快，一帧里也只处理一次', async ({ ob, page }) => {
  await ob.open(SALES);
  const n = await page.evaluate(async () => {
    const { resizer } = window.ob.plugin as any;
    let calls = 0;
    const real = resizer.hitTest.bind(resizer);
    resizer.hitTest = (...a: unknown[]) => { calls++; return real(...a); };
    const cell = document.querySelector('td')!;
    const { left, top } = cell.getBoundingClientRect();
    for (let frame = 0; frame < 5; frame++) {
      for (let k = 0; k < 40; k++) cell.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: left + k / 4, clientY: top + 4, pointerType: 'mouse' }));
      await new Promise(requestAnimationFrame);
    }
    return calls;
  });
  expect(n).toBeLessThanOrEqual(6);
});

test('排一次版太慢的大表格：拖动时只移动指示线，松手再改列宽', async ({ ob, page }) => {
  await ob.open(SALES);
  const before = await ob.widths();
  await page.evaluate(() => {
    const { widths } = window.ob.plugin as any;
    const real = widths.apply.bind(widths);
    widths.apply = (...a: unknown[]) => { real(...a); const t = performance.now(); while (performance.now() - t < 40) { /* a very long table */ } };
  });
  await ob.dragBorder(1, 90, { release: false });
  const [, during] = await ob.widths();
  expect(during).toBeLessThan(before[1] + 90);
  const line = await ob.box(page.locator('.tt-resize-line'));
  const start = (await ob.box(ob.cell([0, 1]))).x;
  expect(Math.round(line.x + line.width / 2 - start)).toBeCloseTo(before[1] + 90, -0.5);
  await expect(page.locator('.tt-width-tip')).toHaveText(`${before[1] + 90} px`);
  await page.mouse.up();
  await ob.settle();
  expect((await ob.widths())[1]).toBe(before[1] + 90);
});

test('内容和设置都没变时，重新上样式一个属性都不写', async ({ ob, page }) => {
  await ob.open(SALES);
  await ob.color([1, 1], /^第 2 列/, 'red');
  await ob.tableMenu(0, '数据条与色阶…', /二月.*色阶/);
  await ob.tableMenu(0, '平均分配列宽');
  const writes = await page.evaluate(async () => {
    const table = document.querySelector('table')!;
    let n = 0;
    const mo = new MutationObserver((r) => { n += r.length; });
    mo.observe(table, { attributes: true, subtree: true });
    (window.ob.plugin as any).tracker.process(table, true);
    await new Promise((r) => setTimeout(r, 20));
    return n;
  });
  expect(writes).toBe(0);
});

test('只刷新受影响的表格', async ({ ob, page }) => {
  await ob.open(Array.from({ length: 20 }, (_, i) => `| t${i} | b |\n| --- | --- |\n| 1 | 2 |\n`).join('\n'));
  const styled = await page.evaluate(async () => {
    const { decorator, style } = window.ob.plugin as any;
    const seen = new Set<Element>();
    const real = decorator.apply.bind(decorator);
    decorator.apply = (t: Element, ...a: unknown[]) => { seen.add(t); real(t, ...a); };
    style.set(document.querySelectorAll('table')[3], { style: 'zebra' });
    await new Promise((r) => setTimeout(r, 60));
    return seen.size;
  });
  expect(styled).toBe(1);
});
