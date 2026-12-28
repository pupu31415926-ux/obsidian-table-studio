/* 单元格里的行内 Markdown → 纯文字。用于导出、排序、统计和比对表头。 */

/** 链接、双链、HTML 标签 → 显示出来的文字。 */
export function mdToPlain(s: string): string {
  return s
    .replace(/!\[\[([^\]|]*)\|\d+(?:x\d+)?\]\]/g, '$1') // 图片尺寸不是文字
    .replace(/!?\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/!?\[\[([^\]]*)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '$1')
    .replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/g, '$1')
    .replace(/<\/?[a-zA-Z][^>]*>/g, ''); // 只去掉 HTML 标签，「3 < 5」这样的比较保留
}

/** 公式（和 Obsidian 的规则一样）：$ 内侧不能是空格，结尾 $ 后面不能是数字，所以「$5 和 $6」不算公式。 */
export const MATH_RE = /\$\$[^$]+\$\$|\$(?:[^\s$\\]|\\.)(?:(?:[^$\\\n]|\\.)*(?:[^\s$\\]|\\.))?\$(?!\d)/;

/** 从左到右依次认出：转义字符、行内代码、公式。它们里面的符号不是格式标记，要原样保留。 */
const VERBATIM_RE = new RegExp(/\\([!-/:-@[-`{-~])|(`+)([^`]|[^`][\s\S]*?[^`])\2(?!`)/.source + '|' + MATH_RE.source, 'g');

/** 写成 \$ 的美元符号。导出 LaTeX 时要和公式的 $ 区分开，先换成这个占位字符。 */
export const LITERAL_DOLLAR = '\uE002';
const HOLE_OPEN = '\uE000';
const HOLE_CLOSE = '\uE001';

interface PlainOptions {
  /** 保留反斜杠（斜线表头用 \ 分隔两个标题）。 */
  keepEscapes?: boolean;
  /** \$ 换成 LITERAL_DOLLAR。 */
  markDollar?: boolean;
}

export function cellPlain(s: string, opts: PlainOptions = {}): string {
  const kept: string[] = [];
  const text = s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(VERBATIM_RE, (all: string, esc: string | undefined, _ticks: string | undefined, code: string | undefined) => {
      let v = code ?? all;
      if (esc !== undefined && !opts.keepEscapes) v = esc === '$' && opts.markDollar ? LITERAL_DOLLAR : esc;
      kept.push(v);
      return HOLE_OPEN + String(kept.length - 1) + HOLE_CLOSE;
    });
  return mdToPlain(text)
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '$1')
    .replace(/(^|[^\p{L}\p{N}_])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/\*(?=[^\s*])([^*]*[^\s*])\*/g, '$1')
    .replace(/(^|[^\p{L}\p{N}_])_(?=[^\s_])([^_]*[^\s_])_(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
    .replace(/==(?=\S)([\s\S]*?\S)==/g, '$1')
    .replace(new RegExp(HOLE_OPEN + '(\\d+)' + HOLE_CLOSE, 'g'), (_, n: string) => kept[Number(n)] ?? '')
    .trim();
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** 纯文字，换行和连续空格并成一个空格。 */
export function cellText(raw: string): string {
  return oneLine(cellPlain(raw));
}

/** 斜线表头：「左下 / 右上」，用 / 或 \ 分隔（也认全角）。没有分隔符时全部放在右上。 */
export function diagonalParts(raw: string): { lower: string; upper: string } {
  const s = oneLine(cellPlain(raw, { keepEscapes: true }));
  const m = /^(.*?)\s*[/\\／＼]\s*(.*)$/.exec(s);
  return m ? { lower: m[1] ?? '', upper: m[2] ?? '' } : { lower: '', upper: s };
}
