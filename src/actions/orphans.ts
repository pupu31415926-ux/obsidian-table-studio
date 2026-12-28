import { parseTables } from '../markdown/parse';
import { isSameTable, type TableEntry } from '../store/entry';
import { nameSimilarity } from '../store/follow';
import { notify } from '../notices';
import type { StyleHost } from './style-actions';

/** 失效的设置记录：路径 → 再也对应不上任何表格的记录。 */
export type Orphans = Map<string, TableEntry[]>;

/**
 * 找出失效的记录。匹配规则和 TableStore.find 一致，而且宁可少删：
 * 表头完全一样的、或者列名一半以上相同（插件下次打开时还能认回来）的都不算失效。
 */
export async function findOrphans({ store, resolver }: StyleHost): Promise<Orphans> {
  const out: Orphans = new Map();
  for (const [path, list] of Object.entries(store.tables)) {
    const text = await resolver.read(path);
    if (text === null && resolver.fileAt(path)) continue; // 文件在，只是这次没读出来
    const tables = parseTables(text ?? '');
    const free = tables.filter((y) => !list.some((x) => isSameTable(x, y)));
    const lost = list.filter((x) => !tables.some((y) => isSameTable(x, y)) && !free.some((y) => nameSimilarity(x.names, y.names) >= 0.5));
    if (lost.length) out.set(path, lost);
  }
  return out;
}

export const countOrphans = (o: Orphans) => Array.from(o.values()).reduce((n, l) => n + l.length, 0);

/** 清理失效的记录，可以撤销。返回清理了几条。 */
export async function cleanOrphans(host: StyleHost): Promise<number> {
  const found = await findOrphans(host); // 重新找一遍：检查之后笔记可能又改了
  const n = countOrphans(found);
  if (!n) return 0;
  const paths = Array.from(found.keys());
  host.history.begin(paths, 'uClean');
  for (const [path, lost] of found) {
    const rest = (host.store.tables[path] ?? []).filter((e) => !lost.includes(e));
    if (rest.length) host.store.tables[path] = rest; else delete host.store.tables[path];
  }
  host.store.requestSave(paths);
  host.tracker.refreshAll();
  if (!host.store.settings.undoToast) notify('cleanDone', { n });
  return n;
}
