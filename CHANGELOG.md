# Changelog

## 2.0.0

The plugin was rewritten in TypeScript. Notes and saved settings from every 1.x version keep working; nothing has to be converted.

### New
- **Data bars and color scale** for columns of numbers.
- **Copy a table's look** to another table, or apply it to every table in the note.
- **Live preview of colors**: point at a color and the table shows it before you click. Type any color value or use a color picker.
- **Readable text on custom colors**: black or white is chosen automatically, in light and dark mode (at least 4.5 : 1 contrast).
- **Redo** for table settings, as a command and as a link after undoing.
- **Resize columns by touch**: tap a table and drag the handles above its borders.
- **Keyboard**: the color palette can be used with the arrow keys; new commands to sort by the column at the cursor, color the cell at the cursor, and copy, paste or apply a look.
- **Table menu** in the editor's right-click menu, and real submenus on desktop.
- Right-to-left tables: borders, frozen columns and data bars follow the reading direction.
- Works right away in notes that were already open when the plugin was enabled.

### Changed
- **Eyedropper**: uses the system eyedropper built into Chromium. The plugin no longer takes screenshots, writes temporary files, opens windows, needs the macOS screen recording permission, or uses any Electron or Node API.
- **Very long tables** (thousands of cells): while you drag a border only the guide line moves, and the column is resized when you let go. Dragging in a 1,000-row table is about 12 times lighter.
- Undoing a column alignment also restores it in the note.
- Unused table settings are looked for only when you click **Check**; opening the settings no longer reads any notes.
- Long rows are stored in `data.json` as a short key instead of their full text.
- Sorting, inserting and duplicating rows move the original lines without reformatting them.
- Minimal style: horizontal lines are no longer interrupted next to a highlighted first column.

### Fixed
- Cells beyond the last header column were lost when sorting, inserting rows or merging.
- The diagonal header cell could not be edited, because its hidden text could not receive focus.
- After a note was renamed, undoing wrote the settings back under the old name, and changes made before reopening the note in Reading view were saved under the old name and lost.
- Menus opened from a table in a pop-out window appeared in the main window.
- Closed pop-out windows stayed in memory.
- With the same note open in two panes, an edit could be based on the pane that was not up to date.
- Text wrapping per column stopped at 32 columns.
- The selection toolbar could extend beyond the window.
- LaTeX: horizontally merged cells keep the alignment of their column.
- Dates that do not exist (2024-02-30) are sorted as text; `1.5e3` and `(1,200.00)` are recognized as numbers.
- Tables in notes that start with a byte order mark and front matter are found; headings, lists, code blocks and quotes right below a table no longer count as rows.
- Clicking a very narrow column's border without moving no longer widens it.

## 1.7.0 and earlier

See the [releases on GitHub](https://github.com/pupu31415926-ux/obsidian-table-studio/releases).
