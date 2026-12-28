import { SALES, expect, test } from './ob.ts';

const RED = 'red';

test('列、行、单元格的颜色相交时，最后设置的生效；「无颜色」盖住下面的颜色', async ({ ob }) => {
  await ob.open(SALES);
  await ob.color([1, 1], /^第 2 列/, 'blue');
  expect(await ob.columnBg(1)).toEqual(['blue', 'blue', 'blue', 'blue', 'blue']);
  await ob.color([2, 1], /^第 2 行/, RED);
  expect(await ob.bg([2, 1])).toBe(RED);
  await ob.color([3, 1], /^第 2 列/, 'green');
  expect(await ob.bg([2, 1])).toBe('green');
  await ob.cell([2, 1]).click();
  await ob.tableMenu(0, '背景色…', /^单元格/);
  await ob.page.locator('.tt-pop-item', { hasText: '无颜色' }).click();
  await ob.settle();
  expect(await ob.bg([2, 1])).toBe(null);
  expect(await ob.bg([2, 0])).toBe(RED);
});

test('颜色跟着行走：插入行、改字、剪切后撤销', async ({ ob }) => {
  await ob.open(SALES, { views: ['preview', 'source'] });
  await ob.color([2, 0], /^第 2 行/, RED);
  await ob.type('| 华北 |', '| 新行 | 1 | 2 | 3 |\n| 华北 |');
  expect([await ob.bg([2, 0]), await ob.bg([3, 0])]).toEqual([null, RED]);
  await ob.type('| 华东 | 200', '| 华东区 | 201');
  expect(await ob.bg([3, 0])).toBe(RED);
  await ob.type('| 华东区 | 201 | 150 | 175 |\n', '');
  expect(await ob.columnBg(0)).toEqual([null, null, null, null, null]);
  await ob.type('| 华南 |', '| 华东区 | 201 | 150 | 175 |\n| 华南 |');
  expect(await ob.bg([3, 0]), '粘贴回来，颜色也回来').toBe(RED);
  expect(await ob.bg([3, 0], 0, 1), '实时预览里也一样').toBe(RED);
});

test.describe('调色板', () => {
  test('鼠标指到颜色上，表格先显示出来，移开恢复，不留记录', async ({ ob, page }) => {
    await ob.open(SALES);
    await ob.cell([1, 1]).click();
    await ob.tableMenu(0, '背景色…', /^第 2 列/);
    await page.locator('.tt-pop-item[data-color="purple"]').hover();
    expect(await ob.columnBg(1)).toEqual(new Array(5).fill('purple'));
    await page.locator('.tt-pop-title').hover();
    expect(await ob.columnBg(1)).toEqual(new Array(5).fill(null));
    await page.locator('.tt-pop-item[data-color="purple"]').hover();
    await page.keyboard.press('Escape');
    await ob.settle(200);
    expect(await ob.columnBg(1)).toEqual(new Array(5).fill(null));
    expect(await ob.entries()).toEqual([]);
  });

  test('输入色值：预览、应用、记到最近使用；格式不对时提示', async ({ ob, page }) => {
    await ob.open(SALES);
    await ob.cell([1, 1]).click();
    await ob.tableMenu(0, '背景色…', /^单元格/);
    const input = page.locator('.tt-pop-hex');
    await input.fill('#zz');
    await input.press('Enter');
    await expect(input).toHaveClass(/is-invalid/);
    await expect(ob.notices.last()).toHaveText(/#FFCC00/);
    await input.fill('ffe08a');
    expect(await ob.bg([1, 1]), '边输入边预览').toBe('#ffe08a');
    await input.press('Enter');
    await ob.settle();
    expect(await ob.style(ob.cell([1, 1]), 'background-image')).toContain('rgb(255, 224, 138)');
    expect((await ob.data()).recentColors).toEqual(['#ffe08a']);
    await ob.cell([2, 2]).click();
    await ob.tableMenu(0, '背景色…', /^单元格/);
    await page.locator('.tt-recent').click();
    await ob.settle();
    expect(await ob.bg([2, 2])).toBe('#ffe08a');
  });

  test('手机上点输入框会弹出键盘、窗口变矮：调色板不能因此关掉', async ({ ob, page }) => {
    await ob.open(SALES);
    await ob.cell([1, 1]).click();
    await ob.tableMenu(0, '背景色…', /^单元格/);
    await page.locator('.tt-pop-hex').focus();
    await page.setViewportSize({ width: 1100, height: 430 });
    await ob.settle();
    await expect(page.locator('.tt-color-pop')).toBeVisible();
    expect((await ob.box(page.locator('.tt-color-pop'))).bottom).toBeLessThanOrEqual(426);
    await page.locator('.tt-pop-title').click();
    await page.locator('.tt-pop-hex').blur();
    await page.setViewportSize({ width: 1100, height: 700 });
    await ob.settle();
    await expect(page.locator('.tt-color-pop')).toBeHidden();
  });

  test('系统的颜色选择器：选择时预览，确定后应用', async ({ ob, page }) => {
    await ob.open(SALES);
    await ob.cell([1, 1]).click();
    await ob.tableMenu(0, '背景色…', /^单元格/);
    await page.locator('.tt-pop-well').evaluate((el: HTMLInputElement) => { el.value = '#204060'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(await ob.bg([1, 1])).toBe('#204060');
    await expect(page.locator('.tt-pop-hex')).toHaveValue('#204060');
    await page.locator('.tt-pop-well').evaluate((el) => el.dispatchEvent(new Event('change', { bubbles: true })));
    await ob.settle();
    expect((await ob.entries())[0].cellColors[0].v).toBe('#204060');
  });

  test('自选颜色上的文字总是看得清，明暗主题都一样', async ({ ob }) => {
    const cellColors = [['华北|120|80|95', 1, '#fff3bf'], ['华东|200|150|175', 2, '#1f2a44']].map(([k, i, v], s) => ({ k, i, c: '地区', ci: 0, v, s }));
    await ob.open(SALES, { dark: true, data: { tables: { 'note.md': [{ sig: '地区|一月|二月|三月', occ: 0, dups: 1, ord: 0, names: ['地区', '一月', '二月', '三月'], cellColors }] } } });
    expect(await ob.bg([1, 0])).toBe('#fff3bf');
    expect(await ob.style(ob.cell([1, 0]), 'color')).toBe('rgb(0, 0, 0)');
    expect(await ob.style(ob.cell([2, 0]), 'color')).toBe('rgb(255, 255, 255)');
    expect(await ob.style(ob.cell([3, 0]), 'color')).toBe('rgb(218, 218, 218)');
  });

  test('键盘：用命令打开后焦点在第一个颜色，方向键移动，回车应用，焦点还回编辑器', async ({ ob, page }) => {
    await ob.open(SALES, { views: ['source'] });
    await page.locator('.cm-content').first().focus();
    await ob.cursorAt('200');
    await page.keyboard.press('F2'); // 任意按键：表示正在用键盘
    await ob.run('color-cell-at-cursor');
    await expect(page.locator('.tt-pop-item[data-color="gray"]')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.tt-pop-item[data-color="red"]')).toBeFocused();
    expect(await ob.bg([2, 1]), '移到哪个就预览哪个').toBe('red');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.tt-pop-item', { hasText: '无颜色' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await ob.settle();
    expect(await ob.bg([2, 1])).toBe('gray');
    await expect(page.locator('.tt-color-pop')).toBeHidden();
    expect(await page.evaluate(() => document.activeElement?.className)).toContain('cm-content');
  });

  test('不会伸出窗口', async ({ ob, page }) => {
    await ob.open(SALES);
    await page.setViewportSize({ width: 620, height: 420 });
    await ob.cell([3, 3]).click();
    await ob.tableMenu(0, '背景色…', /^单元格/);
    const b = await ob.box(page.locator('.tt-color-pop'));
    expect(b.x).toBeGreaterThanOrEqual(4);
    expect(b.y).toBeGreaterThanOrEqual(4);
    expect(b.right).toBeLessThanOrEqual(616);
    expect(b.bottom).toBeLessThanOrEqual(416);
  });
});

test.describe('吸管', () => {
  const open = async (ob: import('./ob.ts').Obsidian) => {
    await ob.cell([1, 1]).click();
    await ob.tableMenu(0, '背景色…', /^单元格/);
    await ob.page.locator('.tt-pop-item', { hasText: '吸管取色' }).click();
    await ob.settle();
  };
  /** 假装系统取色器返回 result（字符串），或以 result 为名字的错误失败。 */
  const system = (result: string) => (p: import('@playwright/test').Page) => p.evaluate((r) => {
    (window as any).EyeDropper = class { async open() { (window as any).active = navigator.userActivation.isActive; if (r.startsWith('#')) return { sRGBHex: r }; throw new DOMException('', r); } };
  }, result);

  test('桌面版用系统的取色器，在点击事件里直接打开', async ({ ob, page }) => {
    await ob.open(SALES, { before: system('#12AB9F') });
    await open(ob);
    expect(await ob.bg([1, 1])).toBe('#12ab9f');
    expect(await page.evaluate(() => (window as any).active)).toBe(true);
    await expect(page.locator('.tt-eyedropper')).toHaveCount(0);
    expect((await ob.data()).recentColors).toEqual(['#12ab9f']);
  });

  test('按 Esc 取消：什么都不变', async ({ ob, page }) => {
    await ob.open(SALES, { before: system('AbortError') });
    await open(ob);
    expect(await ob.entries()).toEqual([]);
    await expect(page.locator('.tt-eyedropper')).toHaveCount(0);
  });

  test('系统取色器用不了时，在窗口里取色：单击取色，图片取像素', async ({ ob, page }) => {
    await ob.open(SALES, { before: system('NotAllowedError') });
    await page.evaluate(() => {
      const c = document.body.createEl('canvas', { attr: { width: 20, height: 20 } }) as HTMLCanvasElement;
      const g = c.getContext('2d')!; g.fillStyle = '#336699'; g.fillRect(0, 0, 20, 20);
      c.style.cssText = 'position:fixed;left:900px;top:700px;width:60px;height:60px;z-index:1';
    });
    await open(ob);
    await expect(page.locator('.tt-ed-hint')).toHaveText('单击取色 · Esc 取消');
    await page.mouse.move(930, 730, { steps: 3 });
    await ob.settle();
    await expect(page.locator('.tt-ed-hex')).toHaveText('#336699');
    await page.mouse.click(930, 730);
    await ob.settle();
    expect(await ob.bg([1, 1])).toBe('#336699');
    await expect(page.locator('.tt-eyedropper')).toHaveCount(0);
    await open(ob);
    await page.keyboard.press('Escape');
    await expect(page.locator('.tt-eyedropper')).toHaveCount(0);
  });

  test('手机上：按住移动瞄准，松手取色', async ({ ob, page }) => {
    await ob.open(SALES, { before: (p) => p.evaluate(() => { Object.assign(window.ob.platform, { isMobile: true, isDesktop: false, isDesktopApp: false }); }) });
    await open(ob);
    await expect(page.locator('.tt-ed-hint')).toHaveText('按住移动瞄准，松手取色');
    await page.evaluate(() => {
      const el = document.querySelector('.tt-eyedropper')!;
      const send = (type: string, x: number, y: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'touch', button: 0 }));
      const h = document.querySelector('th')!.getBoundingClientRect();
      send('pointerdown', 5, 5);
      send('pointermove', h.left + 4, h.top + 4);
      send('pointerup', h.left + 4, h.top + 4);
    });
    await ob.settle();
    expect(await ob.bg([1, 1]), '标题行的底色').toBe('#f6f6f6');
  });
});
