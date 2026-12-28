import { isLang, type Lang } from '../i18n';
import { isHex } from '../model/color';
import {
  ALIGNS, DENSITIES, PLACES, STYLES, VALIGNS, VIZ_KINDS, oneOf,
  type Align, type Density, type Place, type TableStyle, type VAlign,
} from '../model/options';
import { CELL_FIELDS, COLUMN_FIELDS, ROW_FIELDS, type CellRecord, type RowRecord, type Stamped, type TableEntry } from './entry';
import { upgradeKey } from './keys';

export interface Settings {
  language: Lang | 'auto';
  enableReading: boolean;
  enableLivePreview: boolean;
  minWidth: number;
  defaultWidth: number;
  maxAutoWidth: number;
  wrap: boolean;
  headerRow: boolean;
  headerColDefault: boolean;
  style: TableStyle;
  place: Place;
  density: Density;
  valign: VAlign;
  breakout: boolean;
  breakoutMax: number;
  undoToast: boolean;
  selStats: boolean;
  crosshair: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  language: 'auto',
  enableReading: true,
  enableLivePreview: true,
  minWidth: 48,
  defaultWidth: 160,
  maxAutoWidth: 480,
  wrap: true,
  headerRow: true,
  headerColDefault: false,
  style: 'default',
  place: 'auto',
  density: 'c',
  valign: 'middle',
  breakout: false,
  breakoutMax: 100,
  undoToast: true,
  selStats: true,
  crosshair: false,
};

/** 数字设置的允许范围（设置页和读取数据时共用）。 */
export const NUMBER_LIMITS = {
  minWidth: [20, 400],
  defaultWidth: [40, 1000],
  maxAutoWidth: [100, 2000],
  breakoutMax: [50, 100],
} as const;

export type TableMap = Record<string, TableEntry[]>;

/** data.json 的内容。 */
export interface PluginData {
  settings: Settings;
  /** 笔记路径 → 这篇笔记里各张表格的设置。 */
  tables: TableMap;
  /** 颜色 / 对齐的先后序号，每设置一次加一。 */
  seq: number;
  recentColors: string[];
}

export const MAX_RECENT_COLORS = 8;

/*
 * 读取 data.json。文件可能来自旧版本、被手工改过，或在同步中合并坏了，
 * 所以每一项都检查类型：不认识的值用默认值，坏掉的记录丢掉，不让它们在后面的代码里引发错误。
 */

type Raw = Record<string, unknown>;

/** 这个版本不认识的键原样留着：多台设备上的插件版本可能不同，旧版本不能把新版本的设置抹掉。 */
function keepUnknown<T extends object>(known: T, raw: Raw, ignore: readonly string[] = []): T {
  const rest = Object.entries(raw).filter(([k]) => !(k in known) && !ignore.includes(k));
  return Object.assign(known, Object.fromEntries(rest));
}

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const toInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function readSettings(raw: Raw): Settings {
  const d = DEFAULT_SETTINGS;
  const bool = (k: keyof Settings, dflt: boolean) => (typeof raw[k] === 'boolean' ? raw[k] : dflt);
  const pick = <T extends string>(list: readonly T[], v: unknown, dflt: T) => (oneOf(list, v) ? v : dflt);
  const num = (k: keyof typeof NUMBER_LIMITS) => {
    const v = Number(raw[k]);
    const [lo, hi] = NUMBER_LIMITS[k];
    return raw[k] != null && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d[k];
  };
  return keepUnknown({
    language: isLang(raw.language) ? raw.language : 'auto',
    enableReading: bool('enableReading', d.enableReading),
    enableLivePreview: bool('enableLivePreview', d.enableLivePreview),
    minWidth: num('minWidth'),
    defaultWidth: num('defaultWidth'),
    maxAutoWidth: num('maxAutoWidth'),
    wrap: bool('wrap', d.wrap),
    headerRow: bool('headerRow', d.headerRow),
    headerColDefault: bool('headerColDefault', d.headerColDefault),
    style: pick(STYLES, raw.style, d.style),
    place: pick(PLACES, raw.place, d.place),
    density: pick(DENSITIES, raw.density, d.density),
    valign: pick(VALIGNS, raw.valign, d.valign),
    breakout: bool('breakout', d.breakout),
    breakoutMax: num('breakoutMax'),
    undoToast: bool('undoToast', d.undoToast),
    selStats: bool('selStats', d.selStats),
    crosshair: bool('crosshair', d.crosshair),
  }, raw, ['notionLook']); // 1.2 之前的旧设置
}

/** 带序号的值。最早的版本直接存字符串，或者把值放在 a 里。 */
function readStamped(raw: unknown): Stamped | null {
  if (typeof raw === 'string') return { v: raw };
  if (!isObject(raw)) return null;
  const v = raw.v ?? raw.a;
  if (typeof v !== 'string') return null;
  return toInt(raw.s) ? { v, s: raw.s } : { v };
}

function readRow(raw: unknown): RowRecord | null {
  const st = readStamped(raw);
  if (!st || !isObject(raw) || typeof raw.k !== 'string') return null;
  return { k: upgradeKey(raw.k), i: toInt(raw.i) ? raw.i : -1, ...st };
}

function readCell(raw: unknown): CellRecord | null {
  const row = readRow(raw);
  if (!row || !isObject(raw) || typeof raw.c !== 'string') return null;
  return { ...row, c: raw.c, ci: toInt(raw.ci) ? raw.ci : -1 };
}

function readList<T>(raw: unknown, read: (x: unknown) => T | null): T[] | undefined {
  const list = Array.isArray(raw) ? raw.map(read).filter((x) => x !== null) : [];
  return list.length ? list : undefined;
}

function readMap<T>(raw: unknown, read: (x: unknown) => T | null): Record<string, T> | undefined {
  if (!isObject(raw)) return undefined;
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(raw)) { const x = read(v); if (x !== null) out[k] = x; }
  return Object.keys(out).length ? out : undefined;
}

/** 读取时检查过的键：值不合法的已经丢掉，不能再当成「不认识的键」捡回来。 */
const ENTRY_KEYS = [
  'widths', 'density', 'style', 'place', 'headerRow', 'headerCol', 'breakout', 'freezeRow', 'freezeCol', 'diag', 'touched',
  ...COLUMN_FIELDS, ...ROW_FIELDS, ...CELL_FIELDS,
];

function readEntry(raw: unknown): TableEntry | null {
  if (!isObject(raw) || typeof raw.sig !== 'string') return null;
  const names = Array.isArray(raw.names) ? raw.names.map((x) => (typeof x === 'string' ? x : '')) : raw.sig.split('|');
  const e: TableEntry = {
    sig: raw.sig,
    occ: toInt(raw.occ) ? raw.occ : 0,
    dups: toInt(raw.dups) ? raw.dups : 1,
    ord: toInt(raw.ord) ? raw.ord : 0,
    names,
  };
  if (Array.isArray(raw.widths) && raw.widths.some((w) => typeof w === 'number')) {
    e.widths = raw.widths.map((w) => (typeof w === 'number' && w > 0 ? Math.round(w) : null));
  }
  for (const k of ['headerRow', 'headerCol', 'breakout', 'freezeRow', 'freezeCol', 'diag', 'touched'] as const) {
    if (typeof raw[k] === 'boolean') e[k] = raw[k];
  }
  if (oneOf(DENSITIES, raw.density)) e.density = raw.density;
  if (oneOf(STYLES, raw.style)) e.style = raw.style;
  if (oneOf(PLACES, raw.place)) e.place = raw.place;
  e.colWrap = readMap(raw.colWrap, (x) => (typeof x === 'boolean' ? x : null));
  e.colColors = readMap(raw.colColors, readStamped);
  e.colAlign = readMap(raw.colAlign, (x) => { const st = readStamped(x); return st && oneOf<Align>(ALIGNS, st.v) ? { ...st, v: st.v } : null; });
  e.colViz = readMap(raw.colViz, (x) => (oneOf(VIZ_KINDS, x) ? x : null));
  for (const f of ROW_FIELDS) e[f] = readList(raw[f], readRow);
  for (const f of CELL_FIELDS) e[f] = readList(raw[f], readCell);
  return prune(keepUnknown(e, raw, ENTRY_KEYS));
}

/** 去掉值为 undefined 的键：data.json 干净，比较快照时也不会因为「有键没值」误判成有变化。 */
export function prune<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}

export function readData(raw: unknown): PluginData {
  const src = isObject(raw) ? raw : {};
  const tables: TableMap = {};
  if (isObject(src.tables)) {
    for (const [path, list] of Object.entries(src.tables)) {
      const entries = readList(list, readEntry);
      if (entries) tables[path] = entries;
    }
  }
  return keepUnknown({
    settings: readSettings(isObject(src.settings) ? src.settings : {}),
    tables,
    seq: toInt(src.seq) ? src.seq : 0,
    recentColors: Array.isArray(src.recentColors) ? src.recentColors.filter(isHex).slice(0, MAX_RECENT_COLORS) : [],
  }, src);
}
