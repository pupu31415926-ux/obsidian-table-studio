import { App, type Mode, type View } from './app';
import { installDomHelpers } from './dom-helpers';
import { blockEl, blocksOf } from './markdown';
import * as obsidian from './obsidian';

/* window.ob: what the tests use to drive the miniature Obsidian from outside the page. */

type PluginClass = new (app: App, manifest: unknown) => obsidian.Plugin;

installDomHelpers(window);
const app = new App();
let PluginModule: PluginClass | null = null;

const ob = {
  app,
  env: obsidian.env,
  platform: obsidian.Platform,
  disk: obsidian.disk,
  useIcons: obsidian.useIcons,
  get plugin() { return app.plugin; },

  /** Loads main.js the way Obsidian does: a CommonJS module that gets "obsidian" from require(). */
  async start(code?: string): Promise<void> {
    if (code) {
      const module = { exports: {} as { default: PluginClass } };
      const require = (id: string) => { if (id === 'obsidian') return obsidian; throw new Error(`the plugin asked for "${id}"`); };
      // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
      new Function('require', 'module', 'exports', code)(require, module, module.exports);
      PluginModule = module.exports.default;
    }
    const plugin = new PluginModule!(app, { id: 'table-studio' });
    app.plugin = plugin;
    // Obsidian awaits onload(); Component.load() alone would not
    const onload = plugin.onload.bind(plugin);
    let ready: void | Promise<void> = undefined;
    plugin.onload = () => (ready = onload());
    plugin.load();
    await ready;
  },
  stop(): void { app.plugin?.unload(); app.plugin = null; },

  note(path: string, text: string): void { app.vault.write(path, text); },
  text(path = 'note.md'): string { return app.vault.files.get(path)!.text; },
  open(path: string, mode: Mode, win?: Window): View { return app.open(path, mode, win); },

  popout(): Window {
    const win = window.open('about:blank', '_blank', 'width=900,height=600')! as Window & typeof globalThis;
    for (const s of Array.from(document.querySelectorAll('style'))) win.document.head.append(win.document.importNode(s, true));
    win.document.body.className = document.body.className;
    const ws = win.document.createElement('div');
    ws.className = 'workspace';
    win.document.body.append(ws);
    installDomHelpers(win);
    app.workspace.trigger('window-open', {}, win);
    return win;
  },
  closePopout(win: Window): void {
    for (const v of app.workspace.views.filter((x) => x.containerEl.ownerDocument === win.document)) app.close(v);
    app.workspace.trigger('window-close', {}, win);
    win.close();
  },

  /** Export to PDF: the whole note is rendered off-page, without section info; Obsidian waits for the returned promises. */
  async print(path = 'note.md'): Promise<HTMLElement> {
    const root = document.createElement('div');
    root.className = 'markdown-preview-view markdown-rendered';
    for (const b of blocksOf(ob.text(path))) root.append(blockEl(document, b));
    await Promise.all(app.postProcess(root, { sourcePath: path, getSectionInfo: () => null }));
    document.body.createDiv({ cls: 'print' }).append(root);
    return root;
  },

  commands(): string[] {
    const v = app.workspace.active;
    return Array.from(app.plugin!.commands.values())
      .filter((c) => c.callback ?? c.checkCallback?.(true) ?? (v?.getMode() === 'source' && c.editorCheckCallback?.(true, v.editor, v)))
      .map((c) => c.id);
  },
  run(id: string): void {
    const c = app.plugin!.commands.get(id)!;
    const v = app.workspace.active;
    if (c.callback) c.callback(); else if (c.checkCallback) c.checkCallback(false); else c.editorCheckCallback!(false, v!.editor, v);
  },

  settings(): HTMLElement {
    const tab = app.plugin!.settingTab!;
    document.querySelector('.modal')?.remove();
    document.body.createDiv({ cls: 'modal' }).append(tab.containerEl);
    tab.display();
    return tab.containerEl;
  },

  errors: [] as string[],
};

window.addEventListener('error', (e) => ob.errors.push(e.message));
window.addEventListener('unhandledrejection', (e) => ob.errors.push(String(e.reason)));
Object.assign(window, { ob });
export type Ob = typeof ob;
