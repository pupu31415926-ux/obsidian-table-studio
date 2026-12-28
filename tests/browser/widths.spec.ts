import { SALES, expect, test } from './ob.ts';

test.describe('拖动列边框', () => {
  test('只改这一列，松手后保存，另一个视图里的同一张表一起变', async ({ ob }) => {
    await ob.open(SALES, { views: ['preview', 'source'] });
    const before = await ob.widths();
    await ob.dragBorder(1, 60);
    const after = await ob.widths();
    expect(after[1] - before[1]).toBe(60);
    expect([after[0], after[2], after[3]]).toEqual([before[0], before[2], before[3]]);
    expect((await ob.entries())[0].widths).toEqual(after);
    expect(await ob.widths(0, 1)).toEqual(after);
  });

  test('拖动时指示线跟着边框，显示宽度；Esc 放弃', async ({ ob, page }) => {
    await ob.open(SALES);
    await ob.dragBorder(1, 80, { release: false });
    const edge = (await ob.box(ob.cell([0, 1]))).right;
    const line = await ob.box(page.locator('.tt-resize-line'));
    expect(Math.abs(line.x + line.width / 2 - edge)).toBeLessThanOrEqual(1.5);
    await expect(page.locator('.tt-width-tip')).toHaveText(/^\d+ px$/);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await ob.settle();
    await expect(ob.table()).not.toHaveClass(/tt-sized/);
    await expect(page.locator('.tt-width-tip')).toBeHidden();
    expect(await ob.entries()).toEqual([]);
  });

  test('松手的位置总会算进去，哪怕移动和松手在同一帧里', async ({ ob, page }) => {
    await ob.open(SALES);
    const b = await ob.box(ob.cell([0, 1]));
    const width = await page.evaluate(({ x, y }) => {
      const cell = document.querySelectorAll('th')[1];
      const send = (type: string, dx: number, buttons: number) => cell.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x + dx, clientY: y, buttons, button: type === 'pointermove' ? -1 : 0, pointerType: 'mouse' }));
      const from = Math.round(cell.getBoundingClientRect().width);
      send('pointerdown', 0, 1);
      send('pointermove', 20, 1);
      send('pointermove', 47, 1);
      send('pointerup', 50, 0);
      return Math.round(cell.getBoundingClientRect().width) - from;
    }, { x: b.right, y: b.y + 5 });
    expect(width).toBe(50);
  });

  test('不会小于最小列宽；没有真的拖动就不留下记录', async ({ ob, page }) => {
    await ob.open(SALES, { data: { settings: { minWidth: 50 } } });
    await ob.dragBorder(1, 0);
    expect(await ob.entries()).toEqual([]);
    await page.waitForTimeout(450); // 避开双击
    await ob.dragBorder(1, -500);
    expect((await ob.widths())[1]).toBe(50);
  });

  test('边框上的点击不会传给编辑器', async ({ ob, page }) => {
    await ob.open(SALES, { views: ['source'] });
    await page.evaluate(() => { (window as any).got = []; for (const t of ['mousedown', 'mouseup', 'click']) document.querySelector('.cm-content')!.addEventListener(t, () => (window as any).got.push(t)); });
    await ob.dragBorder(1, 30);
    expect(await page.evaluate(() => (window as any).got)).toEqual([]);
    await page.waitForTimeout(450);
    await ob.cell([2, 1]).click();
    expect(await page.evaluate(() => (window as any).got)).toEqual(['mousedown', 'mouseup', 'click']);
  });

  test('合并过的标题格里面的列边框也能拖', async ({ ob, page }) => {
    await ob.open('| A | < | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n');
    const inner = await ob.box(ob.cell([1, 0]));
    const head = await ob.box(ob.cell([0, 0]));
    await page.mouse.move(inner.right, head.y + 5);
    await page.mouse.down();
    await page.mouse.move(inner.right + 40, head.y + 5, { steps: 4 });
    await page.mouse.up();
    await ob.settle();
    expect(Math.round((await ob.box(ob.cell([1, 0]))).width - inner.width)).toBe(40);
  });

  test('从右往左排的表格：往左拖变宽', async ({ ob, page }) => {
    await ob.open(SALES, { css: '.markdown-rendered { direction: rtl; }' });
    const b = await ob.box(ob.cell([0, 1]));
    await page.mouse.move(b.x, b.y + 8);
    await page.mouse.down();
    await page.mouse.move(b.x - 45, b.y + 8, { steps: 4 });
    await page.mouse.up();
    await ob.settle();
    expect(Math.round((await ob.box(ob.cell([0, 1]))).width - b.width)).toBe(45);
  });
});

test.describe('适应内容、平均分配、恢复', () => {
  const LONG = `| 名称 | 说明 |\n| --- | --- |\n| a | ${'很长的说明文字'.repeat(3)} |\n| b | 短 |\n`;

  test('双击边框适应内容；按住 Shift 所有列一起', async ({ ob, page }) => {
    await ob.open(LONG);
    await ob.dragBorder(1, -200);
    await page.waitForTimeout(450);
    const b = await ob.box(ob.cell([0, 1]));
    await page.mouse.dblclick(b.right, b.y + 5);
    await ob.settle(120);
    const [, w] = await ob.widths();
    expect(w).toBeGreaterThan(300);
    expect((await ob.box(ob.cell([1, 1]))).height).toBeLessThan(45); // 一行放得下
    await page.waitForTimeout(650);
    const c = await ob.box(ob.cell([0, 0]));
    await page.keyboard.down('Shift');
    await page.mouse.dblclick(c.right, c.y + 5);
    await page.keyboard.up('Shift');
    await ob.settle(120);
    expect((await ob.widths())[1]).toBe(w);
    expect((await ob.widths())[0]).toBeLessThan(90);
  });

  test('平均分配铺满宽度；恢复后不留下记录', async ({ ob }) => {
    await ob.open(SALES);
    await ob.tableMenu(0, '平均分配列宽');
    const w = await ob.widths();
    expect(Math.max(...w) - Math.min(...w)).toBeLessThanOrEqual(1);
    expect(w.reduce((a, x) => a + x)).toBeGreaterThan(690);
    await ob.tableMenu(0, '恢复默认列宽');
    await expect(ob.table()).not.toHaveClass(/tt-sized/);
    expect(await ob.entries()).toEqual([]);
  });

  test('右键列边框：这一列的操作', async ({ ob, page }) => {
    await ob.open(SALES);
    const b = await ob.box(ob.cell([0, 1]));
    await page.mouse.click(b.right, b.y + 5, { button: 'right' });
    expect(await ob.menuTitles()).toEqual(['此列：适应内容宽度', '此列：自动换行', '此列：背景色…', '此列：数据条与色阶…', '按此列升序排列', '按此列降序排列', '所有列：适应内容宽度', '平均分配列宽（铺满宽度）']);
    await ob.choose('按此列升序排列');
    expect((await ob.text()).split('\n').slice(4, 8).map((l) => l.split('|')[1].trim())).toEqual(['西南', '华南', '华北', '华东']);
  });
});

test('不换行的列截断成省略号，和有多少列无关', async ({ ob, page }) => {
  const n = 40;
  const row = (f: (i: number) => string) => `| ${Array.from({ length: n }, (_, i) => f(i)).join(' | ')} |`;
  await ob.open([row((i) => `c${i}`), row(() => '---'), row(() => 'a rather long value')].join('\n'), { data: { settings: { defaultWidth: 60 } } });
  await ob.tableMenu(0, '自动换行…');
  await ob.menuItem(/^第 36 列/).click();
  await ob.settle();
  expect(await ob.cell([1, 35]).getAttribute('data-tt-nw')).toBe('');
  expect(await ob.style(ob.cell([1, 35]), 'white-space')).toBe('nowrap');
  expect(await ob.style(ob.cell([1, 35]), 'text-overflow')).toBe('ellipsis');
  expect(await ob.style(ob.cell([1, 34]), 'white-space')).toBe('normal');
  await page.locator('.notice').first().waitFor();
});

test('编辑被截断的格子：内容浮起，行高不变', async ({ ob }) => {
  await ob.open('| a | b |\n| --- | --- |\n| 1 | a fairly long description that does not fit |\n', { views: ['source'] });
  await ob.dragBorder(1, -150);
  await ob.tableMenu(0, '自动换行…', /^第 2 列/);
  const row = ob.table().locator('tr').nth(1);
  const before = (await ob.box(row)).height;
  const cell = ob.cell([1, 1]).locator('.table-cell-wrapper');
  await cell.evaluate((el) => { el.setAttribute('contenteditable', 'true'); el.focus(); });
  expect(await ob.style(cell, 'position')).toBe('absolute');
  expect((await ob.box(row)).height).toBeCloseTo(before, 0);
});

test.describe('触屏', () => {
  test.use({ hasTouch: true });

  test('点一下表格出现 ⋯ 按钮和列宽把手，拖把手改列宽，点别处收起', async ({ ob, page }) => {
    await ob.open(SALES, { before: (p) => p.evaluate(() => { Object.assign(window.ob.platform, { isMobile: true, isDesktop: false, isDesktopApp: false }); document.body.classList.add('is-mobile'); }) });
    await ob.cell([2, 2]).tap();
    await expect(page.locator('.tt-table-btn')).toBeVisible();
    expect(await page.locator('.tt-grip').count()).toBe(4);
    const grip = page.locator('.tt-grip').nth(1);
    await expect(grip).toHaveAttribute('aria-label', '调整第 2 列的宽度');
    const before = await ob.widths();
    const g = await ob.box(grip);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: g.y + 16 }] });
    await touch('touchStart', g.x + 16);
    for (const dx of [10, 25, 40]) await touch('touchMove', g.x + 16 + dx);
    await touch('touchEnd', 0);
    await ob.settle();
    const after = await ob.widths();
    expect(after[1] - before[1]).toBe(40);
    // 把手跟到新的位置
    expect(Math.abs((await ob.box(grip)).x - g.x - 40)).toBeLessThanOrEqual(1);
    await page.locator('h2').tap();
    await expect(page.locator('.tt-table-btn')).toBeHidden();
    await expect(page.locator('.tt-grips')).toBeHidden();
  });
});
