import { COLORS, oneOf } from './options';

export interface RGBA { r: number; g: number; b: number; a: number }

export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/** 用户输入的色值 → 小写的 #rrggbb。认 #abc、abc、#aabbcc、aabbcc；其他返回 null。 */
export function normalizeHex(input: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.trim());
  if (!m?.[1]) return null;
  const h = m[1].toLowerCase();
  return '#' + (h.length === 3 ? h.replace(/./g, '$&$&') : h);
}

/** 颜色设置 → CSS 颜色：内置颜色用跟随主题的变量，自选颜色用十六进制。 */
export function paintOf(v: unknown): string | null {
  if (oneOf(COLORS, v)) return `var(--tt-${v})`;
  return isHex(v) ? v : null;
}

/** 解析 getComputedStyle 给出的 rgb() / rgba()。 */
export function parseColor(css: string): RGBA | null {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(css.trim());
  if (!m) return null;
  const alpha = m[4];
  const a = alpha === undefined ? 1 : parseFloat(alpha) / (alpha.endsWith('%') ? 100 : 1);
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a };
}

export function toHex(c: RGBA): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + h(c.r) + h(c.g) + h(c.b);
}

/** 把一叠半透明颜色（从上到下）合成到不透明的底色上。 */
export function flatten(layers: readonly RGBA[], base: RGBA): RGBA {
  return layers.reduceRight((under, c) => ({
    r: c.r * c.a + under.r * (1 - c.a),
    g: c.g * c.a + under.g * (1 - c.a),
    b: c.b * c.a + under.b * (1 - c.a),
    a: 1,
  }), base);
}

/** WCAG 相对亮度，0（黑）到 1（白）。 */
export function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/**
 * 自选颜色是实色，不会跟着明暗主题变，文字却会：浅黄底在深色主题下配白字就看不清。
 * 所以按底色选对比度更高的那种文字颜色，和主题无关。
 */
export function inkFor(hex: string): 'dark' | 'light' {
  const l = luminance(hex);
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? 'dark' : 'light';
}
