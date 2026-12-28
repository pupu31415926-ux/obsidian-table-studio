/* 合并单元格。写法和 Sheets Extended 插件相同：格子里只写 < 与左边合并，只写 ^ 与上面合并。 */

export const MERGE_LEFT = '<';
export const MERGE_UP = '^';

/** 表格坐标里的矩形，四边都包含在内。 */
export interface Rect { r0: number; c0: number; r1: number; c1: number }

/** 一个格子在合并里的身份：owner 是显示内容的左上角，其余是被盖住的格子。 */
export interface MergeCell { region: Rect; owner: boolean }

export interface MergeModel {
  regions: readonly Rect[];
  at(row: number, col: number): MergeCell | null;
}

const NO_MERGES: MergeModel = { regions: [], at: () => null };

export const isMergeUp = (v: string) => v.trim() === MERGE_UP;
const isMark = (v: string) => { const x = v.trim(); return x === MERGE_LEFT || x === MERGE_UP; };

export const intersects = (a: Rect, b: Rect) => a.r0 <= b.r1 && a.r1 >= b.r0 && a.c0 <= b.c1 && a.c1 >= b.c0;
export const rectOf = (row: number, col: number): Rect => ({ r0: row, c0: col, r1: row, c1: col });
export const union = (a: Rect, b: Rect): Rect => ({
  r0: Math.min(a.r0, b.r0), c0: Math.min(a.c0, b.c0), r1: Math.max(a.r1, b.r1), c1: Math.max(a.c1, b.c1),
});
export const sameRect = (a: Rect, b: Rect) => a.r0 === b.r0 && a.c0 === b.c0 && a.r1 === b.r1 && a.c1 === b.c1;

/**
 * 解析合并区域。grid 是表格坐标的文字网格（每行一样长）。
 * 规则：< 不能在第一列；^ 不能在标题行，也不能把第一行数据并进标题行（HTML 里不能跨 thead / tbody）。
 * 拼不成完整矩形的标记按普通文字处理。
 */
export function mergeModel(grid: readonly (readonly string[])[]): MergeModel {
  // 绝大多数表格没有合并：先扫一遍，免得给每个格子都建索引
  if (!grid.some((r) => r.some(isMark))) return NO_MERGES;

  const cols = grid[0]?.length ?? 0;
  const key = (i: number, j: number) => i * cols + j;
  const owner: number[] = [];
  const cells = new Map<number, Rect & { count: number }>();
  grid.forEach((row, i) => row.forEach((raw, j) => {
    const v = raw.trim();
    let o = key(i, j);
    if (v === MERGE_LEFT && j > 0) o = owner[key(i, j - 1)] ?? o;
    else if (v === MERGE_UP && i > 1) o = owner[key(i - 1, j)] ?? o;
    owner[key(i, j)] = o;
    const box = cells.get(o);
    cells.set(o, { ...(box ? union(box, rectOf(i, j)) : rectOf(i, j)), count: (box?.count ?? 0) + 1 });
  }));

  const regions = new Map<number, Rect>();
  for (const [o, { count, ...r }] of cells) {
    const full = (r.r1 - r.r0 + 1) * (r.c1 - r.c0 + 1) === count;
    if (count > 1 && full && o === key(r.r0, r.c0)) regions.set(o, r);
  }
  return {
    regions: Array.from(regions.values()),
    at(i, j) {
      const k = key(i, j);
      const o = j < cols ? owner[k] : undefined;
      const region = o === undefined ? undefined : regions.get(o);
      return region ? { region, owner: o === k } : null;
    },
  };
}

/** 把矩形扩大到完整包含与它相交的合并区域。 */
export function growRect(model: MergeModel, rect: Rect): Rect {
  let r = rect;
  for (let grown = true; grown;) {
    grown = false;
    for (const g of model.regions) {
      const u = intersects(g, r) ? union(r, g) : r;
      if (!sameRect(u, r)) { r = u; grown = true; }
    }
  }
  return r;
}
