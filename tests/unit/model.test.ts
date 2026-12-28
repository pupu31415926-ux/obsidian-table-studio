import { test } from 'node:test';
import { ok } from 'node:assert/strict';
import { LANGUAGES, matchLang, setLang, t, type Lang } from '../../src/i18n';
import { en } from '../../src/i18n/locales/en';
import { flatten, inkFor, luminance, normalizeHex, parseColor, toHex } from '../../src/model/color';
import { mergeModel } from '../../src/markdown/merges';
import { tableCells } from '../../src/markdown/parse';
import { numericColumns, vizLookup } from '../../src/render/viz';
import { eq, first } from './helpers';

test('language codes', () => {
  eq(['zh', 'zh-TW', 'zh-HK', 'ja', 'ko', 'de', 'fr', 'es', 'pt', 'pt-BR', 'ru', 'it', ''].map(matchLang),
    ['zh', 'zh-TW', 'zh-TW', 'ja', 'ko', 'de', 'fr', 'es', 'pt-BR', 'pt-BR', 'ru', 'en', 'en']);
});

test('every translation uses the same placeholders as English and leaves nothing empty', () => {
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
  for (const lang of Object.keys(LANGUAGES) as Lang[]) {
    setLang(lang);
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      ok(t(key).trim(), `${lang}.${key} is empty`);
      eq(holes(t(key)), holes(en[key]), `${lang}.${key}`);
    }
  }
  setLang('en');
  eq(t('sortedAsc', { n: 2 }).includes('2'), true);
});

test('color values', () => {
  eq(['#ABC', 'ffcc00', ' #FFCC00 ', '#12', 'red', ''].map(normalizeHex), ['#aabbcc', '#ffcc00', '#ffcc00', null, null, null]);
  eq(parseColor('rgba(10, 20, 30, 50%)'), { r: 10, g: 20, b: 30, a: 0.5 });
  eq(parseColor('rgb(1 2 3 / 0.25)'), { r: 1, g: 2, b: 3, a: 0.25 });
  eq(toHex(flatten([{ r: 0, g: 0, b: 0, a: 0.5 }], { r: 255, g: 255, b: 255, a: 1 })), '#808080');
});

test('text on a custom color always has a contrast of at least 4.5 : 1', () => {
  const ink = { dark: luminance('#000000'), light: luminance('#ffffff') };
  for (let n = 0; n < 4096; n += 7) {
    const hex = normalizeHex(n.toString(16).padStart(3, '0'))!;
    const [a, b] = [luminance(hex), ink[inkFor(hex)]].sort((x, y) => y - x);
    ok((a + 0.05) / (b + 0.05) >= 4.5, `${hex}: ${(a + 0.05) / (b + 0.05)}`);
  }
});

test('data bars start at zero, negative numbers grow the other way', () => {
  const tb = first('| a | b | c |\n|---|---|---|\n| x | 50 | -10 |\n| y | 100 | 30 |\n| z | n/a | |');
  eq(numericColumns(tb), [1, 2]);
  const viz = vizLookup(tb, { b: 'bar', c: 'bar' }, mergeModel(tableCells(tb)));
  eq([viz(0, 1), viz(1, 1), viz(2, 1), viz(3, 1), viz(1, 0)], [null, { kind: 'bar', from: '0.0%', to: '50.0%' }, { kind: 'bar', from: '0.0%', to: '100.0%' }, null, null]);
  eq([viz(1, 2), viz(2, 2)], [{ kind: 'bar-neg', from: '0.0%', to: '25.0%' }, { kind: 'bar', from: '25.0%', to: '100.0%' }]);
});

test('cells merged across columns get no bar, their width cannot be compared', () => {
  const tb = first('| a | b |\n|---|---|\n| 50 | x |\n| 100 | < |');
  const viz = vizLookup(tb, { a: 'bar' }, mergeModel(tableCells(tb)));
  eq([viz(1, 0)?.to, viz(2, 0)], ['100.0%', null]);
});

test('color scale runs from the smallest to the largest number', () => {
  const tb = first('| a |\n|---|\n| 5 |\n| 10 |\n| 15 |');
  const viz = vizLookup(tb, { a: 'heat' }, mergeModel(tableCells(tb)));
  eq([1, 2, 3].map((i) => viz(i, 0)?.to), ['5.0%', '23.5%', '42.0%']);
  const same = first('| a |\n|---|\n| 5 |\n| 5 |');
  eq(vizLookup(same, { a: 'heat' }, mergeModel(tableCells(same)))(1, 0)?.to, '23.5%', 'all equal: the middle of the scale');
});
