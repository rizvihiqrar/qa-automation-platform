import { InputError } from './validate.ts';

// Calendar helpers on plain YYYY-MM-DD strings. All arithmetic is in UTC, so a daylight saving change never moves a day.
// Business-day maths is explicit: a business day is a day that is not a Saturday, not a Sunday and not in the holiday list.
const MS_PER_DAY = 86_400_000;
const MAX_SCAN = 4000;
export const MIN_YEAR = 1900;
export const MAX_YEAR = 2200;

/** The time of a real YYYY-MM-DD date, or null for anything else (2026-02-30, 2026-2-3, "soon", blank). */
export function parseDay(text: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const t = Date.parse(`${text}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  const year = Number(text.slice(0, 4));
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  return new Date(t).toISOString().slice(0, 10) === text ? t : null;
}

function real(day: string): number {
  const t = parseDay(day);
  if (t === null) throw new Error(`Not a real YYYY-MM-DD date: ${day}`);
  return t;
}

export function addDays(day: string, n: number): string {
  const out = new Date(real(day) + n * MS_PER_DAY).toISOString().slice(0, 10);
  if (parseDay(out) === null) throw new InputError(`The date ${out} is outside the years ${MIN_YEAR} to ${MAX_YEAR}.`);
  return out;
}

/** 0 is Sunday, 6 is Saturday. */
export const weekday = (day: string): number => new Date(real(day)).getUTCDay();

export const isWeekend = (day: string): boolean => weekday(day) === 0 || weekday(day) === 6;

export const isBusinessDay = (day: string, holidays: ReadonlySet<string>): boolean => !isWeekend(day) && !holidays.has(day);

export function firstBusinessDayOnOrAfter(day: string, holidays: ReadonlySet<string>): string {
  let d = day;
  for (let i = 0; i < MAX_SCAN; i += 1) {
    if (isBusinessDay(d, holidays)) return d;
    d = addDays(d, 1);
  }
  throw new Error('No business day found: the holiday list covers every day.');
}

/** The date of business day n of the close. Business day 1 is the first business day on or after the close start. */
export function businessDayDate(start: string, n: number, holidays: ReadonlySet<string>): string {
  if (!Number.isInteger(n) || n < 1) throw new Error(`A business day number starts at 1, not ${n}.`);
  let d = firstBusinessDayOnOrAfter(start, holidays);
  let found = 1;
  for (let i = 0; found < n; i += 1) {
    if (i > MAX_SCAN) throw new Error('No business day found: the holiday list covers every day.');
    d = addDays(d, 1);
    if (isBusinessDay(d, holidays)) found += 1;
  }
  return d;
}

/** How many business days of the close have passed up to and including `day` (0 before the close starts). */
export function businessDaysThrough(start: string, day: string, holidays: ReadonlySet<string>): number {
  const first = firstBusinessDayOnOrAfter(start, holidays);
  if (real(day) < real(first)) return 0;
  let n = 0;
  const end = real(day);
  for (let t = real(first); t <= end; t += MS_PER_DAY) {
    const w = new Date(t).getUTCDay();
    if (w !== 0 && w !== 6 && !holidays.has(new Date(t).toISOString().slice(0, 10))) n += 1;
  }
  return n;
}
