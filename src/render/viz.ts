import { cellText } from '../markdown/inline';
import type { MergeModel } from '../markdown/merges';
import type { SourceTable } from '../markdown/parse';
import { parseNumber } from '../markdown/values';
import type { VizKind } from '../model/options';
import { colKeysOf } from '../store/keys';

/** 一个格子的数据条 / 色阶：kind 写进属性，from、to 写进 CSS 变量（百分比）。 */
export interface CellViz { kind: 'bar' | 'bar-neg' | 'heat'; from: string; to: string }

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** 色阶最浅、最深处的不透明度：太浅看不出，太深看不清字。 */
const HEAT_MIN = 0.05;
const HEAT_MAX = 0.42;

function numbersIn(tb: SourceTable, col: number): (number | null)[] {
  return tb.rows.map((r) => parseNumber(cellText(r[col] ?? ''))?.n ?? null);
}

/** 主要是数字的列（至少两个数字，且占非空格子的一半以上）。 */
export function numericColumns(tb: SourceTable): number[] {
  return tb.header.map((_, j) => j).filter((j) => {
    const nums = numbersIn(tb, j).filter((n) => n !== null).length;
    const filled = tb.rows.filter((r) => cellText(r[j] ?? '')).length;
    return nums >= 2 && nums * 2 > filled;
  });
}

function scale(kind: VizKind, lo: number, hi: number): (n: number) => CellViz {
  if (kind === 'heat') {
    const span = hi - lo;
    return (n) => ({ kind: 'heat', from: '0%', to: pct(HEAT_MIN + (span ? (n - lo) / span : 0.5) * (HEAT_MAX - HEAT_MIN)) });
  }
  // 数据条总是从 0 画起：有正有负时，0 在中间某处
  const min = Math.min(0, lo);
  const span = Math.max(0, hi) - min || 1;
  const at = (n: number) => (n - min) / span;
  return (n) => ({ kind: n < 0 ? 'bar-neg' : 'bar', from: pct(at(Math.min(0, n))), to: pct(at(Math.max(0, n))) });
}

/** 按列设置算出每个格子的数据条 / 色阶。不是数字的格子和标题行没有。 */
export function vizLookup(tb: SourceTable, kinds: Readonly<Record<string, VizKind>> | undefined, merges: MergeModel): (row: number, col: number) => CellViz | null {
  if (!kinds) return () => null;
  const columns = colKeysOf(tb).map((key, j) => {
    const kind = kinds[key];
    if (!kind) return null;
    // 被盖住的格子不算；横跨几列的格子比别人宽，数据条的长短没法比，不画
    const nums = numbersIn(tb, j).map((n, k) => {
      const m = merges.at(k + 1, j);
      return m && (!m.owner || m.region.c1 > m.region.c0) ? null : n;
    });
    const known = nums.filter((n) => n !== null);
    if (!known.length) return null;
    const draw = scale(kind, known.reduce((a, n) => Math.min(a, n)), known.reduce((a, n) => Math.max(a, n)));
    return nums.map((n) => (n === null ? null : draw(n)));
  });
  return (row, col) => (row > 0 ? columns[col]?.[row - 1] ?? null : null);
}
