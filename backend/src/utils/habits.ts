import type { HabitFrequency } from '@prisma/client';
import { addDays, weekdayOf } from './dates';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Whether a daily habit is planned on `dateKey`. No chosen days means every day. */
export const isPlannedOn = (daysOfWeek: number[], dateKey: string) =>
  daysOfWeek.length === 0 || daysOfWeek.includes(weekdayOf(dateKey));

/** How many days from `startKey` to `endKey` (inclusive) a daily habit is planned for. */
export function plannedDays(daysOfWeek: number[], startKey: string, endKey: string): number {
  let count = 0;
  for (let key = startKey; key <= endKey; key = addDays(key, 1)) {
    if (isPlannedOn(daysOfWeek, key)) count++;
  }
  return count;
}

/** A habit's schedule for the AI, so planned rest days aren't read as misses. */
export function habitPlan(habit: { frequency: HabitFrequency; targetCount: number; daysOfWeek: number[] }) {
  return {
    frequency: habit.frequency,
    plannedDays: habit.daysOfWeek.length ? habit.daysOfWeek.map(day => DAY_NAMES[day]) : undefined,
    timesPerPeriod: habit.frequency === 'DAILY' ? undefined : habit.targetCount,
  };
}
