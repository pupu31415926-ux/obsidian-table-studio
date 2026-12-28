import type { StringKey } from '../i18n';

export const ALIGNS = ['left', 'center', 'right'] as const;
export type Align = (typeof ALIGNS)[number];

/** 行距：d = Obsidian 默认，c = 舒适，s = 宽松。 */
export const DENSITIES = ['d', 'c', 's'] as const;
export type Density = (typeof DENSITIES)[number];
export const DENSITY_KEYS: Readonly<Record<Density, StringKey>> = { d: 'dD', c: 'dC', s: 'dS' };

export const STYLES = ['default', 'minimal', 'three', 'zebra', 'borderless', 'outline', 'hlines', 'vlines'] as const;
export type TableStyle = (typeof STYLES)[number];
export const STYLE_KEYS: Readonly<Record<TableStyle, StringKey>> = {
  default: 'stDefault',
  minimal: 'stMinimal',
  three: 'stThree',
  zebra: 'stZebra',
  borderless: 'stBorderless',
  outline: 'stOutline',
  hlines: 'stHlines',
  vlines: 'stVlines',
};

export const PLACES = ['auto', 'left', 'center', 'right', 'pane-left', 'pane-right'] as const;
export type Place = (typeof PLACES)[number];
export const PLACE_KEYS: Readonly<Record<Place, StringKey>> = {
  auto: 'placeAuto',
  left: 'left',
  center: 'center',
  right: 'right',
  'pane-left': 'placePaneLeft',
  'pane-right': 'placePaneRight',
};

export const VALIGNS = ['middle', 'top'] as const;
export type VAlign = (typeof VALIGNS)[number];

/** 数字列的可视化：数据条 / 色阶。 */
export const VIZ_KINDS = ['bar', 'heat'] as const;
export type VizKind = (typeof VIZ_KINDS)[number];

export const COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'] as const;
export type ColorName = (typeof COLORS)[number];
export const COLOR_KEYS: Readonly<Record<ColorName, StringKey>> = {
  gray: 'cGray',
  red: 'cRed',
  orange: 'cOrange',
  yellow: 'cYellow',
  green: 'cGreen',
  blue: 'cBlue',
  purple: 'cPurple',
  pink: 'cPink',
};

/** 某个值是不是固定选项之一（读 data.json 时用：旧版本、手改或同步冲突都可能带来意外的值）。 */
export function oneOf<T extends string>(list: readonly T[], v: unknown): v is T {
  return typeof v === 'string' && (list as readonly string[]).includes(v);
}
