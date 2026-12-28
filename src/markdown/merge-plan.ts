import type { StringKey } from '../i18n';
import { growRect, intersects, mergeModel, rectOf, sameRect, union, type Rect } from './merges';
import { tableCells, type SourceTable } from './parse';

/** 选中的格子能不能合并 / 取消合并。 */
export interface MergePlan {
  rect: Rect;
  canMerge: boolean;
  /** 不能合并的原因（选中了不止一格、却合并不了时才有）。 */
  reason: StringKey | null;
  canUnmerge: boolean;
  /** 除了左上角，别的格子里也有内容：要问用户怎么处理。 */
  hasOther: boolean;
}

/** cells 是表格坐标 [行, 列]。 */
export function planMerge(tb: SourceTable, cells: readonly (readonly [number, number])[]): MergePlan | null {
  const grid = tableCells(tb);
  const model = mergeModel(grid);
  const regionAt = (i: number, j: number) => model.at(i, j)?.region ?? rectOf(i, j);
  const picked = cells.filter(([i, j]) => i < grid.length && j < tb.cols);
  const [first, ...rest] = picked.map(([i, j]) => regionAt(i, j));
  if (!first) return null;
  const rect = growRect(model, rest.reduce(union, first));

  const touched = model.regions.filter((g) => intersects(g, rect));
  const plan: MergePlan = { rect, canMerge: false, reason: null, canUnmerge: touched.length > 0, hasOther: false };
  // 选中的只是一格，或者就是一个已经合并的格子
  if (sameRect(rect, regionAt(rect.r0, rect.c0))) return plan;

  const selected = [first, ...rest];
  for (let i = rect.r0; i <= rect.r1; i++) {
    for (let j = rect.c0; j <= rect.c1; j++) {
      // 每一格都要被选中，或者属于一个有格子被选中的合并区域；否则选中的不是矩形
      if (!selected.some((g) => intersects(g, rectOf(i, j)))) return { ...plan, reason: 'mergeNotRect' };
      const covered = model.at(i, j)?.owner === false;
      if (!covered && (i !== rect.r0 || j !== rect.c0) && grid[i]?.[j]?.trim()) plan.hasOther = true;
    }
  }
  if (rect.r0 === 0 && rect.r1 > 0) return { ...plan, reason: 'mergeHeader' };
  return { ...plan, canMerge: true };
}

export const areaOf = (r: Rect) => (r.r1 - r.r0 + 1) * (r.c1 - r.c0 + 1);
