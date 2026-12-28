// Every sentence the validator can print, in one place. The docs generator calls these same
// functions to write the "Common Errors" section, so a page can never describe a message the
// validator does not print.
import type { Column } from './spec.ts';

export type RuleName =
  | 'required' | 'maxLength' | 'number' | 'integer' | 'min' | 'max' | 'date'
  | 'oneOf' | 'lookup' | 'notZero' | 'unique' | 'columns' | 'quote';

export const RULES: RuleName[] = [
  'required', 'maxLength', 'number', 'integer', 'min', 'max', 'date', 'oneOf', 'lookup', 'notZero', 'unique', 'columns', 'quote',
];

const q = (c: Column): string => `Column "${c.name}"`;

export const messages = {
  required: (c: Column) => `${q(c)} is required but is empty.`,
  maxLength: (c: Column) => `${q(c)} is longer than ${c.maxLength} characters.`,
  number: (c: Column) => `${q(c)} must be a number.`,
  integer: (c: Column) => `${q(c)} must be a whole number.`,
  min: (c: Column) => `${q(c)} must be at least ${c.min}.`,
  max: (c: Column) => `${q(c)} must be at most ${c.max}.`,
  date: (c: Column) => `${q(c)} must be a real date written as ${c.dateFormat}.`,
  oneOf: (c: Column) => `${q(c)} must be one of: ${(c.oneOf ?? []).join(', ')}.`,
  lookup: (c: Column) => `${q(c)} is not in the lookup file ${c.lookup?.file.split(/[\\/]/).pop()} (column ${c.lookup?.column}).`,
  notZero: (c: Column) => `${q(c)} must not be zero.`,
  unique: (c: Column, firstRow: number | string) => `${q(c)} repeats the value on row ${firstRow}.`,
  columns: (expected: number, found: number | string) => `The row has ${found} column${found === 1 ? '' : 's'} but the spec has ${expected}.`,
  quote: () => 'A quoted value is never closed, so the rest of the file was read as part of it.',
};

/** The sentences one column can produce, in a fixed order, for the docs. */
export function columnMessages(c: Column): Array<{ rule: RuleName; text: string }> {
  const out: Array<{ rule: RuleName; text: string }> = [];
  if (c.required) out.push({ rule: 'required', text: messages.required(c) });
  if (c.maxLength !== undefined) out.push({ rule: 'maxLength', text: messages.maxLength(c) });
  if (c.type === 'number') out.push({ rule: 'number', text: messages.number(c) });
  if (c.type === 'integer') out.push({ rule: 'integer', text: messages.integer(c) });
  if (c.min !== undefined) out.push({ rule: 'min', text: messages.min(c) });
  if (c.max !== undefined) out.push({ rule: 'max', text: messages.max(c) });
  if (c.type === 'date') out.push({ rule: 'date', text: messages.date(c) });
  if (c.oneOf) out.push({ rule: 'oneOf', text: messages.oneOf(c) });
  if (c.lookup) out.push({ rule: 'lookup', text: messages.lookup(c) });
  if (c.notZero) out.push({ rule: 'notZero', text: messages.notZero(c) });
  if (c.unique) out.push({ rule: 'unique', text: messages.unique(c, 'N') });
  return out;
}
