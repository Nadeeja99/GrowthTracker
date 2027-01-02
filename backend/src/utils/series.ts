// A repeating set (a "series") is ordinary tasks or time blocks that were
// created together and share a seriesId. Each one can still be changed alone.
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { addDays, dateOnly, type ResolvedRange } from './dates';

/**
 * Tasks that belong to a date range. A task counts from the day it was added,
 * but a repeating one from the day it's due: adding a year of them today
 * shouldn't look like a year of work left undone today.
 */
export const tasksInRange = (range: ResolvedRange): Prisma.TaskWhereInput => ({
  OR: [
    { seriesId: null, createdAt: { gte: range.start, lt: range.endExclusive } },
    { seriesId: { not: null }, dueDate: { gte: dateOnly(range.startKey), lte: dateOnly(range.endKey) } },
  ],
});

/**
 * Tasks a person could still be expected to do. A one-time task stays overdue
 * until it's dealt with. A repeating one has a next time, so it's overdue for
 * one day, or until the next is due, and then counts as missed. The app applies
 * the same rule (missedIds in frontend/src/lib/series.ts).
 */
export async function stillToDo(userId: string, todayKey: string): Promise<Prisma.TaskWhereInput> {
  const today = dateOnly(todayKey);
  const dueToday = await prisma.task.findMany({
    where: { userId, seriesId: { not: null }, dueDate: { gte: today, lt: dateOnly(addDays(todayKey, 1)) } },
    select: { seriesId: true },
    distinct: ['seriesId'],
  });
  return {
    userId,
    status: { in: ['PENDING', 'IN_PROGRESS'] },
    OR: [
      { seriesId: null },
      { dueDate: null },
      { dueDate: { gte: today } },
      { dueDate: { gte: dateOnly(addDays(todayKey, -1)) }, seriesId: { notIn: dueToday.map(t => t.seriesId!) } },
    ],
  };
}

/**
 * Keeps only the first of each series, so one daily task can't fill a short
 * list. Expects the tasks in due-date order.
 */
export function firstOfEachSeries<T extends { seriesId: string | null }>(tasks: T[]): T[] {
  const seen = new Set<string>();
  return tasks.filter(({ seriesId }) => {
    if (!seriesId) return true;
    if (seen.has(seriesId)) return false;
    seen.add(seriesId);
    return true;
  });
}
