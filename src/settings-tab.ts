import { PluginSettingTab, Setting, requireApiVersion, type SettingDefinitionItem } from 'obsidian';
import { cleanOrphans, countOrphans, findOrphans } from './actions/orphans';
import { LANGUAGES, t } from './i18n';
import type TableStudioPlugin from './main';
import { DENSITIES, DENSITY_KEYS, PLACES, PLACE_KEYS, STYLES, STYLE_KEYS } from './model/options';
import { NUMBER_LIMITS, type Settings } from './store/data';

type Key = keyof Settings;
type KeyOf<T> = { [K in Key]: Settings[K] extends T ? K : never }[Key];

/** 设置页的一项。 */
type Item = { name: string; desc?: string } & (
  | { kind: 'toggle'; key: KeyOf<boolean> }
  | { kind: 'choice'; key: KeyOf<string>; options: Record<string, string> }
  | { kind: 'number' | 'slider'; key: keyof typeof NUMBER_LIMITS }
  | { kind: 'custom'; render: (setting: Setting) => void }
);

interface Group { heading?: string; items: Item[] }

const SLIDER_STEP = 5;

const optionsOf = <T extends string>(list: readonly T[], label: (x: T) => string) => Object.fromEntries(list.map((x) => [x, label(x)]));

/**
 * 设置页。内容只在 groups() 里描述一次：
 * Obsidian 1.13 起由 getSettingDefinitions() 交给 Obsidian 渲染（可以搜索），更早的版本由 display() 自己画。
 */
export class SettingsTab extends PluginSettingTab {
  constructor(private readonly plugin: TableStudioPlugin) {
    super(plugin.app, plugin);
    if (requireApiVersion('1.11.0')) this.icon = 'table';
  }

  private groups(): Group[] {
    const toggle = (key: KeyOf<boolean>, name: string, desc?: string): Item => ({ kind: 'toggle', key, name, desc });
    const choice = (key: KeyOf<string>, options: Record<string, string>, name: string, desc: string): Item => ({ kind: 'choice', key, options, name, desc });
    return [
      { items: [
        choice('language', { auto: t('langAuto'), ...LANGUAGES }, t('langSet'), t('langSetDesc')),
      ] },
      { heading: t('secLook'), items: [
        choice('style', optionsOf(STYLES, (x) => t(STYLE_KEYS[x])), t('styleSet'), t('styleSetDesc')),
        choice('place', optionsOf(PLACES, (x) => t(PLACE_KEYS[x])), t('placeSet'), t('placeSetDesc')),
        toggle('breakout', t('breakoutSet'), t('breakoutSetDesc')),
        { kind: 'slider', key: 'breakoutMax', name: t('breakoutMaxSet'), desc: t('breakoutMaxDesc') },
        toggle('headerRow', t('headerRowSet'), t('headerRowSetDesc')),
        toggle('headerColDefault', t('headerColSet'), t('headerColSetDesc')),
        choice('density', optionsOf(DENSITIES, (x) => t(DENSITY_KEYS[x])), t('densitySet'), t('densitySetDesc')),
        choice('valign', { middle: t('vaMiddle'), top: t('vaTop') }, t('valignSet'), t('valignSetDesc')),
        toggle('wrap', t('wrap'), t('wrapDesc')),
      ] },
      { heading: t('secInteract'), items: [
        toggle('selStats', t('selStatsSet'), t('selStatsDesc')),
        toggle('crosshair', t('crosshairSet'), t('crosshairDesc')),
        toggle('undoToast', t('undoToastSet'), t('undoToastDesc')),
      ] },
      { heading: t('secWidth'), items: [
        { kind: 'number', key: 'minWidth', name: t('minW'), desc: t('minWDesc') },
        { kind: 'number', key: 'defaultWidth', name: t('defW'), desc: t('defWDesc') },
        { kind: 'number', key: 'maxAutoWidth', name: t('maxW'), desc: t('maxWDesc') },
      ] },
      { heading: t('secGeneral'), items: [
        toggle('enableReading', t('enableReading')),
        toggle('enableLivePreview', t('enableLive')),
      ] },
      { heading: t('secData'), items: [
        { kind: 'custom', name: t('clear'), desc: t('clearDesc', { n: this.plugin.tables.count() }), render: (s) => this.renderClear(s) },
        { kind: 'custom', name: t('cleanSet'), desc: t('cleanIdle'), render: (s) => this.renderClean(s) },
      ] },
    ];
  }

  /* ---------------- 读写 ---------------- */

  override getControlValue(key: string): unknown {
    return this.plugin.store.settings[key as Key];
  }

  override setControlValue(key: string, value: unknown): void {
    const { plugin } = this;
    Object.assign(plugin.store.settings, { [key]: value });
    plugin.store.requestSave(null);
    switch (key as Key) {
      case 'undoToast': if (!value) plugin.hideNotice(); return; // 和表格的样子无关
      case 'language':
        plugin.languageChanged();
        this.redraw();
        return;
      case 'crosshair': if (!value) plugin.crosshair.clear(); break;
    }
    plugin.tracker.refreshAll();
  }

  private redraw(): void {
    // 1.13 起的版本由 Obsidian 按最新的定义重画
    const { update } = this as { update?: () => void };
    if (update) update.call(this); else this.display();
  }

  /* ---------------- 1.13 起：交给 Obsidian 渲染 ---------------- */

  override getSettingDefinitions(): SettingDefinitionItem[] {
    return this.groups().flatMap(({ heading, items }): SettingDefinitionItem[] => {
      const defs = items.map((x) => this.definition(x));
      return heading ? [{ type: 'group', heading, items: defs }] : defs;
    });
  }

  private definition(x: Item) {
    const { name, desc } = x;
    switch (x.kind) {
      case 'toggle': return { name, desc, control: { type: 'toggle' as const, key: x.key } };
      case 'choice': return { name, desc, control: { type: 'dropdown' as const, key: x.key, options: x.options } };
      case 'custom': return { name, desc, render: x.render };
      case 'number':
      case 'slider': {
        const [min, max] = NUMBER_LIMITS[x.key];
        return x.kind === 'slider'
          ? { name, desc, control: { type: 'slider' as const, key: x.key, min, max, step: SLIDER_STEP } }
          : { name, desc, control: { type: 'number' as const, key: x.key, min, max, step: 1 } };
      }
    }
  }

  /* ---------------- 1.13 之前：自己画 ---------------- */

  override display(): void {
    this.containerEl.empty();
    for (const { heading, items } of this.groups()) {
      if (heading) new Setting(this.containerEl).setName(heading).setHeading();
      for (const x of items) this.draw(new Setting(this.containerEl).setName(x.name).setDesc(x.desc ?? ''), x);
    }
  }

  private draw(setting: Setting, x: Item): void {
    const s = this.plugin.store.settings;
    switch (x.kind) {
      case 'custom': x.render(setting); break;
      case 'toggle': setting.addToggle((c) => c.setValue(s[x.key]).onChange((v) => this.setControlValue(x.key, v))); break;
      case 'choice': setting.addDropdown((c) => c.addOptions(x.options).setValue(s[x.key]).onChange((v) => this.setControlValue(x.key, v))); break;
      case 'slider': {
        const [min, max] = NUMBER_LIMITS[x.key];
        setting.addSlider((c) => {
          c.setLimits(min, max, SLIDER_STEP).setValue(s[x.key]).onChange((v) => this.setControlValue(x.key, v));
          // 旧版本要这样才会显示当前的数值，新版本总是显示
          (c as { setDynamicTooltip?: () => void }).setDynamicTooltip?.();
        });
        break;
      }
      case 'number': setting.addText((c) => { this.drawNumber(c.inputEl, x.key); }); break;
    }
  }

  private drawNumber(input: HTMLInputElement, key: keyof typeof NUMBER_LIMITS): void {
    const now = () => String(this.plugin.store.settings[key]);
    const [min, max] = NUMBER_LIMITS[key];
    input.setAttrs({ type: 'number', min, max, step: 1 });
    input.value = now();
    input.addEventListener('input', () => {
      const n = Number(input.value);
      if (input.value.trim() && Number.isInteger(n) && n >= min && n <= max) this.setControlValue(key, n);
    });
    // 填了超出范围的数不会生效：离开输入框时换回正在用的值，免得看着像改成功了
    input.addEventListener('blur', () => { input.value = now(); });
  }

  /* ---------------- 数据 ---------------- */

  private renderClear(setting: Setting): void {
    setting.addButton((b) => b.setButtonText(t('clearBtn')).setClass('mod-warning').onClick(() => {
      this.plugin.style.resetEverything();
      setting.setDesc(t('clearDesc', { n: this.plugin.tables.count() }));
    }));
  }

  /** 失效的设置记录。检查要读取笔记，所以点了才查；查到了，按钮变成「清理」。 */
  private renderClean(setting: Setting): void {
    setting.addButton((b) => {
      let found = 0;
      const run = async (): Promise<void> => {
        if (found) { await cleanOrphans(this.plugin); found = 0; } else {
          setting.setDesc(t('cleanChecking'));
          found = countOrphans(await findOrphans(this.plugin));
        }
        setting.setDesc(found ? t('cleanDesc', { n: found }) : t('cleanNone'));
        b.setButtonText(t(found ? 'cleanBtn' : 'cleanScan'));
      };
      b.setButtonText(t('cleanScan')).onClick(async () => {
        b.setDisabled(true);
        try { await run(); } finally { b.setDisabled(false); }
      });
    });
  }
}
