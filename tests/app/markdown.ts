/* Just enough Markdown to lay a note out the way Obsidian does. Deliberately independent from the plugin's own parser. */

export interface Block { kind: 'table' | 'callout' | 'heading' | 'p' | 'code'; from: number; to: number; text: string }

const isSeparator = (s: string | undefined) => s !== undefined && s.includes('-') && s.includes('|') && /^[\s|:-]+$/.test(s);
const isTableAt = (lines: string[], i: number) => (lines[i] ?? '').includes('|') && isSeparator(lines[i + 1]);

export function blocksOf(text: string): Block[] {
  const lines = text.split('\n');
  const out: Block[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    let end = i;
    let kind: Block['kind'] = 'p';
    if (!line.trim()) { i++; continue; }
    if (line.startsWith('```')) {
      kind = 'code';
      do end++; while (end < lines.length - 1 && !lines[end].startsWith('```'));
    } else if (line.startsWith('>')) {
      kind = 'callout';
      while ((lines[end + 1] ?? '').startsWith('>')) end++;
    } else if (isTableAt(lines, i)) {
      kind = 'table';
      while ((lines[end + 1] ?? '').includes('|')) end++;
    } else if (/^#+ /.test(line)) kind = 'heading';
    else while (lines[end + 1]?.trim() && !isTableAt(lines, end + 1) && !/^(#+ |>|```)/.test(lines[end + 1])) end++;
    out.push({ kind, from: i, to: end, text: lines.slice(i, end + 1).join('\n') });
    i = end + 1;
  }
  return out;
}

function cellsOf(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((x) => x.trim().replace(/\\\|/g, '|'));
}

export function inlineInto(el: HTMLElement, text: string): void {
  for (const part of text.split(/(\*\*[^*]+\*\*|\[\[[^\]]+\]\]|`[^`]+`|<br>)/)) {
    if (part.startsWith('**')) el.createEl('strong', { text: part.slice(2, -2) });
    else if (part.startsWith('[[')) el.createEl('a', { cls: 'internal-link', text: part.slice(2, -2).split('|').pop() });
    else if (part.startsWith('`')) el.createEl('code', { text: part.slice(1, -1) });
    else if (part === '<br>') el.createEl('br');
    else if (part) el.append(part);
  }
}

/** Cells hold their text directly in reading view, and inside .table-cell-wrapper in Live Preview. */
export function tableEl(doc: Document, text: string, live: boolean): HTMLTableElement {
  const [head, sep, ...body] = text.split('\n').map((l) => cellsOf(l.replace(/^>\s?/, '')));
  const table = doc.createElement('table');
  const aligns = sep.map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : ''));
  const row = (parent: HTMLElement, tag: 'th' | 'td', cells: string[]) => {
    const tr = parent.createEl('tr');
    head.forEach((_, j) => {
      const cell = tr.createEl(tag, live ? { attr: { dir: 'ltr' } } : {});
      if (aligns[j]) cell.style.textAlign = aligns[j];
      inlineInto(live ? cell.createDiv({ cls: 'table-cell-wrapper' }) : cell, cells[j] ?? '');
    });
  };
  row(table.createEl('thead'), 'th', head);
  const tbody = table.createEl('tbody');
  for (const cells of body) row(tbody, 'td', cells);
  return table;
}

export function blockEl(doc: Document, b: Block): HTMLElement {
  const el = doc.createElement('div');
  el.className = `el-${b.kind === 'callout' ? 'blockquote' : b.kind === 'heading' ? 'h2' : b.kind}`;
  switch (b.kind) {
    case 'table': el.append(tableEl(doc, b.text, false)); break;
    case 'heading': el.createEl('h2', { text: b.text.replace(/^#+ /, '') }); break;
    case 'code': el.createEl('pre').createEl('code', { text: b.text.split('\n').slice(1, -1).join('\n') }); break;
    case 'p': inlineInto(el.createEl('p'), b.text.replace(/\n/g, ' ')); break;
    case 'callout': {
      const [title, ...rest] = b.text.split('\n').map((l) => l.replace(/^>\s?/, ''));
      const box = el.createDiv({ cls: 'callout' });
      box.createDiv({ cls: 'callout-title', text: title.replace(/^\[![^\]]+\]\s*/, '') });
      const content = box.createDiv({ cls: 'callout-content' });
      for (const inner of blocksOf(rest.join('\n'))) content.append(...Array.from(blockEl(doc, inner).childNodes));
    }
  }
  return el;
}
