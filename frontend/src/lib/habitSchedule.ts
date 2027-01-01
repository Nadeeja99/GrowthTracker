// When a habit is meant to be done, and how well that was kept. A daily habit
// can be limited to chosen weekdays; the other days are planned rest and never
// count against it. Weekly and monthly habits can be done on any days, as long
// as they reach their target.
import type { Habit } from '@/types';
import { addDaysToKey, parseDateKey, toDateKey, weekStartKey } from '@/lib/dates';

type Schedule = Pick<Habit, 'frequency' | 'targetCount' | 'daysOfWeek'>;
type Completions = Array<{ date: string }>;

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

export const PERIOD = { daily: 'day', weekly: 'week', monthly: 'month' } as const;

/** One tick a day, so a target can't be higher than the days there are. */
export const MAX_TARGET = { daily: 1, weekly: 7, monthly: 28 } as const;

/** A day off for this habit. Only a daily habit with chosen days has any. */
export const isRestDay = (habit: Schedule, dateKey: string) =>
  habit.frequency === 'daily' && habit.daysOfWeek.length > 0 && !habit.daysOfWeek.includes(parseDateKey(dateKey).getDay());

/** Belongs on today's list: planned for today, or done today anyway. */
export const isForToday = (habit: Habit, todayKey = toDateKey()) =>
  habit.frequency === 'daily' && (habit.completedToday || !isRestDay(habit, todayKey));

/** "Daily", "Mon–Fri", "Mon, Wed, Fri", "Weekly", "3× a week"… */
export function scheduleLabel({ frequency, targetCount, daysOfWeek }: Schedule): string {
  if (frequency === 'daily') {
    if (!daysOfWeek.length || daysOfWeek.length === 7) return 'Daily';
    if (daysOfWeek.join() === '1,2,3,4,5') return 'Mon–Fri';
    return daysOfWeek.map(day => WEEKDAYS[day].slice(0, 3)).join(', ');
  }
  if (targetCount > 1) return `${targetCount}× a ${PERIOD[frequency]}`;
  return frequency === 'weekly' ? 'Weekly' : 'Monthly';
}

const dateKeys = (completions: Completions) => new Set(completions.map(c => c.date.slice(0, 10)));

/** The first day of the week or month `dateKey` falls in. */
const periodStart = (frequency: 'weekly' | 'monthly', dateKey: string) =>
  frequency === 'weekly' ? weekStartKey(parseDateKey(dateKey)) : `${dateKey.slice(0, 7)}-01`;

/**
 * Days in a row for a daily habit, or weeks or months in a row that reached the
 * target. Rest days are stepped over (one done anyway still counts), and a day,
 * week or month that isn't over yet doesn't break the streak.
 */
export function computeStreak(habit: Schedule, completions: Completions): number {
  const done = dateKeys(completions);
  if (!done.size) return 0;
  const today = toDateKey();
  let streak = 0;

  if (habit.frequency === 'daily') {
    const earliest = [...done].sort()[0];
    let key = done.has(today) ? today : addDaysToKey(today, -1);
    for (; key >= earliest; key = addDaysToKey(key, -1)) {
      if (done.has(key)) streak++;
      else if (!isRestDay(habit, key)) break;
    }
    return streak;
  }

  const { frequency } = habit;
  const target = Math.min(habit.targetCount, MAX_TARGET[frequency]);
  const perPeriod = new Map<string, number>();
  for (const key of done) {
    const start = periodStart(frequency, key);
    perPeriod.set(start, (perPeriod.get(start) ?? 0) + 1);
  }
  const reached = (start: string) => (perPeriod.get(start) ?? 0) >= target;
  const previous = (start: string) => periodStart(frequency, addDaysToKey(start, -1));

  let start = periodStart(frequency, today);
  if (!reached(start)) start = previous(start);
  for (; reached(start); start = previous(start)) streak++;
  return streak;
}

/** How often a habit was done so far this week (or month), against its plan. */
export function periodProgress(habit: Habit): { done: number; planned: number; label: string } {
  const today = toDateKey();
  const start = habit.frequency === 'monthly' ? periodStart('monthly', today) : periodStart('weekly', today);
  const done = [...dateKeys(habit.completions)].filter(key => key >= start && key <= today).length;
  const planned = habit.frequency === 'daily' ? habit.daysOfWeek.length || 7 : habit.targetCount;
  return { done, planned, label: `${done} of ${planned} this ${habit.frequency === 'monthly' ? 'month' : 'week'}` };
}
