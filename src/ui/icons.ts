import { getIcon } from 'obsidian';

/** Lucide 给这些图标改过名字，不同版本的 Obsidian 自带的不一样：依次试，用第一个有的。 */
const RENAMED = {
  more: ['ellipsis', 'more-horizontal'],
  rows: ['rows-2', 'rows'],
  columns: ['columns-2', 'columns'],
  bars: ['chart-bar', 'bar-chart-horizontal', 'bar-chart'],
  merge: ['table-cells-merge', 'merge', 'combine'],
  split: ['table-cells-split', 'split', 'ungroup'],
} as const satisfies Record<string, readonly string[]>;

export function iconName(key: keyof typeof RENAMED): string {
  const [first, ...older] = RENAMED[key];
  return [first, ...older].find((n) => getIcon(n)) ?? first;
}
