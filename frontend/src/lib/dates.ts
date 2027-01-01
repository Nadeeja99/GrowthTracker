// A "date key" is a calendar day in the user's local time zone as YYYY-MM-DD.
// Never derive one with `toISOString()`: that yields the UTC day, which is a
// different day for part of every day anywhere outside UTC.

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// `new Date('YYYY-MM-DD')` parses as UTC midnight; this returns local midnight.
export function parseDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** The Sunday that starts the week containing `date` (weeks run Sunday to Saturday). */
export function weekStartKey(date: Date = new Date()): string {
  return toDateKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay()));
}

/** `key` moved by whole days. */
export function addDaysToKey(key: string, days: number): string {
  const date = parseDateKey(key);
  date.setDate(date.getDate() + days);
  return toDateKey(date);
}

/** A duration in minutes, the short way: "45m", "1h", "1h 25m". */
export function lengthLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return [hours && `${hours}h`, minutes % 60 && `${minutes % 60}m`].filter(Boolean).join(' ');
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Whether something from `start` to `end` ("HH:MM") takes up any of the hour from `hour`:00. */
export function overlapsHour(start: string, end: string, hour: number): boolean {
  const from = minutesOf(start);
  // An end at or before the start is midnight or later.
  const to = minutesOf(end) > from ? minutesOf(end) : 24 * 60;
  return from < (hour + 1) * 60 && to > hour * 60;
}

/** Whole calendar days from today to `key`; negative once it has passed. */
export const daysUntil = (key: string, today = toDateKey()): number =>
  Math.round((parseDateKey(key.slice(0, 10)).getTime() - parseDateKey(today).getTime()) / 86_400_000);

/** "Overdue by 2 days", "Due today", "Due tomorrow", "Due in 2 days", then `date`. */
export function dueLabel(key: string, date: string, today = toDateKey()): string {
  const days = daysUntil(key, today);
  if (days < 0) return `Overdue by ${-days} ${days === -1 ? 'day' : 'days'}`;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return days === 2 ? 'Due in 2 days' : date;
}
