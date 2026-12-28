import { cellText } from './inline';

/* 从文字里认出数字和日期。排序、统计、数据条共用同一套规则。 */

export interface NumberValue { n: number; pct: boolean }

const CURRENCY = '¥$€£₩₽₹₺฿';
const LEAD_RE = new RegExp(`^([+-]?)[${CURRENCY}]([+-]?)`);
const TRAIL_RE = new RegExp(`(\\d)[${CURRENCY}元円원]$`);
const PLAIN_RE = /^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/;
const SCIENTIFIC_RE = /^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i;

/**
 * 数字：允许千分位、货币符号（前后都行，也认「100 元」）、正负号、百分号（按百分比算）、
 * 科学计数法、全角数字，以及会计写法的负数 (1,234.50)。
 * 光秃秃的 (1)、(2) 多半是编号，不当负数。
 */
export function parseNumber(s: string): NumberValue | null {
  let x = s.normalize('NFKC').replace(/\s+/g, '').replace(/\u2212/g, '-');
  const accounting = /^\((.*[,.%¥$€£₩₽₹₺฿].*)\)$/.exec(x)?.[1];
  if (accounting !== undefined) x = accounting;
  const pct = x.endsWith('%');
  if (pct) x = x.slice(0, -1);
  x = x.replace(LEAD_RE, '$1$2').replace(TRAIL_RE, '$1');
  if (!PLAIN_RE.test(x) && !SCIENTIFIC_RE.test(x)) return null;
  const n = parseFloat(x.replace(/,/g, '')) * (accounting === undefined ? 1 : -1);
  return Number.isFinite(n) ? { n: pct ? n / 100 : n, pct } : null;
}

const DATE_RE = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

/** 日期：2024-03-05、2024/3/5、2024.3.5、2024年3月5日，可带时间。不存在的日期（2024-02-30）返回 null。 */
export function parseDate(s: string): number | null {
  const m = DATE_RE.exec(s.trim());
  if (!m) return null;
  const [y = 0, mo = 0, d = 0, h = 0, mi = 0, sec = 0] = m.slice(1).map((v: string | undefined) => Number(v ?? 0));
  const ms = Date.UTC(y, mo - 1, d, h, mi, sec);
  const back = new Date(ms);
  const real = back.getUTCMonth() === mo - 1 && back.getUTCDate() === d && h < 24 && mi < 60 && sec < 60;
  return real ? ms : null;
}

let collator: Intl.Collator | null = null;
function compareText(a: string, b: string): number {
  collator ??= new Intl.Collator(['zh-Hans-CN-u-co-pinyin', 'en'], { numeric: true, sensitivity: 'base' });
  return collator.compare(a, b);
}

/** 排序键。不同种类之间：数字 < 日期 < 文字；空格子无论升序降序都排最后。 */
export type SortKey =
  | { kind: 'number'; v: number }
  | { kind: 'date'; v: number }
  | { kind: 'text'; v: string }
  | { kind: 'empty' };

const KIND_ORDER = { number: 0, date: 1, text: 2, empty: 3 } as const;

export function sortKey(raw: string): SortKey {
  const s = cellText(raw);
  if (!s) return { kind: 'empty' };
  const n = parseNumber(s);
  if (n) return { kind: 'number', v: n.n };
  const d = parseDate(s);
  return d === null ? { kind: 'text', v: s } : { kind: 'date', v: d };
}

export type SortDir = 'asc' | 'desc';

export function compareKeys(a: SortKey, b: SortKey, dir: SortDir): number {
  if (a.kind === 'empty' || b.kind === 'empty') return KIND_ORDER[a.kind] === KIND_ORDER[b.kind] ? 0 : a.kind === 'empty' ? 1 : -1;
  let c = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  if (c === 0) c = a.kind === 'text' && b.kind === 'text' ? compareText(a.v, b.v) : Number(a.v) - Number(b.v);
  return dir === 'desc' ? -c : c;
}

export interface Stats { count: number; nums: number; sum: number; avg: number; min: number; max: number; pct: boolean }

/** 选中格子的统计：非空格子数，以及其中数字的求和、平均、最小、最大。 */
export function statsOf(texts: readonly string[]): Stats {
  const filled = texts.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const nums = filled.map(parseNumber).filter((x) => x !== null);
  const sum = nums.reduce((a, x) => a + x.n, 0);
  return {
    count: filled.length,
    nums: nums.length,
    sum,
    avg: nums.length ? sum / nums.length : 0,
    min: nums.reduce((a, x) => Math.min(a, x.n), Infinity),
    max: nums.reduce((a, x) => Math.max(a, x.n), -Infinity),
    pct: nums.length > 0 && nums.every((x) => x.pct),
  };
}

export function formatNumber(n: number, pct: boolean): string {
  const v = pct ? n * 100 : n;
  // 先舍入再格式化：0.1 + 0.2 显示成 0.3
  const s = Math.abs(v) >= 1e15 ? v.toExponential(4) : (Math.round(v * 1e6) / 1e6).toLocaleString(undefined, { maximumFractionDigits: 6 });
  return pct ? s + '%' : s;
}
