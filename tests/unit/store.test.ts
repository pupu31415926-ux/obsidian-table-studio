import { test } from 'node:test';
import { ok } from 'node:assert/strict';
import type { Plugin } from 'obsidian';
import { parseTables } from '../../src/markdown/parse';
import { DEFAULT_SETTINGS, readData } from '../../src/store/data';
import { DataStore } from '../../src/store/data-store';
import { History } from '../../src/store/history';
import { TableStore } from '../../src/store/table-store';
import { rowKeysOf } from '../../src/store/keys';
import { eq } from './helpers';

(globalThis as any).window = globalThis;
const tick = () => new Promise((r) => setTimeout(r, 5));

function setup(disk: unknown = null) {
  const file = { data: disk };
  const store = new DataStore({ loadData: async () => structuredClone(file.data), saveData: async (d: unknown) => { file.data = structuredClone(d); } } as unknown as Plugin);
  const tables: TableStore = new TableStore(store, (s) => history.shift(s));
  const history = new History(store, () => tables, () => undefined);
  const at = (md: string, n = 0, path = 'n.md') => { const all = parseTables(md); return { path, table: all[n], tables: all }; };
  return { store, tables, history, file, at };
}

const MD = '| Name | Age | Note |\n| --- | --- | --- |\n| a | 1 | x |\n| b | 2 | y |\n';

test('tables are recognized after renaming a header, adding a column or a table above', () => {
  const { tables, at } = setup();
  tables.patch(at(MD), { widths: [100, 50, 200] });
  const renamed = MD.replace('Age', 'Years');
  eq(tables.widthsFor(tables.find(at(renamed))!, at(renamed).table), [100, 50, 200]);
  const above = '| x | y | z |\n|-|-|-|\n|1|2|3|\n\n' + renamed;
  eq(tables.find(at(above, 0)), null, 'a new table does not inherit');
  ok(tables.find(at(above, 1)));
  const wider = renamed.replace('| Name | Years | Note |\n| --- |', '| Name | Years | Extra | Note |\n| --- | --- |');
  eq(tables.widthsFor(tables.find(at(wider))!, at(wider).table), [100, 50, null, 200]);
});

test('tables with the same header keep their own settings', () => {
  const { tables, at } = setup();
  const two = '| a | b |\n|-|-|\n|1|2|\n\n| a | b |\n|-|-|\n|3|4|\n';
  tables.patch(at(two, 0), { widths: [111, 112] });
  tables.patch(at(two, 1), { widths: [221, 222] });
  const three = '| q |\n|-|\n|z|\n\n' + two;
  eq([0, 1, 2].map((n) => tables.find(at(three, n))?.widths ?? null), [null, [111, 112], [221, 222]]);
});

test('a record without settings is removed', () => {
  const { store, tables, at } = setup();
  tables.patch(at(MD), { headerCol: true });
  tables.patch(at(MD), { headerCol: undefined });
  eq(store.tables, {});
});

test('undo and redo', async () => {
  const { store, tables, history, at } = setup();
  const set = async (v: number) => { history.begin('n.md', 'uWidth'); tables.patch(at(MD), { widths: [v, v, v] }); await tick(); };
  const now = () => tables.find(at(MD))?.widths?.[0] ?? null;
  await set(100);
  await set(200);
  history.undo();
  eq(now(), 100);
  history.undo();
  eq([now(), store.tables], [null, {}]);
  eq(history.undo(), null);
  history.redo();
  history.redo();
  eq([now(), history.canRedo], [200, false]);
  history.undo();
  await set(300);
  eq([history.redo(), now()], [null, 300], 'a new change forgets what could be redone');
  history.begin('n.md', 'uWidth');
  await tick();
  history.undo();
  eq(now(), 100, 'steps that changed nothing are not recorded');
});

test('undo follows renamed notes and moved rows', async () => {
  const { store, tables, history, at } = setup();
  const loc = at(MD);
  tables.patch(loc, { rowColors: [{ k: rowKeysOf(loc.table)[2], i: 2, v: 'red', s: 1 }], touched: true });
  history.begin('n.md', 'uColor');
  tables.patch(loc, { style: 'zebra' });
  await tick();
  // A row is inserted above the colored one
  const longer = at(MD.replace('| a | 1 | x |', '| new | 0 | - |\n| a | 1 | x |'));
  tables.sync('n.md', tables.find(longer)!, longer.table, 1);
  history.rename(store.noteRenamed('n.md', 'dir/m.md'));
  eq(history.undo()?.paths, ['dir/m.md']);
  const e = store.tables['dir/m.md'][0];
  eq([e.style, e.rowColors![0].i, Object.keys(store.tables)], [undefined, 3, ['dir/m.md']]);
});

test('renaming a folder moves the settings of every note in it', () => {
  const { store, tables, at } = setup();
  for (const p of ['a/1.md', 'a/b/2.md', 'ab.md']) tables.patch(at(MD, 0, p), { style: 'zebra' });
  store.noteRenamed('a', 'z');
  eq(Object.keys(store.tables).sort(), ['ab.md', 'z/1.md', 'z/b/2.md']);
});

test('data.json changed by another device: unsaved local changes win for their note only', async () => {
  const { store, tables, file, at } = setup();
  tables.patch(at(MD), { style: 'zebra' });
  await store.save();
  const other = readData(structuredClone(file.data));
  other.tables['n.md'][0].style = 'three';
  other.tables['other.md'] = structuredClone(other.tables['n.md']);
  other.settings.crosshair = true;
  other.seq = 9;
  file.data = other;
  tables.patch(at(MD), { style: 'outline' });
  ok(await store.mergeExternal());
  eq([store.tables['n.md'][0].style, store.tables['other.md'][0].style, store.settings.crosshair, store.data.seq], ['outline', 'three', true, 9]);
  file.data = 'half written';
  eq(await store.mergeExternal(), false);
  await store.save();
});

test('a note deleted and created again by a sync tool keeps its settings', () => {
  const { store, tables, at } = setup();
  tables.patch(at(MD), { style: 'zebra' });
  store.noteRemoved('n.md');
  eq(store.tables, {});
  eq([store.noteCreated('n.md'), store.tables['n.md'][0].style, store.noteCreated('n.md')], [true, 'zebra', false]);
});

test('reading data.json: old versions, damaged and unknown values', () => {
  eq(readData(null).settings, { ...DEFAULT_SETTINGS });
  eq(readData({ settings: { style: 'nope', minWidth: 'abc', maxAutoWidth: 99999, crosshair: 'yes', breakoutMax: 70 } }).settings,
    { ...DEFAULT_SETTINGS, maxAutoWidth: 2000, breakoutMax: 70 });
  const d = readData({
    tables: {
      'a.md': [{
        sig: 'a|b', occ: 0, ord: 0, names: ['a', 'b'], widths: [100, null], future: { x: 1 }, density: 'huge',
        rowAlign: [{ k: 'r', i: 1, a: 'center' }, null, 5], colColors: { a: 'red', b: { v: 'blue', s: 4 }, c: 7 },
      }, 'garbage'],
      'b.md': 'garbage', 'c.md': [],
    },
    seq: 4, recentColors: ['#AABBCC', 'red'], somethingNew: true,
  });
  eq(Object.keys(d.tables), ['a.md']);
  const [e] = d.tables['a.md'];
  eq([e.widths, e.density, e.rowAlign, e.colColors], [[100, null], undefined, [{ k: 'r', i: 1, v: 'center' }], { a: { v: 'red' }, b: { v: 'blue', s: 4 } }]);
  eq([(e as any).future, (d as any).somethingNew, d.recentColors, d.seq], [{ x: 1 }, true, ['#AABBCC'], 4], 'settings of a newer version survive an older one');
});
