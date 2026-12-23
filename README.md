# Table Studio

Make Markdown tables feel like Notion tables: drag column borders to resize, merge cells, sort by any column, highlight headers, pick from eight table styles, give rows more room, freeze the header row or first column, place the table left, center or right, color and align rows, columns or single cells (with an eyedropper that picks colors from anywhere on screen), add a diagonal header, duplicate or insert rows, transpose, and copy tables as CSV, TSV, HTML or LaTeX. Your notes stay plain Markdown.

让 Markdown 表格拥有 Notion 表格般的体验：拖动列边框调整列宽、合并单元格、按列排序、突出显示表头、8 种表格样式、更从容的行距、冻结表头行或第一列、表格靠左 / 居中 / 靠右、为行 / 列 / 单个格子设置颜色和对齐（吸管可从整个屏幕取色）、斜线表头、复制和插入行、行列互换，以及将表格复制为 CSV、TSV、HTML 或 LaTeX。笔记仍保持纯 Markdown 格式。

Available in English, 简体中文, 繁體中文, 日本語, 한국어, Deutsch, Français, Español, Português (Brasil) and Русский.

[中文说明](#中文说明)

## Features

### Column width
- **Drag to resize**: hover the right border of a column until a blue line appears, then drag. Only that column changes, like in Notion. Press Esc to cancel.
- **Fit to content**: double-click a border. Shift + double-click fits every column.
- **Border menu**: right-click a border to fit columns, toggle text wrapping, set a background color for that column, sort by it, distribute widths evenly, or reset.

### Table menu (⋯)
Hover a table and click the **⋯** button at its top-left corner. On phones and tablets, tap the table first. In a long table the button stays at the top of the visible part.
- **Highlight header row / first column**
- **Diagonal header**: draws a diagonal line in the top-left cell. Write two labels there separated by `/` or `\`, for example `Item/Month`: the left one appears bottom-left, the right one top-right
- **Style**: Default, Minimal (no vertical lines), Three-line (academic), Striped rows, Borderless, Outline, Top and bottom lines, or Left and right lines
- **Spacing**: Obsidian default, Comfortable or Spacious
- **Table position**: left, center or right (or follow the default in settings). When the table may extend beyond the line width, you can also align it with the editor's left or right edge
- **Beyond line width**: follow the setting, or let this table extend / keep it within the readable line length
- **Freeze header row / first column**: long or wide tables scroll inside a box while the header row or first column stays in place
- **Align text**: the cell, row or column you last clicked, the selected cells, rows or columns, or the whole table
- **Background color**: the same targets as alignment, with eight theme-aware colors, your recently used colors and an eyedropper
- **Wrap text**: per column; columns that don't wrap are cut off with an ellipsis, and the full text floats over the table while you edit
- **Sort**: by the column you last clicked or any other column, ascending or descending. Numbers sort by value (thousands separators, currency and percentages understood), dates by time, Chinese by pinyin; empty cells always go last
- **Duplicate row / Insert rows below**: copy the current or selected rows (colors and alignment included), or insert 1–10 empty rows
- **Transpose**: swap rows and columns
- **Copy as**: CSV, TSV (paste into Excel), HTML (paste into Word, merged cells kept) or LaTeX (booktabs, formulas kept, merged cells as `\multicolumn` / `\multirow`)
- **Unmerge all cells** (when the table has merged cells)

When colors or alignments overlap (for example a colored row crossing a colored column), the one you set last wins.

### Selection toolbar (Live Preview)
Select cells, rows or columns with Obsidian's own table selection (drag across cells, or click a row or column drag handle). A small toolbar appears to:
- align or color exactly the selected cells
- **merge** the selected cells, or **unmerge** a merged cell
- duplicate the selected rows or insert as many empty rows below
- show the **count, sum, average, min and max** of the selected cells, like Excel's status bar (can be turned off in settings)

### Merged cells
Select a rectangular range in Live Preview and click **Merge cells**. If other cells in the range have content, you choose whether to keep only the top-left content or combine everything.

Merges are written into the note with the same syntax as the Sheets Extended plugin: a cell containing only `<` merges with the cell to its left, and a cell containing only `^` merges with the cell above.

```
| Region | Jan | Feb |
| ------ | --- | --- |
| North  | 120 | <   |
| ^      | 90  | 60  |
```

Merged cells work in Live Preview, Reading view and PDF export, can be colored and aligned like any other cell, and are kept when copying as HTML or LaTeX. In Live Preview, the cursor skips over the hidden cells when you move with Tab or the arrow keys. The header row can be merged horizontally but not with the rows below it.

### Crosshair highlight
Turn on **Crosshair highlight on hover** in settings to lightly highlight the row and column under the mouse, which makes large tables easier to read.

### Wide tables beyond readable line length
With Obsidian's **Readable line length** on, turn on **Let wide tables extend beyond readable line length** in settings (off by default). Tables that don't fit the text column can then extend up to the editor width, while paragraphs keep the readable line length.
- Only tables that don't fit extend; narrower tables stay as they are.
- By default the table's left edge stays aligned with the text and it extends to the right, moving left only when it needs more room.
- **Table position** decides where an extended table goes: aligned with the text (left, center or right), or against the editor's left or right edge.
- **Maximum width** (50–100% of the editor) limits how far tables extend.
- Turn it on or off for a single table from the ⋯ menu.
- It follows changes automatically: resizing the window or sidebars, toggling readable line length, or a table getting wider as you edit it.

### Eyedropper
Choose **Eyedropper** in the color menu. A Photoshop-style ring shows the color under the pointer (top half) next to the cell's current color (bottom half).
- **Click** or press **Enter** to pick; **Esc** or right-click to cancel.
- **Windows and macOS**: pick from anywhere on screen, including other apps, the desktop and other monitors. The plugin takes a screenshot of your displays when the eyedropper starts, shows it full-screen while you pick, and deletes it right after.
- **macOS**: the first time, allow Obsidian in System Settings → Privacy & Security → Screen Recording (Screen & System Audio Recording), then restart Obsidian. Until then the system color picker is used, which also works across the whole screen.
- **Mobile and Linux**: picks colors shown inside the Obsidian window. On touch screens, drag to aim and release to pick.

### Spacing only where you want it
Spacing and vertical alignment apply only to tables you've adjusted with this plugin (resized, or changed from the ⋯ menu). Other tables keep Obsidian's look.

## What is stored where

| Change | Stored in |
| --- | --- |
| Column alignment, transpose, sorting, merged cells, duplicated or inserted rows | Your note (standard Markdown, for example `:---:`; merges as `<` / `^`) |
| Everything else: widths, styles, position, highlighting, spacing, freezing, colors, wrapping, row and cell alignment | The plugin's `data.json` (synced with your vault, notes untouched) |

Markdown has no syntax for row or cell alignment or colors, so those are only visible while this plugin is enabled. Without this plugin (or Sheets Extended), merged cells show their `<` and `^` markers.

Settings follow a table when you edit cells, add or delete rows, rename headers, add, remove or reorder columns, or rename or move the note. Row and cell colors stay with their own row, also when rows above it are added or deleted.

When `data.json` is updated by Obsidian Sync, iCloud or another sync tool, the new settings are loaded right away.

### Undo
After a change to colors, styles, widths or other settings stored by the plugin, a short notice appears with an **Undo** link. The command **Undo the last table setting change** (assign it a hotkey if you like) goes back up to 20 steps. Changes written into the note itself (column alignment, transposing, sorting, merging, adding rows) are undone with Ctrl/Cmd+Z as usual. The notice can be turned off in settings.

### Cleaning up
When a table is deleted from a note, or changed beyond recognition, its saved settings stay in `data.json`. **Settings → Data → Unused table settings** shows how many there are and removes them with one click (undoable). Settings of tables whose header you only edited are kept.

## Commands

- Reset adjustments of all tables in the current note
- Clear all adjustments of the table at the cursor
- Fit all columns of the table at the cursor to content
- Transpose the table at the cursor
- Undo the last table setting change
- Open the menu of the table at the cursor (Live Preview; useful with a hotkey)

## Limitations

- Dragging column borders needs a mouse or trackpad. On touch screens, set widths from the ⋯ menu.
- Tables generated by code blocks (for example Dataview) aren't supported.
- Transposing resets column widths, alignment, colors and wrapping.
- Tables with cells merged across rows can't be sorted; unmerge them first.
- Columns under a merged header cell share its width evenly when no row without merges exists.
- When sorting, English text comes after Chinese.
- Per-column text wrapping supports up to 32 columns.
- Full-screen color picking is available on Windows and macOS only.
- Tables inside callouts, lists, quotes and embedded notes don't extend beyond the line width.
- Translations other than English and Chinese were written without a native-speaker review. Corrections are welcome.

## Installation

Requires Obsidian 1.8.7 or later.

**From Community plugins:** Settings → Community plugins → Browse → search "Table Studio" → Install → Enable.

**Manually:** download `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/table-studio/`, then enable the plugin in Settings → Community plugins.

## Development

`main.js` and `styles.css` are generated. Edit the files in `src/` and rebuild:

```
python3 build.py
```

- `src/core.js`: plugin code
- `src/locales.js`: UI text for all languages (corrections welcome)
- `src/base.css`: styles; per-column wrapping rules are generated by `build.py`
- `tests/`: about 360 automated checks; `python3 tests/run_tests.py` runs them all (see `tests/README.md`). They also run on GitHub after every upload.

No npm dependencies are needed.

## Privacy

The plugin makes no network requests and collects no data. The eyedropper's screenshot is only used to read colors on your own computer: it is saved as a temporary file in the system's temp folder while you pick and deleted as soon as you pick or cancel. It is never uploaded or kept.

*This plugin is not affiliated with or endorsed by Notion Labs, Inc.*

## ☕ Support Development
If you find this plugin useful and would like to support its development, you can sponsor me via ko-fi, WeChat or Alipay. Any amount is welcome, thank you!

Please also help spread the word by sharing about the plugin on Twitter, Reddit, or any other social media platform you regularly use.

<p align="center">
  <a href="https://ko-fi.com/pupu31415926" target="_blank">
    <img src="images/31415926.png" width="200" />
  </a>
</p>

<div align="center">
  <table>
    <tr>
      <td align="center">
        <img src="images/wechat-pay.png" alt="Wechat 微信" width="140"><br>
        <b>微信 WeChat</b>
      </td>
      <td align="center">
        <img src="images/alipay.png" alt="Alipay 支付宝" width="140"><br>
        <b>支付宝 Alipay</b>
      </td>
    </tr>
  </table>
</div>


---

## 中文说明

让 Obsidian 的 Markdown 表格用起来像 Notion：拖动调整列宽、合并单元格、按列排序、标题高亮、8 种表格样式、更从容的行距、冻结标题行 / 首列、表格位置、行 / 列 / 单元格的背景色和对齐、全屏吸管取色、斜线表头、复制和插入行、行列互换，以及复制为 CSV / TSV / HTML / LaTeX。笔记保持纯 Markdown。界面支持 10 种语言，默认跟随 Obsidian。需要 Obsidian 1.8.7 或更新版本。

**列宽**：鼠标移到列的右边框，出现蓝色竖线后拖动；双击边框适应内容；右键边框可以设置这一列的换行和背景色，或按这一列排序。

**表格菜单（⋯）**：鼠标悬停在表格上，点左上角的 ⋯ 按钮（手机和平板上先点一下表格；表格很长时，按钮停在可见部分的顶端）。也可以用命令「光标所在表格：打开表格菜单」，绑定快捷键后不用鼠标：
- 标题行 / 标题列高亮
- 斜线表头：左上角格子画一条斜线。在格子里用 `/` 或 `\` 分隔两个标题，例如 `项目/月份`：左边的显示在左下，右边的显示在右上
- 样式：默认 / 极简（无竖线）/ 三线表 / 斑马纹 / 无框 / 仅外框 / 仅上下线 / 仅左右线
- 行距：Obsidian 默认 / 舒适 / 宽松
- 表格位置：靠左 / 居中 / 靠右（或跟随设置里的默认值）；允许超出行宽时，还可以选与正文左对齐 / 以正文为中心 / 与正文右对齐 / 靠编辑栏左侧 / 靠编辑栏右侧
- 超出行宽：跟随设置，或这张表单独设为超出 / 不超出
- 冻结标题行 / 首列：长表格或宽表格在框内滚动，标题行和首列保持不动
- 文字对齐：最后点击的单元格、行或列，选中的单元格、行或列，或整个表格
- 背景色：对象同上；8 种跟随主题的颜色、最近使用的颜色和吸管取色
- 自动换行：按列设置；不换行的列显示省略号，编辑时完整内容浮在表格上方
- 排序：按最后点击的列或任意一列升序 / 降序。数字按大小（认千分位、货币符号和百分号），日期按时间，中文按拼音，空格子始终排最后
- 复制当前行 / 在下方插入行：复制当前行或选中的行（颜色和对齐一起复制），或一次插入 1～10 个空行
- 行列互换（转置）
- 复制为：CSV、TSV（可直接粘贴到 Excel）、HTML（可粘贴到 Word，保留合并单元格）、LaTeX（booktabs 三线表，保留公式，合并单元格用 `\multicolumn` / `\multirow`）
- 取消此表格的所有合并（表格里有合并单元格时显示）

颜色或对齐有重叠时（比如染色的行和染色的列交叉），以最后设置的为准。

**选中工具条（实时预览）**：拖选单元格，或选中整行、整列后，旁边出现工具条：
- 对齐和背景色，只作用于选中的格子
- **合并单元格** / **取消合并**
- 选中整行时：复制这些行，或在下方插入同样多的空行
- 像 Excel 状态栏一样显示选中格子的**计数、求和、平均、最小、最大**（可在设置里关闭）

**合并单元格**：在实时预览里选中一块矩形区域，点工具条上的「合并单元格」。如果其他格子里也有内容，可以选择只保留左上角内容，或者把内容合并到一起。合并信息用和 Sheets Extended 插件相同的写法存进笔记：格子里只写 `<` 表示和左边合并，只写 `^` 表示和上面合并。合并后的格子在实时预览、阅读视图和导出 PDF 中都会显示，可以照常染色和对齐；复制为 HTML / LaTeX 时也会保留。实时预览里用 Tab 或方向键移动时，光标会跳过被合并盖住的格子。标题行可以横向合并，但不能和下面的行合并；有跨行合并时不能排序。

**悬停十字高亮**：在设置里开启后，鼠标所在的行和列会淡淡高亮，方便看大表格。

**表格超出限制行宽**：开启 Obsidian 的「限制行宽」后，在插件设置里打开「表格可以超出限制行宽」（默认关闭），放不下的表格就可以超出正文宽度，最多扩到编辑区宽度，正文段落仍保持限制行宽。
- 只有放不下的表格才会超出，窄表格不变。
- 默认表格左边和正文对齐、往右扩，空间不够时才往左挪。
- 「表格位置」决定超出的表格放在哪里：与正文左对齐 / 以正文为中心 / 与正文右对齐，或靠编辑栏左侧 / 右侧。
- 「超出时的最大宽度」（编辑区宽度的 50%～100%）限制最多扩多宽。
- 每张表可以在 ⋯ 菜单里单独开关。
- 调整窗口或侧边栏、切换限制行宽、编辑时表格变宽，都会自动重新排版。
- 标注框（callout）、列表、引用和嵌入笔记里的表格不会超出。

**吸管取色**：在颜色菜单里选「吸管取色」，出现 Photoshop 风格的取色环：上半是鼠标下的颜色，下半是格子当前的颜色。单击或按 Enter 取色，Esc 或右键取消。
- Windows 和 macOS：可以在整个屏幕上取色，包括其他软件、桌面和其他显示器。开始取色时插件会截取屏幕画面并全屏显示，取完立即删除。
- macOS 第一次使用时，请在「系统设置 → 隐私与安全性 → 屏幕录制（或“屏幕与系统录音”）」中允许 Obsidian，然后重启 Obsidian；授权前会使用系统自带的取色器（同样可以全屏取色）。
- 手机版和 Linux：只能取 Obsidian 窗口里的颜色。触屏上按住移动来瞄准，松手取色。

**保存位置**：列对齐、转置、排序、合并单元格、复制和插入的行直接写进笔记（标准 Markdown，合并写成 `<` / `^`）；其余设置（包括表格位置、斜线表头、单元格颜色和对齐）保存在插件的 `data.json` 里，不改笔记。行和单元格的颜色跟着原来的行走，在上面增删行也不会错位。`data.json` 被 Obsidian Sync、iCloud 等同步更新后，会马上读取新设置。

**撤销**：修改颜色、样式、列宽等插件保存的设置后，右下角会短暂出现提示，点「撤销」即可恢复；也可以用命令「撤销上一次表格设置」（可绑定快捷键），最多撤销 20 步。直接写进笔记的修改（列对齐、转置、排序、合并、插入行）照常用 Ctrl/Cmd+Z 撤销。提示可以在设置里关闭。

**清理失效设置**：从笔记里删掉的表格、或者改得认不出来的表格，设置记录会留在 `data.json` 里。在「设置 → 数据 → 失效的表格设置」可以看到数量并一键清理（可撤销）；只是改了表头的表格会保留设置。

插件不联网，不收集任何数据。吸管的截图只在本机用来读取颜色，取色期间临时存放在系统临时文件夹，取色或取消后立即删除，不会上传或保留。


