import { MarkdownView, type Editor, type MarkdownFileInfo } from 'obsidian';
import { visibleBox } from './dom';
import { t, type StringKey } from './i18n';
import type TableStudioPlugin from './main';
import { tableAtLine } from './markdown/parse';
import { cellIndexAt } from './markdown/row';
import type { Located, TableResolver } from './tables/resolver';
import { cellTarget } from './tables/targets';
import { notify } from './notices';

/** 光标所在的表格和格子。 */
export interface AtCursor { loc: Located; row: number; col: number }

export function tableAtCursor(resolver: TableResolver, editor: Editor, info: MarkdownView | MarkdownFileInfo): AtCursor | null {
  const { line, ch } = editor.getCursor();
  const text = editor.getLine(line);
  // 打开命令面板时每条命令都会问一遍，所以要快
  if (!info.file || !text.includes('|')) return null;
  const tables = resolver.tablesIn(editor);
  const table = tableAtLine(tables, line);
  if (!table) return null;
  return {
    loc: { path: info.file.path, table, tables },
    row: Math.max(0, line - table.start - 1), // 分隔行算标题行
    col: Math.min(table.cols - 1, cellIndexAt(text, ch)),
  };
}

export function addCommands(plugin: TableStudioPlugin): void {
  const { app, style, edit, tracker, resolver } = plugin;

  const simple = (id: string, name: StringKey, callback: () => void) => plugin.addCommand({ id, name: t(name), callback });
  simple('undo-table-settings', 'cmdUndo', () => plugin.undo());
  simple('redo-table-settings', 'cmdRedo', () => plugin.redo());

  plugin.addCommand({
    id: 'reset-all-tables-in-note',
    name: t('cmdResetNote'),
    checkCallback: (checking) => {
      const file = app.workspace.getActiveFile();
      if (file && !checking) style.resetNote(file.path);
      return !!file;
    },
  });

  /** 光标在表格里才出现的命令。 */
  const atCursor = (id: string, name: StringKey, run: (at: AtCursor) => void) => plugin.addCommand({
    id,
    name: t(name),
    editorCheckCallback: (checking, editor, info) => {
      const at = tableAtCursor(resolver, editor, info);
      if (at && !checking) run(at);
      return !!at;
    },
  });

  /** 还需要用到页面上那张表格的命令（源码模式下没有）。光标所在的格子作为「本行 / 本列」。 */
  const onScreen = (id: string, name: StringKey, run: (table: HTMLTableElement, at: AtCursor) => void) => atCursor(id, name, (at) => {
    const table = tracker.elementFor(at.loc, app.workspace.getActiveViewOfType(MarkdownView)?.containerEl);
    if (!table) { notify('tableNotVisible'); return; }
    plugin.current.set(table, at.loc, at.row, at.col);
    run(table, at);
  });

  onScreen('open-table-menu', 'cmdMenu', (table) => plugin.openMenuAt(table));
  onScreen('color-cell-at-cursor', 'cmdColorCell', (table, { row, col }) => {
    const box = table.rows[row]?.cells[col]?.getBoundingClientRect() ?? visibleBox(table).table;
    plugin.colorPopover.open(table, cellTarget(row, col), { x: box.left, y: box.bottom + 4 });
  });
  atCursor('sort-table-ascending', 'cmdSortAsc', ({ loc, col }) => { void edit.sort(loc, col, 'asc'); });
  atCursor('sort-table-descending', 'cmdSortDesc', ({ loc, col }) => { void edit.sort(loc, col, 'desc'); });
  onScreen('fit-table-at-cursor', 'cmdFitCursor', (table) => style.fit(table));
  atCursor('transpose-table-at-cursor', 'cmdTransposeCursor', ({ loc }) => { void edit.transpose(loc); });
  onScreen('copy-table-look', 'cmdLookCopy', (table) => style.copyLook(table));
  onScreen('paste-table-look', 'cmdLookPaste', (table) => style.pasteLook(table));
  onScreen('apply-table-look-to-note', 'cmdLookAll', (table) => { void style.applyLookToNote(table); });
  atCursor('reset-table-at-cursor', 'cmdResetCursor', ({ loc }) => style.reset(loc));
}
