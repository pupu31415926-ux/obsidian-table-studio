import { SALES, expect, test, type Obsidian } from './ob.ts';

const entry = (names: string[], fields: object) => ({ sig: names.join('|'), occ: 0, dups: 1, ord: 0, names, ...fields });

test.describe('认出是哪张表', () => {
  test('标题文字改了、上面多了一张表，设置还在原来的表上', async ({ ob }) => {
    await ob.open(SALES);
    await ob.tableMenu(0, '样式…', '三线表');
    await ob.write(SALES.replace('| 地区 | 一月 |', '| 区域 | 一月 |'));
    await expect(ob.table(0)).toHaveClass(/tt-st-three/);
    await ob.write(SALES.replace('# 销售', '# 销售\n\n| 新 | 表 |\n| --- | --- |\n| 1 | 2 |').replace('| 地区 | 一月 |', '| 区域 | 一月 |'));
    await expect(ob.table(0)).not.toHaveClass(/tt-st-/);
    await expect(ob.table(1)).toHaveClass(/tt-st-three/);
  });

  test('标题相同的两张表各有各的设置', async ({ ob }) => {
    const t = '| a | b |\n| --- | --- |\n| 1 | 2 |\n';
    await ob.open(`${t}\n说明\n\n${t}`);
    await ob.tableMenu(1, '样式…', '三线表');
    await expect(ob.table(0)).not.toHaveClass(/tt-st-/);
    await expect(ob.table(1)).toHaveClass(/tt-st-three/);
    await ob.write(`${t}\n说明\n\n${t}\n说明二\n\n${t}`);
    expect(await Promise.all([0, 1, 2].map((n) => ob.table(n).evaluate((e) => e.classList.contains('tt-st-three'))))).toEqual([false, true, false]);
  });

  test('标注框里的表格也能用；代码块里的不碰', async ({ ob }) => {
    await ob.open('> [!note] 标题\n> | a | b |\n> | --- | --- |\n> | 2 | x |\n> | 1 | y |\n\n```\n| 不是 | 表格 |\n| --- | --- |\n```\n');
    await ob.tableMenu(0, '样式…', '斑马纹');
    await expect(ob.table()).toHaveClass(/tt-st-zebra/);
    await ob.tableMenu(0, '排序…', /^升序/);
    expect((await ob.text()).split('\n').slice(3, 5)).toEqual(['> | 1 | y |', '> | 2 | x |']);
  });

  test('Dataview 等插件生成的表格不处理', async ({ ob, page }) => {
    await ob.open(SALES);
    await page.evaluate(() => { document.querySelector('.markdown-preview-sizer')!.insertAdjacentHTML('beforeend', '<div class="block-language-dataview"><table id="dv"><tr><td>1</td></tr></table></div>'); });
    await ob.settle();
    await expect(page.locator('#dv')).not.toHaveClass(/tt-/);
    await page.locator('#dv').hover();
    await expect(page.locator('.tt-table-btn.is-visible')).toHaveCount(0);
  });

  test('插件启用之前就打开着的笔记，不用重新打开', async ({ ob, page }) => {
    await ob.open(SALES, { data: { tables: { 'note.md': [entry(['项目', '值'], { style: 'three', ord: 1 })] } } });
    await expect(ob.table(1)).toHaveClass(/tt-st-three/);
    await page.evaluate(() => window.ob.stop());
    await expect(ob.table(1)).not.toHaveClass(/tt-/);
    await page.evaluate(() => window.ob.start());
    await expect(ob.table(1)).toHaveClass(/tt-st-three/);
  });
});

test.describe('文件变化', () => {
  const styled = { data: { tables: { 'note.md': [entry(['地区', '一月', '二月', '三月'], { style: 'three' })] } } };

  test('同步工具先删除再新建同一篇笔记，设置不丢', async ({ ob, page }) => {
    await ob.open(SALES, styled);
    await page.evaluate((md) => { const { vault } = window.ob.app; vault.delete('note.md'); vault.write('note.md', md); }, SALES);
    await ob.settle();
    expect(await ob.entries()).toHaveLength(1);
  });

  test('data.json 被别的设备更新：马上生效，不会被盖回去', async ({ ob, page }) => {
    await ob.open(SALES, styled);
    await page.evaluate(async () => {
      const { ob: o } = window;
      const d = JSON.parse(o.disk.json!);
      d.tables['note.md'][0].style = 'zebra';
      d.settings = { headerRow: false, language: 'en' };
      o.disk.json = JSON.stringify(d);
      await (o.plugin as any).onExternalSettingsChange();
    });
    await ob.settle();
    await expect(ob.table()).toHaveClass(/tt-st-zebra/);
    await expect(ob.table()).not.toHaveClass(/tt-hrow/);
    await ob.tableMenu(0);
    expect((await ob.menuTitles())[0], '语言也跟着变').toBe('Highlight header row');
  });

  test('退出时等还没存盘的设置存完', async ({ ob, page }) => {
    await ob.open(SALES);
    await ob.tableMenu(0, '样式…', '三线表');
    const saved = await page.evaluate(async () => {
      const wait: Promise<unknown>[] = [];
      window.ob.app.workspace.trigger('quit', { addPromise: (p: Promise<unknown>) => wait.push(p) });
      await Promise.all(wait);
      return JSON.parse(window.ob.disk.json!).tables['note.md'][0].style;
    });
    expect(saved).toBe('three');
  });

  test('打字不会每次都写 data.json', async ({ ob, page }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.color([2, 0], /^第 2 行/, 'red');
    await page.waitForTimeout(500);
    const before = await page.evaluate(() => window.ob.disk.writes);
    for (const s of ['a', 'b', 'c']) await ob.type('| 华东', `| 华东${s}`);
    expect(await page.evaluate(() => window.ob.disk.writes)).toBe(before);
    expect(await ob.bg([2, 0])).toBe('red');
  });
});

test('Obsidian 重置了表格的 class 或样式，插件会补上；只是选中格子不用管', async ({ ob, page }) => {
  await ob.open(SALES, { views: ['source'] });
  await ob.color([1, 1], /^单元格/, 'red');
  await page.evaluate(() => {
    const w = window as any;
    w.applied = 0;
    const { decorator } = window.ob.plugin as any;
    const real = decorator.apply.bind(decorator);
    decorator.apply = (...a: unknown[]) => { w.applied++; real(...a); };
  });
  const applied = () => page.evaluate(() => (window as any).applied);
  await ob.cell([2, 2]).evaluate((c) => { for (let i = 0; i < 10; i++) c.classList.toggle('is-selected'); });
  await ob.settle();
  expect(await applied()).toBe(0);
  await ob.table().evaluate((t: HTMLElement) => { t.className = 'table-editor'; t.querySelectorAll('td').forEach((c) => c.removeAttribute('data-tt-bg')); });
  await ob.settle();
  expect(await applied()).toBe(1);
  expect(await ob.bg([1, 1])).toBe('red');
  await expect(ob.table()).toHaveClass(/table-editor.*tt-managed/);
});

test.describe('命令和编辑器菜单', () => {
  test('光标在表格里才出现表格命令；打开命令面板不重新解析', async ({ ob, page }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.cursorAt('说明');
    expect(await page.evaluate(() => window.ob.commands())).toEqual(['undo-table-settings', 'redo-table-settings', 'reset-all-tables-in-note']);
    await ob.cursorAt('200');
    expect(await page.evaluate(() => window.ob.commands())).toEqual([
      'undo-table-settings', 'redo-table-settings', 'reset-all-tables-in-note', 'open-table-menu', 'color-cell-at-cursor', 'sort-table-ascending', 'sort-table-descending',
      'fit-table-at-cursor', 'transpose-table-at-cursor', 'copy-table-look', 'paste-table-look', 'apply-table-look-to-note', 'reset-table-at-cursor',
    ]);
    const reads = await page.evaluate(() => {
      const { editor } = window.ob.app.workspace.views[0];
      let n = 0;
      const real = editor.getValue.bind(editor);
      editor.getValue = () => { n++; return real(); };
      window.ob.commands();
      return n;
    });
    expect(reads).toBe(0);
  });

  test('命令打开菜单，「本行 / 本列」是光标所在的格子', async ({ ob }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.cursorAt('150');
    await ob.run('open-table-menu');
    await ob.choose('文字对齐…');
    expect((await ob.menuTitles()).filter((s) => s.includes('居中'))).toEqual(['第 3 列「二月」：居中', '第 2 行：居中', '单元格（第 2 行，第 3 列）：居中', '整个表格：居中']);
  });

  test('编辑器的右键菜单里有「表格菜单」', async ({ ob, page }) => {
    await ob.open(SALES, { views: ['source'] });
    const menuFor = (needle: string) => page.evaluate((s) => {
      const { app } = window.ob;
      const view = app.workspace.views[0];
      view.editor.setCursor({ line: view.editor.getValue().split('\n').findIndex((l) => l.includes(s)), ch: 3 });
      const items: { title: string; run: () => void }[] = [];
      const menu = { addItem(f: (i: unknown) => void) { const it: any = { setTitle: (x: string) => { it.title = x; return it; }, setIcon: () => it, setSection: () => it, onClick: (r: () => void) => { it.run = r; return it; } }; f(it); items.push(it); } };
      app.workspace.trigger('editor-menu', menu, view.editor, view);
      items[0]?.run();
      return items.map((i) => i.title);
    }, needle);
    expect(await menuFor('说明')).toEqual([]);
    expect(await menuFor('华东')).toEqual(['表格菜单']);
    await ob.settle();
    expect(await ob.menuTitles()).toContain('斜线表头');
  });

  test('重置当前笔记、清除一张表，都可以撤销', async ({ ob }) => {
    await ob.open(SALES, { views: ['source'] });
    await ob.tableMenu(0, '样式…', '三线表');
    await ob.tableMenu(1, '样式…', '斑马纹');
    await ob.cursorAt('200');
    await ob.run('reset-table-at-cursor');
    await expect(ob.table(0)).not.toHaveClass(/tt-st-/);
    await ob.run('reset-all-tables-in-note');
    expect(await ob.entries()).toEqual([]);
    await ob.run('undo-table-settings');
    await expect(ob.table(1)).toHaveClass(/tt-st-zebra/);
  });
});

test('桌面版的下一级菜单是真正的子菜单；没有这个接口时在原处打开', async ({ ob, page }) => {
  await ob.open(SALES, { before: (p) => p.evaluate(() => { window.ob.env.submenus = true; }) });
  await ob.tableMenu(0);
  expect(await page.locator('.menu .menu-item.has-submenu').count()).toBeGreaterThan(8);
  await ob.choose('排序…', '按第 2 列', '降序');
  expect((await ob.text()).split('\n').slice(4, 8).map((l) => l.split('|')[2].trim())).toEqual(['200', '120', '90', '30']);
});

test.describe('悬停十字高亮', () => {
  const marks = (ob: Obsidian) => ob.table().evaluate((t: HTMLTableElement) => Array.from(t.rows, (r) => Array.from(r.cells, (c) => c.getAttribute('data-tt-xh') ?? '.').join('')));

  test('高亮所在的行和列，合并区域算一整块，移开消失', async ({ ob, page }) => {
    await ob.open(SALES.replace('| 华东 | 200 | 150 |', '| 华东 | 200 | < |'), { data: { settings: { crosshair: true } } });
    await ob.cell([4, 2]).hover();
    await ob.settle();
    expect(await marks(ob)).toEqual(['..1.', '..1.', '.1..', '..1.', '1121']);
    await page.mouse.move(5, 5);
    await ob.settle();
    expect(await marks(ob)).toEqual(new Array(5).fill('....'));
  });
});
