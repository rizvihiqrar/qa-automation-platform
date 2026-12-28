// Calendar helpers on plain YYYY-MM-DD strings. All arithmetic is in UTC, so a daylight saving change never moves a day.
const MS_PER_DAY = 86_400_000;

/** The time of a real YYYY-MM-DD date, or null for anything else (2026-02-30, 2026-2-3, "soon", blank). */
export function parseDay(text: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const t = Date.parse(`${text}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString().slice(0, 10) === text ? t : null;
}

export const isRealDay = (text: string): boolean => parseDay(text) !== null;

/** Whole days from one real date to another (negative when `to` is earlier). Throws on a date that is not real. */
export function daysBetween(from: string, to: string): number {
  const a = parseDay(from);
  const b = parseDay(to);
  if (a === null || b === null) throw new Error(`Not a real YYYY-MM-DD date: ${a === null ? from : to}`);
  return Math.round((b - a) / MS_PER_DAY);
}

export function addDays(day: string, n: number): string {
  const t = parseDay(day);
  if (t === null) throw new Error(`Not a real YYYY-MM-DD date: ${day}`);
  return new Date(t + n * MS_PER_DAY).toISOString().slice(0, 10);
}
