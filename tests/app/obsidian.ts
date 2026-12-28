/*
 * A small stand-in for the "obsidian" module. Menus, notices and settings are real DOM, so tests click what a user clicks.
 * Behaviour the plugin depends on (event order, detached rendering, menu closing before onClick…) follows Obsidian.
 */

export const env = {
  language: 'zh',
  apiVersion: '1.8.7',
  /** Obsidian desktop has MenuItem.setSubmenu; mobile and older versions do not. */
  submenus: false,
};

export const Platform = { isDesktop: true, isDesktopApp: true, isMobile: false };
export const getLanguage = () => env.language;

export function requireApiVersion(v: string): boolean {
  const [a, b] = [env.apiVersion, v].map((x) => x.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

let icons: Record<string, string> = {};
export function useIcons(set: Record<string, string>): void { icons = set; }
export function getIcon(name: string): SVGSVGElement | null {
  if (!Object.keys(icons).length) return document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  return icons[name] ? (new DOMParser().parseFromString(icons[name], 'text/html').body.firstElementChild as SVGSVGElement) : null;
}
export function setIcon(el: HTMLElement, name: string): void {
  el.innerHTML = icons[name] ?? `<svg class="svg-icon lucide-${name}" viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;
  el.dataset.icon = name;
}

/* ---------------- Component, Plugin ---------------- */

export class Component {
  private loaded = false;
  private readonly children = new Set<Component>();
  private cleanups: (() => void)[] = [];

  load(): void {
    if (this.loaded) return;
    this.loaded = true;
    void this.onload();
    for (const c of this.children) c.load();
  }
  onload(): void | Promise<void> { /* overridden */ }
  unload(): void {
    if (!this.loaded) return;
    this.loaded = false;
    for (const c of Array.from(this.children)) c.unload();
    this.children.clear();
    for (const f of this.cleanups.splice(0)) f();
    this.onunload();
  }
  onunload(): void { /* overridden */ }
  addChild<T extends Component>(c: T): T { this.children.add(c); if (this.loaded) c.load(); return c; }
  removeChild<T extends Component>(c: T): T { if (this.children.delete(c)) c.unload(); return c; }
  register(f: () => void): void { this.cleanups.push(f); }
  registerEvent(ref: { off(): void }): void { this.register(() => ref.off()); }
  registerDomEvent(el: EventTarget, type: string, fn: (e: never) => void, options?: AddEventListenerOptions): void {
    el.addEventListener(type, fn as EventListener, options);
    this.register(() => el.removeEventListener(type, fn as EventListener, options));
  }
}

export interface Command {
  id: string;
  name: string;
  callback?: () => void;
  checkCallback?: (checking: boolean) => boolean;
  editorCheckCallback?: (checking: boolean, editor: unknown, view: unknown) => boolean;
}

/** What the plugin sees of data.json. */
export const disk: { json: string | null; writes: number } = { json: null, writes: 0 };

export class Plugin extends Component {
  readonly postProcessors: ((el: HTMLElement, ctx: unknown) => unknown)[] = [];
  readonly commands = new Map<string, Command>();
  settingTab: SettingTab | null = null;
  constructor(readonly app: unknown, readonly manifest: unknown) { super(); }
  async loadData(): Promise<unknown> { return disk.json === null ? null : JSON.parse(disk.json); }
  async saveData(data: unknown): Promise<void> { disk.json = JSON.stringify(data); disk.writes++; }
  registerMarkdownPostProcessor(f: (el: HTMLElement, ctx: unknown) => unknown): void { this.postProcessors.push(f); }
  addCommand(c: Command): Command { this.commands.set(c.id, c); return c; }
  addSettingTab(tab: SettingTab): void { this.settingTab = tab; }
}

/* ---------------- Files and views ---------------- */

export class TFile { constructor(public path: string) {} }
export class MarkdownView { /* extended by the app */ }

/* ---------------- Menu ---------------- */

export class MenuItem {
  readonly el = document.createElement('div');
  private readonly icon = this.el.createDiv({ cls: 'menu-item-icon' });
  private readonly title = this.el.createDiv({ cls: 'menu-item-title' });
  private run: (() => void) | null = null;
  submenu: Menu | null = null;
  setSubmenu?: () => Menu;

  constructor(private readonly menu: Menu) {
    this.el.className = 'menu-item tappable';
    if (env.submenus) this.setSubmenu = () => { this.el.classList.add('has-submenu'); return (this.submenu = new Menu(menu)); };
    this.el.addEventListener('click', () => {
      if (this.el.classList.contains('is-disabled')) return;
      if (this.submenu) { const r = this.el.getBoundingClientRect(); this.submenu.showAtPosition({ x: r.right, y: r.top }, this.el.ownerDocument); return; }
      this.menu.root().hide();
      this.run?.();
    });
  }
  setTitle(s: string): this { this.title.textContent = s; return this; }
  setIcon(name: string): this { setIcon(this.icon, name); return this; }
  setChecked(on: boolean): this { this.el.classList.toggle('is-checked', on); return this; }
  setDisabled(on: boolean): this { this.el.classList.toggle('is-disabled', on); return this; }
  setSection(name: string): this { this.el.dataset.section = name; return this; }
  onClick(f: () => void): this { this.run = f; return this; }
}

export class Menu {
  private readonly dom = document.createElement('div');
  private closer: ((e: Event) => void) | null = null;
  constructor(private readonly parent: Menu | null = null) { this.dom.className = 'menu'; }
  root(): Menu { return this.parent?.root() ?? this; }
  addItem(f: (item: MenuItem) => void): this { const item = new MenuItem(this); f(item); this.dom.appendChild(item.el); return this; }
  addSeparator(): this { this.dom.createDiv({ cls: 'menu-separator' }); return this; }
  showAtPosition(pos: { x: number; y: number }, doc: Document = document): this {
    doc.body.appendChild(this.dom);
    const { innerWidth, innerHeight } = doc.defaultView!;
    this.dom.style.left = `${Math.max(0, Math.min(pos.x, innerWidth - this.dom.offsetWidth))}px`;
    this.dom.style.top = `${Math.max(0, Math.min(pos.y, innerHeight - this.dom.offsetHeight))}px`;
    this.closer = (e) => { if (!(e.target as Element).closest('.menu')) this.hide(); };
    doc.addEventListener('pointerdown', this.closer, true);
    return this;
  }
  hide(): void {
    const doc = this.dom.ownerDocument;
    if (this.closer) doc.removeEventListener('pointerdown', this.closer, true);
    for (const m of Array.from(doc.querySelectorAll('.menu'))) m.remove();
  }
}

/* ---------------- Notice ---------------- */

export class Notice {
  private readonly dom: HTMLElement;
  constructor(message: string | DocumentFragment, ms = 5000) {
    const box = document.querySelector('.notice-container') ?? document.body.createDiv({ cls: 'notice-container' });
    this.dom = box.createDiv({ cls: 'notice' });
    this.dom.append(message);
    if (ms) window.setTimeout(() => this.hide(), ms);
  }
  hide(): void { this.dom.remove(); }
}

/* ---------------- Settings ---------------- */

export abstract class SettingTab {
  containerEl = document.createElement('div');
  display(): void { /* overridden */ }
  hide(): void { this.containerEl.empty(); }
}
export class PluginSettingTab extends SettingTab { constructor(readonly app: unknown, readonly plugin: unknown) { super(); } }

class Control<V> {
  protected change: ((v: V) => unknown) | null = null;
  constructor(readonly inputEl: HTMLInputElement | HTMLSelectElement) {}
  setValue(v: V): this { if (typeof v === 'boolean') (this.inputEl as HTMLInputElement).checked = v; else this.inputEl.value = String(v); return this; }
  onChange(f: (v: V) => unknown): this {
    this.inputEl.addEventListener('change', () => f((this.inputEl.type === 'checkbox' ? (this.inputEl as HTMLInputElement).checked : this.inputEl.type === 'range' ? Number(this.inputEl.value) : this.inputEl.value) as V));
    return this;
  }
}
class Dropdown extends Control<string> {
  addOptions(o: Record<string, string>): this { for (const [value, text] of Object.entries(o)) this.inputEl.createEl('option', { value, text }); return this; }
}
class Slider extends Control<number> {
  setLimits(min: number, max: number, step: number): this { this.inputEl.setAttrs({ min, max, step }); return this; }
  setDynamicTooltip(): this { return this; }
}
class Button {
  constructor(readonly buttonEl: HTMLButtonElement) {}
  setButtonText(s: string): this { this.buttonEl.textContent = s; return this; }
  setClass(c: string): this { this.buttonEl.classList.add(c); return this; }
  setDisabled(on: boolean): this { this.buttonEl.disabled = on; return this; }
  onClick(f: () => unknown): this { this.buttonEl.addEventListener('click', () => { void f(); }); return this; }
}

export class Setting {
  readonly settingEl: HTMLElement;
  private readonly nameEl: HTMLElement;
  private readonly descEl: HTMLElement;
  private readonly controlEl: HTMLElement;
  constructor(parent: HTMLElement) {
    this.settingEl = parent.createDiv({ cls: 'setting-item' });
    const info = this.settingEl.createDiv({ cls: 'setting-item-info' });
    this.nameEl = info.createDiv({ cls: 'setting-item-name' });
    this.descEl = info.createDiv({ cls: 'setting-item-description' });
    this.controlEl = this.settingEl.createDiv({ cls: 'setting-item-control' });
  }
  setName(s: string): this { this.nameEl.textContent = s; return this; }
  setDesc(s: string): this { this.descEl.textContent = s; return this; }
  setHeading(): this { this.settingEl.classList.add('setting-item-heading'); return this; }
  addToggle(f: (c: Control<boolean>) => unknown): this { f(new Control<boolean>(this.controlEl.createEl('input', { type: 'checkbox' }))); return this; }
  addText(f: (c: Control<string>) => unknown): this { f(new Control<string>(this.controlEl.createEl('input', { type: 'text' }))); return this; }
  addDropdown(f: (c: Dropdown) => unknown): this { f(new Dropdown(this.controlEl.createEl('select'))); return this; }
  addSlider(f: (c: Slider) => unknown): this { f(new Slider(this.controlEl.createEl('input', { type: 'range' }))); return this; }
  addButton(f: (c: Button) => unknown): this { f(new Button(this.controlEl.createEl('button'))); return this; }
}
