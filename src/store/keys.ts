import { normName, type SourceTable } from '../markdown/parse';

/*
 * 行键、列键：设置记录靠它们认出「这是哪一行 / 哪一列」。
 * 行键是整行文字归一化后的结果，太长时只留开头加哈希：data.json 不会随着表格内容变大，
 * 也不会把整行笔记内容抄进设置文件。
 */

const MAX_KEY = 64;
const HEAD = 24;
const HASHED = '\u0003';
const NTH = '\u0001';

/** cyrb53：53 位的字符串哈希。只用来区分同一张表里的行，不涉及安全。 */
function hash(s: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

function compact(k: string): string {
  return k.length <= MAX_KEY || k.includes(HASHED) ? k : k.slice(0, HEAD) + HASHED + hash(k);
}

/** 键 = 本体 + 可能有的重复序号（\u0001 加数字，见 uniqueKeys）。返回序号从哪里开始，没有序号就是末尾。 */
function nthAt(k: string): number {
  const at = k.lastIndexOf(NTH);
  return at !== -1 && /^\d+$/.test(k.slice(at + 1)) ? at : k.length;
}

/** 旧版本存的是整行文字（可能带重复序号）：转成现在的短键。已经是短键的原样返回。 */
export function upgradeKey(k: string): string {
  const at = nthAt(k);
  return compact(k.slice(0, at)) + k.slice(at);
}

/** 去掉重复序号。 */
export const bareKey = (k: string) => k.slice(0, nthAt(k));

/** 重复的键加上出现序号（第一次出现保持原样），避免内容相同的行、同名的列互相串。 */
export function uniqueKeys(keys: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return keys.map((k) => {
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return n ? k + NTH + String(n) : k;
  });
}

const HEADER_KEY = '#header';
const rowKeys = new WeakMap<SourceTable, string[]>();

/** 各行的键，不带重复序号。第 0 项代表标题行：改表头不影响它，标题行的颜色不会丢。 */
export function bareRowKeys(tb: SourceTable): string[] {
  let keys = rowKeys.get(tb);
  if (!keys) {
    keys = [HEADER_KEY, ...tb.rows.map((r) => compact(r.map(normName).join('|')))];
    rowKeys.set(tb, keys);
  }
  return keys;
}

export const rowKeysOf = (tb: SourceTable) => uniqueKeys(bareRowKeys(tb));
export const colKeysOf = (tb: SourceTable) => uniqueKeys(tb.names);
