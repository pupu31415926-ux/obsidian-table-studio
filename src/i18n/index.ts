import { getLanguage } from 'obsidian';
import { de } from './locales/de';
import { en } from './locales/en';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { ja } from './locales/ja';
import { ko } from './locales/ko';
import { ptBR } from './locales/pt-BR';
import { ru } from './locales/ru';
import { zh } from './locales/zh';
import { zhTW } from './locales/zh-TW';

export type StringKey = keyof typeof en;
/** 每种语言都必须译全：缺一条，编译就不通过。 */
export type Strings = Record<StringKey, string>;

const TABLES = { en, zh, 'zh-TW': zhTW, ja, ko, de, fr, es, 'pt-BR': ptBR, ru } satisfies Record<string, Strings>;
export type Lang = keyof typeof TABLES;

export const LANGUAGES: Readonly<Record<Lang, string>> = {
  en: 'English',
  zh: '简体中文',
  'zh-TW': '繁體中文',
  ja: '日本語',
  ko: '한국어',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  'pt-BR': 'Português (Brasil)',
  ru: 'Русский',
};

export function isLang(v: unknown): v is Lang {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(TABLES, v);
}

/** Obsidian 的语言代码 → 插件支持的语言，没有的用英文。 */
export function matchLang(code: string): Lang {
  const l = code.toLowerCase();
  if (/^zh[-_](tw|hk|mo|hant)/.test(l)) return 'zh-TW';
  if (l.startsWith('pt')) return 'pt-BR';
  const two = l.slice(0, 2);
  return isLang(two) ? two : 'en';
}

let current: Strings = en;

/** 切换界面语言。'auto' 表示跟随 Obsidian。 */
export function setLang(choice: Lang | 'auto'): void {
  current = TABLES[choice === 'auto' ? matchLang(getLanguage()) : choice];
}

export type Vars = Readonly<Record<string, string | number>>;

export function t(key: StringKey, vars?: Vars): string {
  const s = current[key];
  return vars ? s.replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name]) : all)) : s;
}
