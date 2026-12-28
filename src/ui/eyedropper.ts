import { Component, Platform } from 'obsidian';
import { t } from '../i18n';
import type { AnyWindow } from '../dom';
import { normalizeHex, parseColor, toHex } from '../model/color';
import { colorAt } from './sample-color';
import type { WindowScope } from './window-scope';

/** 浏览器自带的取色器（桌面版 Obsidian 有）。可以取屏幕上任何地方的颜色，不需要截图。 */
interface NativeEyeDropper { open(): Promise<{ sRGBHex: string }> }
type EyeDropperWindow = AnyWindow & { EyeDropper?: new () => NativeEyeDropper };

export interface PickFrom { x: number; y: number; color: string }

/**
 * 吸管取色，返回 #rrggbb，取消时返回 null。
 * 必须在点击事件里直接调用：系统取色器只允许由用户操作打开。
 */
export async function pickColor(scope: WindowScope, from: PickFrom): Promise<string | null> {
  const { EyeDropper } = scope.win as EyeDropperWindow;
  if (EyeDropper && Platform.isDesktopApp) {
    try {
      const { sRGBHex } = await new EyeDropper().open();
      const c = parseColor(sRGBHex);
      return normalizeHex(sRGBHex) ?? (c && toHex(c));
    } catch (e) {
      if ((e as Error).name === 'AbortError') return null; // 用户按了 Esc
      console.warn('[table-studio] system eyedropper unavailable, picking inside the window instead', e);
    }
  }
  return new Promise((resolve) => {
    const picker = new WindowEyedropper(scope, from, (color) => { scope.removeChild(picker); resolve(color); });
    scope.addChild(picker);
  });
}

/**
 * 窗口内的吸管（手机、平板，以及系统取色器用不了时）：只能取 Obsidian 窗口里显示的颜色。
 * 取样环上半是新颜色，下半是现在的颜色。鼠标单击取色；触屏按住移动瞄准，松手取色。
 */
class WindowEyedropper extends Component {
  private readonly shield: HTMLElement;
  private readonly cursor: HTMLElement;
  private readonly ring: HTMLElement;
  private readonly hex: HTMLElement;
  private color = '';
  private frame = 0;
  private done = false;

  constructor(private readonly scope: WindowScope, private at: { x: number; y: number }, private readonly finish: (color: string | null) => void) {
    super();
    const { body } = scope.doc;
    this.shield = body.createDiv({ cls: 'tt-float tt-eyedropper' });
    this.cursor = body.createDiv({ cls: 'tt-float tt-ed-cursor' });
    this.cursor.createDiv({ cls: 'tt-ed-frame' });
    this.ring = this.cursor.createDiv({ cls: 'tt-ed-ring' });
    this.cursor.createDiv({ cls: 'tt-ed-cross' });
    const label = this.cursor.createDiv({ cls: 'tt-ed-label' });
    this.hex = label.createSpan({ cls: 'tt-ed-hex' });
    label.createSpan({ cls: 'tt-ed-hint', text: t(Platform.isMobile ? 'edHintTouch' : 'edHint') });
    this.ring.style.setProperty('--tt-ed-cur', (at as PickFrom).color);
  }

  override onload(): void {
    const { shield, scope } = this;
    this.registerDomEvent(shield, 'pointermove', (e) => {
      this.at = { x: e.clientX, y: e.clientY };
      this.frame ||= scope.win.requestAnimationFrame(() => this.sample());
    });
    this.registerDomEvent(shield, 'pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.button !== 0) this.end(null);
      else if (e.pointerType === 'touch') { this.at = { x: e.clientX, y: e.clientY }; this.sample(); }
      else this.pick(e);
    });
    this.registerDomEvent(shield, 'pointerup', (e) => { if (e.pointerType === 'touch') this.pick(e); });
    this.registerDomEvent(shield, 'contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); this.end(null); });
    this.registerDomEvent(scope.win, 'keydown', (e) => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.end(e.key === 'Enter' ? this.color : null);
    }, { capture: true });
    this.sample(); // 先在当前单元格的位置显示一次
  }

  private sample(): void {
    this.scope.win.cancelAnimationFrame(this.frame);
    this.frame = 0;
    const { x, y } = this.at;
    this.color = colorAt(this.scope.doc, x, y, [this.shield, this.cursor]);
    this.ring.style.setProperty('--tt-ed-new', this.color);
    this.hex.textContent = this.color.toUpperCase();
    this.cursor.setCssStyles({ transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)` });
    this.cursor.classList.toggle('is-low', y > this.scope.win.innerHeight - 110);
  }

  private pick(e: PointerEvent): void {
    e.preventDefault();
    this.at = { x: e.clientX, y: e.clientY };
    this.sample();
    this.end(this.color);
  }

  private end(color: string | null): void {
    if (this.done) return;
    this.done = true;
    this.finish(color);
  }

  override onunload(): void {
    this.scope.win.cancelAnimationFrame(this.frame);
    this.shield.remove();
    this.cursor.remove();
    this.end(null); // 窗口关闭或插件停用
  }
}
