import { expect, test, type Obsidian } from './ob.ts';

const wide = (cols: number) => {
  const row = (f: (i: number) => string) => `| ${Array.from({ length: cols }, (_, i) => f(i)).join(' | ')} |`;
  return ['正文', '', row((i) => `标题${i}`), row(() => '---'), row(() => '一段不短的内容'), '', '结尾'].join('\n');
};
const NARROW = '| a | b |\n| --- | --- |\n| 1 | 2 |\n';

/** 正文左右边界（限制行宽 700px 居中）和表格的位置。 */
async function measure(ob: Obsidian, view = 0) {
  const text = await ob.box(ob.page.locator(view ? '.cm-line' : '.markdown-preview-sizer > .el-p').first());
  const table = await ob.box(ob.table(0, view));
  const pane = await ob.box(ob.page.locator('.workspace-leaf-content').nth(view));
  return { left: table.x - text.x, right: text.right - table.right, table, text, pane };
}

for (const view of ['preview', 'source'] as const) {
  test.describe(view === 'preview' ? '阅读视图' : '实时预览', () => {
    test('窄表格靠左、居中、靠右', async ({ ob }) => {
      await ob.open(`正文\n\n${NARROW}`, { views: [view] });
      const text = view === 'preview' ? '.el-p' : '.cm-line';
      const gap = async () => {
        const host = await ob.box(ob.page.locator(text).first());
        const t = await ob.box(ob.table());
        return [t.x - host.x, host.right - t.right];
      };
      await ob.tableMenu(0, '表格位置…', '居中');
      let [l, r] = await gap();
      expect(Math.abs(l - r)).toBeLessThanOrEqual(8);
      expect(l).toBeGreaterThan(200);
      await ob.tableMenu(0, '表格位置…', '靠右');
      [l, r] = await gap();
      expect(r).toBeLessThanOrEqual(8);
      await ob.tableMenu(0, '表格位置…', /^靠左/);
      [l, r] = await gap();
      expect(l).toBeLessThanOrEqual(8);
    });
  });
}

test.describe('超出限制行宽', () => {
  test.use({ viewport: { width: 1500, height: 800 } });

  test('放不下的表格超出正文，左边和正文对齐；放得下的不动', async ({ ob }) => {
    await ob.open(wide(8), { data: { settings: { breakout: true } } });
    await ob.settle(150);
    const m = await measure(ob);
    expect(m.table.width).toBeGreaterThan(720);
    expect(Math.abs(m.left)).toBeLessThanOrEqual(1);
    expect(m.table.right).toBeLessThanOrEqual(m.pane.right);
    await ob.write(wide(3));
    await ob.settle(150);
    expect((await measure(ob)).table.width).toBeLessThanOrEqual(700);
    await expect(ob.page.locator('.tt-bo')).toHaveCount(0);
  });

  test('往右放不下时往左挪，不出编辑区', async ({ ob }) => {
    await ob.open(wide(9), { data: { settings: { breakout: true } } });
    await ob.settle(150);
    const m = await measure(ob);
    expect(m.left).toBeLessThan(-50);
    expect(m.pane.right - m.table.right).toBeCloseTo(32, 0);
  });

  test('可以靠编辑栏两侧、以正文居中', async ({ ob }) => {
    await ob.open(wide(9), { data: { settings: { breakout: true } } });
    await ob.tableMenu(0, '表格位置…', '靠编辑栏左侧');
    await ob.settle(120);
    let m = await measure(ob);
    expect(m.table.x - m.pane.x).toBeCloseTo(32, 0);
    await ob.tableMenu(0, '表格位置…', '以正文为中心');
    await ob.settle(120);
    m = await measure(ob);
    expect(Math.abs(m.left - m.right)).toBeLessThanOrEqual(2);
  });

  test('窗口变窄、变宽时跟着排', async ({ ob, page }) => {
    await ob.open(wide(12), { data: { settings: { breakout: true } } });
    await ob.settle(150);
    const before = (await measure(ob)).table.width;
    await page.setViewportSize({ width: 900, height: 800 });
    await ob.settle(200);
    const m = await measure(ob);
    expect(m.pane.width).toBe(900);
    expect(await page.locator('.el-table').evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(900);
    await page.setViewportSize({ width: 1500, height: 800 });
    await ob.settle(200);
    expect((await measure(ob)).table.width).toBeCloseTo(before, 0);
  });

  test('排好之后，没有变化就不再测量', async ({ ob, page }) => {
    await ob.open(wide(9), { data: { settings: { breakout: true } } });
    await ob.settle(200);
    const writes = await page.evaluate(async () => {
      let n = 0;
      const mo = new MutationObserver((r) => { n += r.length; });
      mo.observe(document.querySelector('.el-table')!, { attributes: true, attributeFilter: ['style', 'class'] });
      const { placement } = window.ob.plugin as any;
      for (let i = 0; i < 5; i++) { placement.schedule([document.querySelector('table')]); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }
      return n;
    });
    expect(writes).toBe(0);
  });

  test('标注框里的表格不超出', async ({ ob }) => {
    await ob.open(wide(9).split('\n').map((l) => (l.startsWith('|') ? `> ${l}` : l === '正文' ? '> [!note] 标题' : l)).join('\n').replace('标题\n\n', '标题\n'), { data: { settings: { breakout: true } } });
    await ob.settle(150);
    await expect(ob.page.locator('.tt-bo')).toHaveCount(0);
    await expect(ob.table()).toHaveClass(/tt-managed/);
  });
});
