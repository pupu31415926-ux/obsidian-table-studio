# Table Studio

Make Markdown tables feel like Notion tables: drag column borders to resize, merge cells, sort by any column, show numbers as data bars, highlight headers, pick from eight table styles, freeze the header row or first column, color and align rows, columns or single cells, and copy tables as CSV, TSV, HTML or LaTeX. Your notes stay plain Markdown.

让 Markdown 表格拥有 Notion 表格般的体验：拖动列边框调整列宽、合并单元格、按列排序、数据条和色阶、突出显示表头、8 种表格样式、冻结表头行或第一列、为行 / 列 / 单个格子设置颜色和对齐，以及将表格复制为 CSV、TSV、HTML 或 LaTeX。笔记仍保持纯 Markdown 格式。

![A table with data bars, a color scale, merged cells, a diagonal header and the selection toolbar](images/hero.png)

Available in English, 简体中文, 繁體中文, 日本語, 한국어, Deutsch, Français, Español, Português (Brasil) and Русский.

[中文说明](#中文说明)

## Features

### Column width
- **Drag to resize**: hover the right border of a column until a colored line appears, then drag. Only that column changes, like in Notion. Press Esc to cancel. On phones and tablets, tap the table and drag the handles above the borders.
- **Fit to content**: double-click a border (double-tap a handle). Shift + double-click fits every column.
- **Border menu**: right-click a border to fit columns, toggle text wrapping, set a background color or data bars for that column, sort by it, distribute widths evenly, or reset.

### Table menu (⋯)
Hover a table and click the **⋯** button at its top-left corner. On phones and tablets, tap the table first. In a long table the button stays at the top of the visible part. **Table menu** in the editor's right-click menu opens the same menu.

![The table menu](images/menu.png)

- **Highlight header row / first column**
- **Diagonal header**: draws a diagonal line in the top-left cell. Write two labels there separated by `/` or `\`, for example `Item/Month`: the left one appears bottom-left, the right one top-right
- **Style**: Default, Minimal (no vertical lines), Three-line (academic), Striped rows, Borderless, Outline, Top and bottom lines, or Left and right lines
- **Spacing**: Obsidian default, Comfortable or Spacious
- **Table position**: left, center or right (or follow the default in settings). When the table may extend beyond the line width, you can also align it with the editor's left or right edge
- **Beyond line width**: follow the setting, or let this table extend / keep it within the readable line length
- **Freeze header row / first column**: long or wide tables scroll inside a box while the header row or first column stays in place
- **Align text**: the cell, row or column you last clicked, the selected cells, rows or columns, or the whole table
- **Background color**: the same targets as alignment; see [Colors](#colors)
- **Wrap text**: per column; columns that don't wrap are cut off with an ellipsis, and the full text floats over the table while you edit
- **Data bars and color scale**: for columns with numbers, see [Data bars](#data-bars-and-color-scale)
- **Sort**: by the column you last clicked or any other column, ascending or descending. Numbers sort by value (thousands separators, currency, percentages, `1.5e3` and accounting negatives such as `(1,200.00)` are understood), dates by time, Chinese by pinyin; empty cells always go last
- **Duplicate row / Insert rows below**: copy the current or selected rows (colors and alignment included), or insert 1–10 empty rows
- **Transpose**: swap rows and columns
- **Copy as**: CSV, TSV (paste into Excel), HTML (paste into Word, merged cells kept) or LaTeX (booktabs, formulas kept, merged cells as `\multicolumn` / `\multirow`)
- **Copy or apply look**: copy the style, spacing, position, header and freeze settings of one table to another, or to all tables in the note. Tables with the same number of columns also get the same widths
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

### Data bars and color scale
In a column of numbers, choose **Data bars** to draw a bar behind each number, or **Color scale** to shade larger numbers more strongly. Bars start at zero, and negative numbers extend the other way in red. They use your theme's accent color, update while you type, combine with background colors and appear in PDF exports.

### Colors
![The color palette with a live preview in the table](images/colors.png)

Point at a color and the table shows it right away; click to keep it.
- **Eight theme-aware colors** that adapt to light and dark mode
- **Any color**: type a value such as `#FFCC00`, or click the round swatch for a color picker. Text on a custom color is black or white, whichever is easier to read, in both light and dark mode
- **Eyedropper**: on desktop, the system eyedropper picks a color from anywhere on the screen. On phones and tablets, press and drag to aim, then release to pick a color shown in Obsidian
- **Recently used colors**

The palette also works with the keyboard: arrow keys move, Enter applies, Esc closes.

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
After a change to colors, styles, widths or other settings stored by the plugin, a short notice appears with an **Undo** link, and after undoing with a **Redo** link. The commands **Undo the last table setting change** and **Redo the last undone table setting change** (assign hotkeys if you like) go back and forth up to 20 steps. Changes written into the note itself (transposing, sorting, merging, adding rows) are undone with Ctrl/Cmd+Z as usual. Column alignment can be undone either way. The notice can be turned off in settings.

### Cleaning up
When a table is deleted from a note, or changed beyond recognition, its saved settings stay in `data.json`. **Settings → Data → Unused table settings** checks for them when you click **Check**, and then removes them (undoable). Settings of tables whose header you only edited are kept.

## Commands

Commands for the table at the cursor appear only while the cursor is in a table. All can be assigned a hotkey.

- Open the menu of the table at the cursor
- Set the background color of the cell at the cursor
- Sort the table at the cursor by this column, ascending / descending
- Fit all columns of the table at the cursor to content
- Transpose the table at the cursor
- Copy the look of the table at the cursor / Paste the copied look / Apply the look to all tables in this note
- Clear all adjustments of the table at the cursor
- Reset adjustments of all tables in the current note
- Undo the last table setting change / Redo the last undone table setting change

## Limitations

- Tables generated by code blocks (for example Dataview) aren't supported.
- As in Obsidian itself, a `|` inside a cell must be written as `\|`, also in links, code and formulas (`[[Note\|alias]]`).
- Transposing resets column widths, alignment, colors and wrapping.
- Tables with cells merged across rows can't be sorted; unmerge them first.
- Columns under a merged header cell share its width evenly when no row without merges exists.
- When sorting, English text comes after Chinese.
- Tables inside callouts, lists, quotes and embedded notes don't extend beyond the line width.
- Translations other than English and Chinese were written without a native-speaker review. Corrections are welcome.

## Installation

Requires Obsidian 1.8.7 or later.

**From Community plugins:** Settings → Community plugins → Browse → search "Table Studio" → Install → Enable.

**Manually:** download `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/table-studio/`, then enable the plugin in Settings → Community plugins.

## Development

The plugin is written in strict TypeScript, has no runtime dependencies and uses only Obsidian's public API and web standards. `main.js` and `styles.css` are generated from `src/`:

```
npm install
npm run dev      # rebuild on every change
npm run check    # lint, type check, build and all tests
```

[docs/architecture.md](docs/architecture.md) explains how the parts fit together, and [tests/README.md](tests/README.md) how the tests work. Interface texts are in `src/i18n/locales/`; corrections are welcome, and a missing or misnamed text fails the build.

## Privacy

The plugin makes no network requests, collects no data, and does not access files outside your vault. The eyedropper is the one built into Chromium: the plugin only receives the single color you click.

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

让 Obsidian 的 Markdown 表格用起来像 Notion：拖动调整列宽、合并单元格、按列排序、数据条和色阶、标题高亮、8 种表格样式、更从容的行距、冻结标题行 / 首列、表格位置、行 / 列 / 单元格的背景色和对齐、吸管取色、斜线表头、复制和插入行、行列互换，以及复制为 CSV / TSV / HTML / LaTeX。笔记保持纯 Markdown。界面支持 10 种语言，默认跟随 Obsidian。需要 Obsidian 1.8.7 或更新版本。

**列宽**：鼠标移到列的右边框，出现彩色竖线后拖动；双击边框适应内容，按住 Shift 双击则所有列一起；右键边框可以设置这一列的换行、背景色和数据条，或按这一列排序。手机和平板上点一下表格，拖列边框上方的把手，双击把手适应内容。

**表格菜单（⋯）**：鼠标悬停在表格上，点左上角的 ⋯ 按钮（手机和平板上先点一下表格；表格很长时，按钮停在可见部分的顶端）。编辑器的右键菜单里也有「表格菜单」；还可以用命令「光标所在表格：打开表格菜单」，绑定快捷键后不用鼠标：
- 标题行 / 标题列高亮
- 斜线表头：左上角格子画一条斜线。在格子里用 `/` 或 `\` 分隔两个标题，例如 `项目/月份`：左边的显示在左下，右边的显示在右上
- 样式：默认 / 极简（无竖线）/ 三线表 / 斑马纹 / 无框 / 仅外框 / 仅上下线 / 仅左右线
- 行距：Obsidian 默认 / 舒适 / 宽松
- 表格位置：靠左 / 居中 / 靠右（或跟随设置里的默认值）；允许超出行宽时，还可以选与正文左对齐 / 以正文为中心 / 与正文右对齐 / 靠编辑栏左侧 / 靠编辑栏右侧
- 超出行宽：跟随设置，或这张表单独设为超出 / 不超出
- 冻结标题行 / 首列：长表格或宽表格在框内滚动，标题行和首列保持不动
- 文字对齐：最后点击的单元格、行或列，选中的单元格、行或列，或整个表格
- 背景色：对象同上，见下面的「颜色」
- 数据条与色阶：用于数字列，见下面的「数据条与色阶」
- 自动换行：按列设置；不换行的列显示省略号，编辑时完整内容浮在表格上方
- 排序：按最后点击的列或任意一列升序 / 降序。数字按大小（认千分位、货币符号、百分号、`1.5e3` 和会计写法的负数 `(1,200.00)`），日期按时间，中文按拼音，空格子始终排最后
- 复制当前行 / 在下方插入行：复制当前行或选中的行（颜色和对齐一起复制），或一次插入 1～10 个空行
- 行列互换（转置）
- 复制为：CSV、TSV（可直接粘贴到 Excel）、HTML（可粘贴到 Word，保留合并单元格）、LaTeX（booktabs 三线表，保留公式，合并单元格用 `\multicolumn` / `\multirow`）
- 外观复制与套用：把一张表的样式、行距、位置、标题高亮和冻结复制到另一张表，或一次套用到本笔记的所有表格；列数相同时列宽也一起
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

**数据条与色阶**：在数字列上选「数据条」，每个数字后面画一条长短按数值的色条；选「色阶」，数字越大底色越深。数据条从 0 画起，负数用红色往另一边画。颜色跟随主题的强调色，边打字边更新，可以和背景色叠加，导出 PDF 时也会打印。

**颜色**：指到哪个颜色，表格上就先显示哪个颜色，点击才应用。
- 8 种内置颜色跟随主题，明暗模式都合适。
- 任意颜色：直接输入色值（如 `#FFCC00`），或点圆形色块打开颜色选择器。自选颜色上的文字会用黑白里更清楚的那种，明暗模式都看得清。
- 吸管：桌面版用系统的取色器，可以取屏幕上任何地方的颜色；手机和平板上按住移动来瞄准，松手取 Obsidian 里的颜色。
- 最近使用的颜色。
- 键盘也能用：方向键移动，回车应用，Esc 关闭。

**保存位置**：列对齐、转置、排序、合并单元格、复制和插入的行直接写进笔记（标准 Markdown，合并写成 `<` / `^`）；其余设置（包括表格位置、斜线表头、单元格颜色和对齐）保存在插件的 `data.json` 里，不改笔记。行和单元格的颜色跟着原来的行走，在上面增删行也不会错位。`data.json` 被 Obsidian Sync、iCloud 等同步更新后，会马上读取新设置。

**撤销和重做**：修改颜色、样式、列宽等插件保存的设置后，右下角会短暂出现提示，点「撤销」即可恢复，撤销后还可以点「重做」；也可以用「撤销上一次表格设置」「重做上一次撤销的表格设置」两个命令（可绑定快捷键），最多 20 步。直接写进笔记的修改（转置、排序、合并、插入行）照常用 Ctrl/Cmd+Z 撤销；列对齐两种方式都可以。提示可以在设置里关闭。

**清理失效设置**：从笔记里删掉的表格、或者改得认不出来的表格，设置记录会留在 `data.json` 里。在「设置 → 数据 → 失效的表格设置」点「检查」，查到后可以一键清理（可撤销）；只是改了表头的表格会保留设置。

**竖线**：和 Obsidian 本身的规则一样，格子里的 `|` 要写成 `\|`，双链、代码和公式里也是（`[[笔记\|别名]]`）。

插件不联网，不收集任何数据，也不访问仓库以外的文件。吸管用的是 Chromium 自带的取色器，插件只会得到你点的那一个颜色。


