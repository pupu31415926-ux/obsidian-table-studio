import { test } from 'node:test';
import { looseText, parseTables, tableAtLine } from '../../src/markdown/parse';
import { cellIndexAt, cellStartCh, linePrefix, replaceCells, splitRow } from '../../src/markdown/row';
import { mdToPlain } from '../../src/markdown/inline';
import { eq, first } from './helpers';

const TABLE = '\n| a | b |\n|---|---|\n| 1 | 2 |\n';

test('finds tables, skips front matter and code blocks, numbers tables with equal headers', () => {
  const md = '---\ntitle: x\n---\n# Hi\n| Name | Age |\n| --- | :-: |\n| a | [[l\\|x]] |\n\n```\n| not | table |\n| --- | --- |\n```\n\n> [!note]\n> | A | B |\n> |---|---|\n> | 1 | 2 |\n\n| Name | Age |\n|---|---|\n| dup | 3 |\n';
  const tables = parseTables(md);
  eq(tables.map((t) => [t.start, t.end, t.header, t.occ, t.dups]), [
    [4, 6, ['Name', 'Age'], 0, 2], [14, 16, ['A', 'B'], 0, 1], [18, 20, ['Name', 'Age'], 1, 2],
  ]);
  eq(tables[0].aligns, [null, 'center']);
  eq(tables[0].rows, [['a', '[[l|x]]']]);
});

test('code fences: inline code, quotes, tildes, longer fences', () => {
  eq(parseTables('```inline``` text\n' + TABLE).length, 1, '```code``` on one line opens nothing');
  eq(parseTables('> ```\n> open\n' + TABLE).length, 1, 'a code block in a quote ends with the quote');
  eq(parseTables('```js\n' + TABLE + '\n```\n' + TABLE).length, 1);
  eq(parseTables('~~~ a`b\n' + TABLE + '\n~~~\n').length, 0);
  eq(parseTables('```\n> ```\n' + TABLE + '\n```\n').length, 0, 'a quoted ``` does not end the block');
  eq(parseTables('````\n```\n' + TABLE + '\n````\n').length, 0, 'three backticks do not end a block opened with four');
});

test('the table ends where Obsidian ends it', () => {
  eq(first('| a | b |\n|---|---|\n| 1 | 2 |\n# Heading with | pipe\n').rows.length, 1);
  eq(first('| a | b |\n|---|---|\n| 1 | 2 |\n- item | x\n').rows.length, 1);
  eq(first('| a | b |\n|---|---|\n| 1 | 2 |\n```\nx | y\n```\n').rows.length, 1);
  eq(first('> | a | b |\n> |---|---|\n> | 1 | 2 |\n| 3 | 4 |\n').rows.length, 1, 'leaving the quote ends the table');
  eq(first('| a | b |\n|---|---|\n| 1 | 2 |\n3 | 4\n').rows, [['1', '2'], ['3', '4']], 'a row does not need outer pipes');
});

test('byte order mark and CRLF', () => {
  eq(parseTables('\uFEFF---\na: 1\n---\n' + TABLE).length, 1, 'front matter is recognized behind a BOM');
  eq(first('| a | b |\r\n|---|---|\r\n| 1 | 2 |\r\n').rows, [['1', '2']]);
});

test('cells split at every unescaped pipe, exactly like Obsidian', () => {
  eq(splitRow('| a | [[x\\|y]] | c |'), ['a', '[[x|y]]', 'c']);
  // Obsidian needs \| inside links, code and formulas too; protecting them here would shift every column after them
  eq(splitRow('| $|x|$ | `a|b` |'), ['$', 'x', '$', '`a', 'b`']);
  eq(splitRow('a | b'), ['a', 'b']);
  eq(splitRow('| a |  |'), ['a', '']);
});

test('cursor position ↔ cell', () => {
  eq([cellIndexAt('| a | b\\|c | d |', 8), cellIndexAt('> | a | b |', 7), cellIndexAt('a | b', 4), cellIndexAt('| a | b |', 99)], [1, 1, 1, 1]);
  eq([cellStartCh('| a | b\\|c | d |', 2), cellStartCh('> | a | b |', 1)], [13, 8]);
});

test('replaceCells changes only the cells it is given', () => {
  eq(replaceCells('|  a  |   b|c   |', new Map([[1, 'x|y']])), '|  a  | x\\|y |c   |');
  eq(replaceCells('| a | b | extra | more |', new Map([[0, 'z']])), '| z | b | extra | more |');
  eq(replaceCells('| a |', new Map([[2, 'c']])), '| a |  | c |', 'short rows are filled up');
  eq(replaceCells('a | b', new Map([[1, 'c']])), '| a | c |');
});

test('prefixes of quotes and lists', () => {
  eq([linePrefix('> - | a |'), linePrefix('>> | a |'), linePrefix('  \t| a |')], ['> ', '>> ', '  \t']);
});

test('header text matches what is rendered', () => {
  eq(looseText(mdToPlain('[[note|别名]]')), '别名');
  eq(looseText(mdToPlain('**Total** (*€*)')), 'total');
});

test('table at a line, with slack', () => {
  const tables = parseTables('x\n' + TABLE + '\ny\n');
  eq([tableAtLine(tables, 0), tableAtLine(tables, 3)?.start, tableAtLine(tables, 5), tableAtLine(tables, 5, 1)?.start], [null, 2, null, 2]);
});
