# How Table Studio works

Two rules shape everything else:

1. **Notes stay plain Markdown.** Only what Markdown can express is written into a note: alignment, row order, and `<` / `^` for merged cells. Everything else is stored in `data.json`.
2. **Nothing is inserted into a table.** The plugin sets classes, `data-tt-*` attributes and CSS variables on Obsidian's own elements, and the stylesheet does the rest. Obsidian's editing keeps working, themes and snippets can override everything, and disabling the plugin leaves no trace.

## Layers

Each layer only uses the ones above it.

| Folder | What it does | Knows about |
| --- | --- | --- |
| `src/model/` | Lists of options (styles, densities, colors…), color math | nothing |
| `src/markdown/` | Parsing, editing and exporting tables as text; merged regions; numbers and dates | nothing |
| `src/store/` | `data.json`: reading and repairing it, finding a table's record, following rows and columns, undo / redo | text |
| `src/render/` | Applying a record to a table on the page: classes, colors, widths, data bars, position | DOM |
| `src/tables/` | Which table on the page is which table in the source, and keeping both in step | DOM, Obsidian views |
| `src/actions/` | What a user can do: `StyleActions` changes `data.json`, `EditActions` changes the note | all of the above |
| `src/ui/` | Dragging, menus, toolbar, palette, eyedropper | all of the above |
| `src/main.ts` | Creates the parts and forwards Obsidian's events to them | everything |

`src/i18n/` (texts), `src/dom.ts` (small DOM helpers) and `src/notices.ts` are used throughout. `src/model`, `src/markdown` and `src/store` never touch the page, so they are covered by plain unit tests.

## From an event to a styled table

```
new table on the page ─┐
Obsidian re-rendered ──┼─► TableTracker.queue() ─► next frame ─► TableResolver ─► TableStore.find() ─► Decorator.apply()
note or setting changed ┘        (once per table)                 (which source)     (which record)      (write what differs)
```

- **TableResolver** answers "which table in the note is this element?". Reading view tells us while rendering (`getSectionInfo`), Live Preview through CodeMirror (`posAtDOM`), and embeds by comparing headers.
- **TableStore** has no table IDs to rely on. A record is found by note, header and position; if the header changed, by how many column names still match. Row and cell colors carry the text of their row, and `store/follow.ts` works out which row became which after an edit.
- **Decorator** compares each cell with what it should look like and writes only differences, so refreshing an unchanged table changes nothing.

## Performance rules

- Pointer moves are handled at most once per frame, and all measuring happens before all writing (`WindowScope.moved`).
- Floating elements are moved with `transform`.
- A hit test looks at the cell under the pointer only, not at the whole row.
- Notes are parsed once per version of their text (`parseCached`, and per CodeMirror document in Live Preview).
- `Placement` remembers everything its result depends on and does not measure again until something changed.
- If laying out a table takes longer than 32 ms, dragging moves only the guide line.

`tests/browser/performance.spec.ts` checks these by counting calls and writes, not by timing.

## Windows

Every window (the main one and each pop-out) has a `WindowScope`, an Obsidian `Component` that owns its event listeners, observers and floating elements. Closing the window unloads the scope, and every part drops what it remembers about that document (`forget`). `tests/browser/windows.spec.ts` checks that nothing is left.

## Decisions worth knowing

- **Pipes.** Obsidian splits cells at every `|` that is not written `\|`, also inside links, code and formulas. The parser does exactly the same. Being "smarter" here would shift every column after such a cell.
- **`!important`.** Used only where the plugin has to win over inline styles set by Obsidian (alignment) or over themes that use `!important` themselves (table width, borders of a style the user picked).
- **Overlapping colors.** Each setting has a running number; where a row and a column cross, the latest one wins.
- **Unknown keys in `data.json` are kept**, so an older version on another device does not delete the settings of a newer one.
- **Settings page.** Described once in `SettingsTab.groups()`. Obsidian 1.13 and later renders it from `getSettingDefinitions()`; earlier versions use `display()`.
