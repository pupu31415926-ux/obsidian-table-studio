import { deepStrictEqual } from 'node:assert/strict';
import { editTableIn, type TableEdit } from '../../src/markdown/edit';
import { parseTables, type SourceTable } from '../../src/markdown/parse';

export const eq: <T>(got: T, want: T, message?: string) => void = deepStrictEqual;
export const first = (md: string): SourceTable => parseTables(md)[0];
/** Rewrites the first table and returns the whole note. */
export const edit = (md: string, change: TableEdit): string => editTableIn(md, first(md), change)!.text;
export const lines = (md: string, from = 0, to?: number) => md.split('\n').slice(from, to);
export const firstCells = (md: string) => lines(md, 2).map((l) => l.split('|')[1]?.trim());
