// The tolerances and the warning window, from a small JSON file. Every number defaults to 0 except the warning window.
import { InputError } from './money.ts';

export interface Config {
  /** Units of difference that still count as equal (quantity ordered, received and invoiced). */
  quantityTolerance: number;
  /** Cents per unit that the invoice price may differ from the PO price. */
  priceToleranceCents: number;
  /** A vendor whose insurance ends within this many days is held. */
  expiryWarningDays: number;
}

export const DEFAULT_CONFIG: Config = { quantityTolerance: 0, priceToleranceCents: 0, expiryWarningDays: 30 };

const KEYS = {
  quantity_tolerance: 'quantityTolerance',
  price_tolerance_cents: 'priceToleranceCents',
  expiry_warning_days: 'expiryWarningDays',
} as const;

export function wholeSetting(value: unknown, name: string, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) throw new InputError(`${name} must be a whole number from 0 to ${max}.`);
  return value;
}

const LIMITS: Record<keyof Config, number> = { quantityTolerance: 9_999_999, priceToleranceCents: 99_999_999, expiryWarningDays: 3650 };

export function parseConfig(text: string, label = 'the config'): Config {
  let data: unknown;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    throw new InputError(`${label} is not valid JSON.`);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new InputError(`${label} must be a JSON object such as {"quantity_tolerance": 1}.`);
  const out: Config = { ...DEFAULT_CONFIG };
  for (const [key, value] of Object.entries(data)) {
    if (!Object.hasOwn(KEYS, key)) throw new InputError(`${label} has an unknown setting "${key}". Known settings: ${Object.keys(KEYS).join(', ')}.`);
    const field = KEYS[key as keyof typeof KEYS];
    out[field] = wholeSetting(value, `${label}: ${key}`, LIMITS[field]);
  }
  return out;
}
