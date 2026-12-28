/* The DOM helpers Obsidian adds to every window (see "global" in obsidian.d.ts). Only the ones the plugin uses. */

type Info = { cls?: string | string[]; text?: string; attr?: Record<string, unknown>; type?: string; value?: string; placeholder?: string; href?: string } | string;

function make(doc: Document, tag: string, info?: Info, then?: (el: HTMLElement) => void): HTMLElement {
  const o = typeof info === 'string' ? { cls: info } : info ?? {};
  const el = doc.createElement(tag);
  if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(' ') : o.cls;
  if (o.text !== undefined) el.textContent = o.text;
  for (const k of ['type', 'value', 'placeholder', 'href'] as const) if (o[k] !== undefined) el.setAttribute(k, o[k]);
  if (o.value !== undefined) (el as HTMLInputElement).value = o.value;
  for (const [k, v] of Object.entries(o.attr ?? {})) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  then?.(el);
  return el;
}

export function installDomHelpers(win: Window & typeof globalThis): void {
  const define = (proto: object, props: Record<string, unknown>) => {
    for (const [k, value] of Object.entries(props)) Object.defineProperty(proto, k, { configurable: true, writable: true, value });
  };
  const getter = (proto: object, name: string, get: (this: Node) => unknown) => Object.defineProperty(proto, name, { configurable: true, get });

  // As in Obsidian: a document has no ownerDocument, so its own .doc and .win are those of the main window
  getter(win.Node.prototype, 'doc', function () { return this.ownerDocument ?? document; });
  getter(win.Node.prototype, 'win', function () { return (this.ownerDocument ?? document).defaultView; });
  const create = function (this: Node, tag: string, info?: Info, then?: (el: HTMLElement) => void) {
    const el = make(this.nodeType === 9 ? (this as Document) : this.ownerDocument!, tag, info);
    this.appendChild(el);
    then?.(el);
    return el;
  };
  define(win.Node.prototype, {
    createEl: create,
    createDiv(this: Node, info?: Info, then?: (el: HTMLElement) => void) { return create.call(this, 'div', info, then); },
    createSpan(this: Node, info?: Info, then?: (el: HTMLElement) => void) { return create.call(this, 'span', info, then); },
    empty(this: Node) { while (this.lastChild) this.lastChild.remove(); },
    detach(this: Node) { this.parentNode?.removeChild(this); },
    appendText(this: Node, s: string) { this.appendChild(this.ownerDocument!.createTextNode(s)); },
  });
  define(win.Element.prototype, {
    setAttr(this: Element, k: string, v: unknown) { if (v === null) this.removeAttribute(k); else this.setAttribute(k, String(v)); },
    setAttrs(this: Element, o: Record<string, unknown>) { for (const [k, v] of Object.entries(o)) this.setAttribute(k, String(v)); },
    findAll(this: Element, s: string) { return Array.from(this.querySelectorAll(s)); },
  });
  define(win.HTMLElement.prototype, {
    setCssStyles(this: HTMLElement, o: Partial<CSSStyleDeclaration>) { Object.assign(this.style, o); },
  });
  Object.assign(win, {
    createEl: (tag: string, info?: Info, then?: (el: HTMLElement) => void) => make(win.document, tag, info, then),
    createDiv: (info?: Info, then?: (el: HTMLElement) => void) => make(win.document, 'div', info, then),
    createSpan: (info?: Info, then?: (el: HTMLElement) => void) => make(win.document, 'span', info, then),
    createFragment: (then?: (f: DocumentFragment) => void) => { const f = win.document.createDocumentFragment(); then?.(f); return f; },
  });
}
