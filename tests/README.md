# Tests

```
npm install
npx playwright install chromium   # once
npm run check                     # lint, type check, build, all tests
```

| Command | What it runs |
| --- | --- |
| `npm run test:unit` | `unit/`: parsing, editing, exporting, following rows, stored data, translations (seconds, no browser) |
| `npm run test:browser` | `browser/`: the built `main.js` and `styles.css` in Chromium, inside a miniature Obsidian |
| `npx playwright test colors` | Only the files whose name contains "colors" |
| `npx playwright test --ui` | Step through the tests and look at the page |

Browser tests use the built files, so run `npm run build` after changing `src/`.

## The miniature Obsidian

`app/` stands in for Obsidian: notes in memory, panes with a reading view or a Live Preview built on a real CodeMirror 6 editor, pop-out windows, PDF export, commands, menus, notices and settings. Menus and notices are real elements, so tests do what a user does: hover, click, drag, type.

`browser/ob.ts` has the helpers, for example:

```ts
test('sorting keeps row colors', async ({ ob }) => {
  await ob.open('| a | b |\n| --- | --- |\n| 2 | x |\n| 1 | y |\n', { views: ['source'] });
  await ob.color([1, 0], /^第 1 行/, 'red');
  await ob.tableMenu(0, '排序…', /^升序/);
  expect(await ob.columnBg(0)).toEqual([null, null, 'red']);
});
```

It is not Obsidian itself. Before a release, also try the main features in the real app, on a phone too.

---

# 测试

`npm run check` 依次做代码检查、类型检查、构建和全部测试。浏览器测试跑的是构建出来的 `main.js` 和 `styles.css`，改了 `src/` 之后要先 `npm run build`。

`app/` 是一个迷你的 Obsidian：笔记在内存里，有阅读视图、基于真正 CodeMirror 6 编辑器的实时预览、弹出窗口、导出 PDF、命令、菜单、提示和设置页。它终究不是 Obsidian 本身，发布之前请在真正的 Obsidian（包括手机）里再试一遍主要功能。
