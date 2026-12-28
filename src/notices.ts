import { Notice } from 'obsidian';
import { t, type StringKey, type Vars } from './i18n';

export function notify(key: StringKey, vars?: Vars, ms?: number): void {
  new Notice(t(key, vars), ms);
}

/** 找不到表格对应的源码时提示，并返回 null。 */
export function orUnresolved<T>(loc: T | null): T | null {
  if (loc === null) notify('unresolved');
  return loc;
}

/** 右下角带一个链接的提示，比如「已更改背景色 · 撤销」。同时只留最新的一条。 */
export class ActionNotice {
  private notice: Notice | null = null;

  show(text: string, action: string, onClick: () => void): void {
    this.hide();
    this.notice = new Notice(createFragment((f) => {
      f.appendText(`${text} · `);
      const link = f.createEl('a', { cls: 'tt-undo-link', text: action, href: '#' });
      link.addEventListener('click', (e) => { e.preventDefault(); onClick(); });
    }), 5000);
  }

  hide(): void {
    this.notice?.hide();
    this.notice = null;
  }
}
