import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { build } from 'esbuild';
import type { Ob } from '../app/main';

declare global { interface Window { ob: Ob } }

const root = path.resolve(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

/** 测试用的迷你 Obsidian（tests/app），每个 worker 打包一次。 */
async function bundleApp(): Promise<string> {
  const out = await build({ entryPoints: [path.join(root, 'tests/app/main.ts')], bundle: true, write: false, format: 'iife', target: 'es2022', logLevel: 'error' });
  return out.outputFiles[0].text;
}

export interface OpenOptions {
  /** 打开哪些视图，从左到右。默认只有阅读视图。 */
  views?: ('preview' | 'source')[];
  /** 启动时 data.json 的内容。 */
  data?: { settings?: Record<string, unknown>; tables?: Record<string, unknown[]>; [k: string]: unknown };
  dark?: boolean;
  css?: string;
  before?: (page: Page) => Promise<unknown>;
}

export type Pos = [row: number, col: number];

/** 像用户一样操作这个迷你 Obsidian。 */
export class Obsidian {
  constructor(readonly page: Page, private readonly app: string) {}

  /** 打开 note.md 并启动插件。 */
  async open(text: string, { views = ['preview'], data, dark, css, before }: OpenOptions = {}): Promise<void> {
    const { page } = this;
    // 用一个 https 地址（内容由测试提供，不联网）：剪贴板等接口只在安全的页面里可用
    await page.route('https://obsidian.test/', (r) => r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8"><style>${read('tests/app/theme.css')}</style><style>${read('styles.css')}</style><style>${css ?? ''}</style>`
        + `<body class="${dark ? 'theme-dark' : 'theme-light'}"><div class="workspace"></div></body>`,
    }));
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://obsidian.test' });
    await page.goto('https://obsidian.test/');
    await page.addScriptTag({ content: this.app });
    await before?.(page);
    await page.evaluate(async ([code, note, modes, json]) => {
      const { ob } = window;
      ob.disk.json = json;
      ob.note('note.md', note);
      for (const m of modes) ob.open('note.md', m);
      await ob.start(code);
    }, [read('main.js'), text, views, data ? JSON.stringify(data) : null] as const);
    await this.settle();
  }

  /** 等插件处理完：样式在下一帧应用，笔记改动 300 毫秒后对应到行。 */
  async settle(ms = 60): Promise<void> {
    await this.page.waitForTimeout(ms);
    await this.page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
  }

  /* ---------------- 页面元素 ---------------- */

  /** 第 view 个窗格里的第 n 张表。 */
  table(n = 0, view = 0): Locator { return this.page.locator('.workspace-leaf-content').nth(view).locator('table').nth(n); }
  cell([row, col]: Pos, n = 0, view = 0): Locator { return this.table(n, view).locator('tr').nth(row).locator('th, td').nth(col); }

  style(loc: Locator, prop: string, pseudo?: string): Promise<string> {
    return loc.evaluate((el, [p, ps]) => getComputedStyle(el, ps ?? null).getPropertyValue(p!), [prop, pseudo]);
  }
  bg(pos: Pos, n = 0, view = 0): Promise<string | null> { return this.cell(pos, n, view).getAttribute('data-tt-bg'); }
  /** 一整列（含标题行）的背景色。 */
  async columnBg(col: number, n = 0, view = 0): Promise<(string | null)[]> {
    return this.table(n, view).evaluate((t: HTMLTableElement, c) => Array.from(t.rows, (r) => r.cells[c].getAttribute('data-tt-bg')), col);
  }
  widths(n = 0, view = 0): Promise<number[]> {
    return this.table(n, view).evaluate((t: HTMLTableElement) => Array.from(t.rows[0].cells, (c) => Math.round(c.getBoundingClientRect().width)));
  }
  async box(loc: Locator): Promise<{ x: number; y: number; width: number; height: number; right: number; bottom: number }> {
    const b = (await loc.boundingBox())!;
    return { ...b, right: b.x + b.width, bottom: b.y + b.height };
  }

  /* ---------------- 菜单 ---------------- */

  get menu(): Locator { return this.page.locator('.menu').last(); }
  menuItem(title: string | RegExp): Locator { return this.menu.locator('.menu-item').filter({ hasText: title }).first(); }
  menuTitles(): Promise<string[]> { return this.menu.locator('.menu-item-title').allTextContents(); }
  checkedItems(): Promise<string[]> { return this.menu.locator('.menu-item.is-checked .menu-item-title').allTextContents(); }

  /** 鼠标移到表格上，点出现的 ⋯ 按钮，再依次点菜单项。 */
  async tableMenu(n: number, ...titles: (string | RegExp)[]): Promise<void> { await this.menuOf(n, 0, ...titles); }
  async menuOf(n: number, view: number, ...titles: (string | RegExp)[]): Promise<void> {
    const b = await this.box(this.table(n, view));
    await this.page.mouse.move(b.x + 14, Math.max(b.y, 0) + 8);
    const btn = this.page.locator('.tt-table-btn.is-visible');
    await expect(btn).toBeVisible();
    await btn.click();
    await this.choose(...titles);
  }
  async choose(...titles: (string | RegExp)[]): Promise<void> {
    for (const s of titles) { await this.menuItem(s).click(); await this.settle(30); }
    if (titles.length) await this.settle();
  }

  /** 点一下格子（作为「本行 / 本列」），再在菜单里选「背景色… → 对象 → 颜色」。 */
  async color(pos: Pos, target: string | RegExp, color: string, n = 0, view = 0): Promise<void> {
    await this.cell(pos, n, view).click();
    await this.menuOf(n, view, '背景色…', target);
    await this.pickColor(color);
  }
  async pickColor(color: string): Promise<void> {
    await this.page.locator(`.tt-color-pop.is-visible .tt-pop-item[data-color="${color}"]`).click();
    await this.settle();
  }

  /* ---------------- 选区、拖动 ---------------- */

  /** 在实时预览里框选格子。 */
  async select(cells: Pos[], n = 0, view = 0): Promise<void> {
    await this.table(n, view).evaluate((t: HTMLTableElement, list) => {
      t.querySelectorAll('.is-selected').forEach((c) => c.classList.remove('is-selected'));
      for (const [i, j] of list) t.rows[i].cells[j].classList.add('is-selected');
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    }, cells);
    await this.settle(80);
  }
  get bar(): Locator { return this.page.locator('.tt-sel-bar.is-visible'); }
  barButton(label: string): Locator { return this.bar.locator(`[aria-label="${label}"]`); }

  /** 拖第 col 列的右边框。 */
  async dragBorder(col: number, dx: number, { n = 0, view = 0, row = 0, release = true } = {}): Promise<void> {
    const b = await this.box(this.cell([row, col], n, view));
    const { mouse } = this.page;
    await mouse.move(b.right - 12, b.y + b.height / 2);
    await mouse.move(b.right, b.y + b.height / 2);
    await mouse.down();
    await mouse.move(b.right + dx / 2, b.y + b.height / 2, { steps: 3 });
    await mouse.move(b.right + dx, b.y + b.height / 2, { steps: 3 });
    if (release) await mouse.up();
    await this.settle();
  }

  /* ---------------- 笔记、数据、命令 ---------------- */

  text(file = 'note.md'): Promise<string> { return this.page.evaluate((p) => window.ob.text(p), file); }
  async write(text: string, file = 'note.md'): Promise<void> {
    await this.page.evaluate(([p, s]) => window.ob.note(p, s), [file, text]);
    await this.settle(400);
  }
  /** 在编辑器里把 from 换成 to，像打字一样只改这一处。 */
  async type(from: string, to: string): Promise<void> {
    await this.page.evaluate(([a, b]) => {
      const { editor } = window.ob.app.workspace.views.find((v) => v.getMode() === 'source')!;
      const at = editor.getValue().indexOf(a);
      if (at < 0) throw new Error(`"${a}" is not in the note`);
      editor.cm.dispatch({ changes: { from: at, to: at + a.length, insert: b } });
    }, [from, to]);
    await this.settle(450);
  }
  async cursorAt(needle: string, offset = 0): Promise<void> {
    await this.page.evaluate(([s, d]) => {
      const { cm } = window.ob.app.workspace.views.find((v) => v.getMode() === 'source')!.editor;
      cm.dispatch({ selection: { anchor: cm.state.doc.toString().indexOf(s) + d } });
    }, [needle, offset] as const);
  }
  async run(command: string): Promise<void> { await this.page.evaluate((id) => window.ob.run(id), command); await this.settle(); }

  /** 插件内存里的数据，和即将写进 data.json 的一样。 */
  async data(): Promise<{ settings: Record<string, unknown>; seq: number; recentColors: string[]; tables: Record<string, Record<string, any>[]> }> {
    return JSON.parse(await this.page.evaluate(() => JSON.stringify((window.ob.plugin as any).store.data)));
  }
  async entries(file = 'note.md') { return (await this.data()).tables[file] ?? []; }

  get notices(): Locator { return this.page.locator('.notice'); }
  errors(): Promise<string[]> { return this.page.evaluate(() => window.ob.errors); }
}

export const test = base.extend<{ ob: Obsidian }, { app: string }>({
  app: [async ({}, use) => use(await bundleApp()), { scope: 'worker' }],
  ob: async ({ page, app }, use) => {
    const ob = new Obsidian(page, app);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use(ob);
    expect(errors, 'no errors on the page').toEqual([]);
  },
});
export { expect };

/** 几个测试共用的笔记。 */
export const SALES = `# 销售

| 地区 | 一月 | 二月 | 三月 |
| --- | --- | --- | --- |
| 华北 | 120 | 80 | 95 |
| 华东 | 200 | 150 | 175 |
| 华南 | 90 | 60 | 70 |
| 西南 | 30 | 45 | 50 |

说明文字

| 项目 | 值 |
| --- | --- |
| x | 1 |
| y | 2 |
`;
