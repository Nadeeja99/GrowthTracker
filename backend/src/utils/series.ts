// A repeating set (a "series") is ordinary tasks or time blocks that were
// created together and share a seriesId. Each one can still be changed alone.
import type { Prisma } from '@prisma/client';
import { dateOnly, type ResolvedRange } from './dates';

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
