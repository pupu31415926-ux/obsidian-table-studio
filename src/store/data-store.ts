import type { Plugin } from 'obsidian';
import { isHex } from '../model/color';
import { MAX_RECENT_COLORS, readData, type PluginData, type Settings, type TableMap } from './data';

const SAVE_DELAY = 400;
const LAZY_SAVE_DELAY = 3000;
const MAX_REMOVED = 200;

/** data.json 的读取、延迟保存，以及和其他设备的合并。 */
export class DataStore {
  data: PluginData = readData(null);
  private timer = 0;
  /** 还没存盘的改动：哪些笔记的表格设置，以及插件设置 / 最近颜色。 */
  private readonly dirtyNotes = new Set<string>();
  private dirtyCore = false;
  /** 刚删除的笔记的设置，见 noteRemoved。 */
  private readonly removed = new Map<string, TableMap[string]>();

  constructor(private readonly plugin: Plugin) {}

  get settings(): Settings { return this.data.settings; }
  get tables(): TableMap { return this.data.tables; }

  async load(): Promise<void> {
    this.data = readData(await this.plugin.loadData());
  }

  /**
   * 稍后存盘。notes：改了哪些笔记的表格设置；null 表示改的是插件设置。
   * lazy：打字时行的对应关系更新得很频繁，攒几秒存一次就够，免得不停触发同步。
   */
  requestSave(notes: string | readonly string[] | null, lazy = false): void {
    if (notes === null) this.dirtyCore = true;
    else for (const p of typeof notes === 'string' ? [notes] : notes) this.dirtyNotes.add(p);
    if (lazy && this.timer) return;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { void this.save(); }, lazy ? LAZY_SAVE_DELAY : SAVE_DELAY);
  }

  get hasPendingSave(): boolean { return this.timer !== 0; }

  async save(): Promise<void> {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.dirtyNotes.clear();
    this.dirtyCore = false;
    await this.plugin.saveData(this.data);
  }

  /**
   * data.json 被其他设备（Obsidian Sync、iCloud、Git…）更新了：读进新内容，而不是等下次保存时把它盖掉。
   * 本机还没来得及存盘的改动保留本机的（按笔记）。返回有没有读到新内容。
   */
  async mergeExternal(): Promise<boolean> {
    let raw: unknown;
    try { raw = await this.plugin.loadData(); } catch { return false; } // 同步到一半的文件：忽略，等下一次通知
    if (typeof raw !== 'object' || raw === null) return false;
    const mine = this.data;
    const next = readData(raw);
    for (const p of this.dirtyNotes) {
      const list = mine.tables[p];
      if (list) next.tables[p] = list; else delete next.tables[p];
    }
    if (this.dirtyCore) { next.settings = mine.settings; next.recentColors = mine.recentColors; }
    next.seq = Math.max(next.seq, mine.seq);
    this.data = next;
    return true;
  }

  /** 每次设置对齐 / 颜色时递增，用来判断谁是最后设置的。 */
  nextSeq(): number {
    return ++this.data.seq;
  }

  rememberColor(hex: string): void {
    if (!isHex(hex)) return;
    const c = hex.toLowerCase();
    this.data.recentColors = [c, ...this.data.recentColors.filter((x) => x.toLowerCase() !== c)].slice(0, MAX_RECENT_COLORS);
    this.requestSave(null);
  }

  /** 笔记或文件夹改名。返回改动过的「旧路径 → 新路径」。 */
  noteRenamed(from: string, to: string): Map<string, string> {
    const moved = new Map<string, string>();
    for (const [path, list] of Object.entries(this.tables)) {
      if (path !== from && !path.startsWith(from + '/')) continue;
      const next = to + path.slice(from.length);
      delete this.tables[path];
      this.tables[next] = list;
      moved.set(path, next);
    }
    if (moved.size) this.requestSave([...moved.keys(), ...moved.values()]);
    return moved;
  }

  noteRemoved(path: string): void {
    const list = this.tables[path];
    if (!list) return;
    this.removed.set(path, list);
    const oldest = this.removed.keys().next();
    if (this.removed.size > MAX_REMOVED && !oldest.done) this.removed.delete(oldest.value);
    delete this.tables[path];
    this.requestSave(path);
  }

  /** 有些同步工具更新文件是「先删除再新建」：同一路径的笔记回来了，就把刚才删掉的设置放回去。 */
  noteCreated(path: string): boolean {
    const list = this.removed.get(path);
    if (!list) return false;
    this.removed.delete(path);
    if (this.tables[path]) return false;
    this.tables[path] = list;
    this.requestSave(path);
    return true;
  }
}
