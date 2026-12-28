import { SALES, expect, test, type Obsidian } from './ob.ts';

const row = (ob: Obsidian, name: string) => ob.page.locator('.modal .setting-item').filter({ has: ob.page.getByText(name, { exact: true }) });
const show = (ob: Obsidian) => ob.page.evaluate(() => { window.ob.settings(); });

test('改设置马上生效，两种视图都变', async ({ ob, page }) => {
  await ob.open(SALES, { views: ['preview', 'source'] });
  await show(ob);
  await row(ob, '表格样式').locator('select').selectOption('three');
  await row(ob, '标题行高亮').locator('input').uncheck();
  await ob.settle();
  for (const view of [0, 1]) { await expect(ob.table(0, view)).toHaveClass(/tt-st-three/); await expect(ob.table(0, view)).not.toHaveClass(/tt-hrow/); }
  await row(ob, '在实时预览中启用').locator('input').uncheck();
  await ob.settle();
  await expect(ob.table(0, 1)).not.toHaveClass(/tt-/);
  await expect(ob.table(0, 0)).toHaveClass(/tt-managed/);
  await page.waitForTimeout(450);
  expect(JSON.parse((await page.evaluate(() => window.ob.disk.json))!).settings).toMatchObject({ style: 'three', headerRow: false, enableLivePreview: false });
});

test('数字超出范围不生效，离开输入框时换回正在用的值', async ({ ob }) => {
  await ob.open(SALES);
  await show(ob);
  const input = row(ob, '最小列宽（px）').locator('input');
  await input.fill('5');
  await input.blur();
  await expect(input).toHaveValue('48');
  await input.fill('90');
  await input.blur();
  expect((await ob.data()).settings.minWidth).toBe(90);
});

test('切换语言：设置页、按钮、菜单一起变', async ({ ob, page }) => {
  await ob.open(SALES);
  await ob.table().hover();
  await expect(page.locator('.tt-table-btn')).toHaveAttribute('aria-label', '表格菜单');
  await show(ob);
  await row(ob, '界面语言').locator('select').selectOption('ja');
  await expect(page.locator('.modal .setting-item-name').first()).not.toHaveText('界面语言');
  await page.locator('.modal').evaluate((el) => el.remove());
  await ob.tableMenu(0);
  expect((await ob.menuTitles())[0]).toMatch(/[ぁ-んァ-ン]/);
});

test('失效的设置：点了才检查，查到才清理，可以撤销', async ({ ob, page }) => {
  const e = (names: string[], ord = 0) => ({ sig: names.join('|'), occ: 0, dups: 1, ord, names, style: 'three' });
  await ob.open(SALES, { data: { tables: { 'note.md': [e(['地区', '一月', '二月', '三月']), e(['完全', '不同'], 7), e(['项目', '改名前'], 1)], '已删除.md': [e(['a', 'b'])] } } });
  await page.evaluate(() => {
    const w = window as any;
    w.reads = 0;
    const { vault } = window.ob.app;
    const real = vault.cachedRead.bind(vault);
    vault.cachedRead = (f) => { w.reads++; return real(f); };
  });
  await show(ob);
  await ob.settle();
  expect(await page.evaluate(() => (window as any).reads), '打开设置页不读取笔记').toBe(0);
  const item = row(ob, '失效的表格设置');
  await item.locator('button', { hasText: '检查' }).click();
  await expect(item).toContainText('有 2 条设置记录找不到对应的表格');
  await item.locator('button', { hasText: '清理' }).click();
  await expect(item).toContainText('所有设置记录都有对应的表格');
  await ob.settle();
  // 只改过一个标题的那张不算失效：它还认得回来
  expect((await ob.entries()).map((x) => x.names[0])).toEqual(['地区', '项目']);
  await ob.run('undo-table-settings');
  expect(Object.values((await ob.data()).tables).flat()).toHaveLength(4);
});

test('清除所有表格的调整', async ({ ob }) => {
  await ob.open(SALES);
  await ob.tableMenu(0, '样式…', '三线表');
  await show(ob);
  await expect(row(ob, '清除所有表格的调整')).toContainText('1 个');
  await row(ob, '清除所有表格的调整').locator('button').click();
  await ob.settle();
  await expect(ob.table()).not.toHaveClass(/tt-st-/);
  await expect(row(ob, '清除所有表格的调整')).toContainText('0 个');
});

test('Obsidian 1.13 起的声明式设置：和自己画的设置页完全对应', async ({ ob, page }) => {
  await ob.open(SALES);
  const { defs, shown, bad } = await page.evaluate(() => {
    const plugin = window.ob.plugin as any;
    const tab = plugin.settingTab;
    const flat = tab.getSettingDefinitions().flatMap((d: any) => (d.type === 'group' ? [{ name: d.heading }, ...d.items] : [d]));
    const wrong: string[] = [];
    for (const { control } of flat) {
      if (!control) continue;
      const v = tab.getControlValue(control.key);
      const type = { toggle: 'boolean', dropdown: 'string', number: 'number', slider: 'number' }[control.type as string];
      if (typeof v !== type) wrong.push(control.key);
      if (control.type === 'dropdown' && !(v in control.options)) wrong.push(control.key);
      if ('min' in control && (v < control.min || v > control.max)) wrong.push(control.key);
    }
    const el = window.ob.settings();
    return { defs: flat.map((d: any) => d.name), shown: Array.from(el.querySelectorAll('.setting-item-name'), (x) => x.textContent), bad: wrong };
  });
  expect(bad).toEqual([]);
  expect(defs).toEqual(shown);
  await page.evaluate(() => (window.ob.plugin as any).settingTab.setControlValue('style', 'zebra'));
  await ob.settle();
  await expect(ob.table()).toHaveClass(/tt-st-zebra/);
});
