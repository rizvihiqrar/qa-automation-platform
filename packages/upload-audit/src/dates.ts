// Calendar helpers on plain YYYY-MM-DD strings. All arithmetic is in UTC, so a daylight saving change never moves a day.
const MS_PER_DAY = 86_400_000;

export const toTime = (day: string): number => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`Not a YYYY-MM-DD date: ${day}`);
  return Date.parse(`${day}T00:00:00Z`);
};

export const addDays = (day: string, n: number): string => new Date(toTime(day) + n * MS_PER_DAY).toISOString().slice(0, 10);

/** 0 is Sunday and 6 is Saturday. */
export const weekday = (day: string): number => new Date(toTime(day)).getUTCDay();

export const isWeekend = (day: string): boolean => weekday(day) === 0 || weekday(day) === 6;

export const daysBetween = (from: string, to: string): number => Math.round((toTime(to) - toTime(from)) / MS_PER_DAY);

export const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/** Seconds since midnight to HH:MM:SS. */
export const clock = (seconds: number): string => `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
