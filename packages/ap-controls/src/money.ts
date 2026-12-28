// Money is whole cents and quantities are whole units, so nothing is ever added as a decimal.
export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

export const MAX_QTY = 9_999_999;
export const MAX_PRICE_CENTS = 99_999_999;

/** "12.50", "12.5" and "12" are 1250, 1250 and 1200 cents. Anything else (sign, currency sign, comma, a third decimal, exponent, NaN) is refused. */
export function parseCents(text: string, where: string): number {
  const t = text.trim();
  const m = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) throw new InputError(`${where}: "${text}" is not an amount like 12.50 (digits, an optional point and up to 2 decimals, no sign or currency symbol).`);
  const cents = Number(m[1]) * 100 + (m[2] === undefined ? 0 : Number(m[2].padEnd(2, '0')));
  if (cents > MAX_PRICE_CENTS) throw new InputError(`${where}: "${text}" is more than ${formatCents(MAX_PRICE_CENTS)}.`);
  return cents;
}

/** A whole number of units, 0 to 9,999,999. */
export function parseWhole(text: string, where: string, max = MAX_QTY): number {
  const t = text.trim();
  if (!/^\d{1,7}$/.test(t)) throw new InputError(`${where}: "${text}" is not a whole number.`);
  const n = Number(t);
  if (n > max) throw new InputError(`${where}: "${text}" is more than ${max}.`);
  return n;
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
