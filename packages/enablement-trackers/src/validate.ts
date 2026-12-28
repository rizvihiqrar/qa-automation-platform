// Small checks for values read from JSON or CSV. Every failure is an InputError that names where it happened,
// because a wrong file must stop the run (exit 2) and never look like a clean one.
export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
export const MAX_TEXT = 200;

export function asObject(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InputError(`${where} must be an object.`);
  return value as Record<string, unknown>;
}

export function asArray(value: unknown, where: string, max = 1000): unknown[] {
  if (!Array.isArray(value)) throw new InputError(`${where} must be a list.`);
  if (value.length > max) throw new InputError(`${where} has ${value.length} entries; the limit is ${max}.`);
  return value;
}

/** Reads an own property only, so a key such as "constructor" or "toString" is never found on the prototype. */
export function own(o: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(o, key) ? o[key] : undefined;
}

export function asText(value: unknown, where: string, opts: { required?: boolean; max?: number } = {}): string {
  const required = opts.required ?? true;
  if (value === undefined || value === null) {
    if (required) throw new InputError(`${where} is missing.`);
    return '';
  }
  if (typeof value !== 'string') throw new InputError(`${where} must be text.`);
  const t = value.trim();
  if (required && t === '') throw new InputError(`${where} is blank.`);
  if (t.length > (opts.max ?? MAX_TEXT)) throw new InputError(`${where} is longer than ${opts.max ?? MAX_TEXT} characters.`);
  return t;
}

export function asId(value: unknown, where: string): string {
  const t = asText(value, where, { max: 40 });
  if (!ID_PATTERN.test(t)) throw new InputError(`${where} "${t}" is not a valid id (letters, digits, dot, dash and underscore, starting with a letter or digit, up to 40 characters).`);
  return t;
}

export function asWhole(value: unknown, where: string, lo: number, hi: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < lo || value > hi) throw new InputError(`${where} must be a whole number from ${lo} to ${hi}.`);
  return value;
}

export function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    throw new InputError(`${label} is not valid JSON.`);
  }
}

/** Refuses any key in `o` that is not in `allowed`, so a typo never passes silently. */
export function onlyKeys(o: Record<string, unknown>, allowed: readonly string[], where: string): void {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) throw new InputError(`${where} has an unknown field "${k}". Allowed: ${allowed.join(', ')}.`);
}

export const esc = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export interface Finding {
  rule: string;
  key: string;
  message: string;
}
