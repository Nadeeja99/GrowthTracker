// Time for finished tasks that nobody timed: their estimate stands in for it.
import { prisma } from '../../config/database';
import { dateKeyInZone } from '../../utils/dates';

export interface TaskTime { goalId: string | null; at: Date; ms: number }

/**
 * Estimates of the tasks finished in a period, for their goals' hours. A task
 * worked on with the focus timer, or in a completed time block, is left out:
 * that time is counted already. The app applies the same rule (estimatedWork in
 * frontend/src/lib/goalMapper.ts).
 */
export async function estimatedTaskTime(userId: string, timezone: string, from: Date, to: Date): Promise<TaskTime[]> {
  const tasks = await prisma.task.findMany({
    where: {
      userId,
      status: 'COMPLETED',
      completedAt: { gte: from, lt: to },
      goalId: { not: null },
      estimatedTime: { gt: 0 },
      OR: [{ actualTime: null }, { actualTime: { lte: 0 } }],
    },
    select: { id: true, goalId: true, seriesId: true, dueDate: true, completedAt: true, estimatedTime: true },
  });
  if (!tasks.length) return [];

  const blocks = await prisma.schedule.findMany({
    where: {
      userId,
      goalId: { not: null },
      AND: [
        { OR: [{ status: 'COMPLETED' }, { focusSessions: { some: {} } }] },
        { OR: [{ taskId: { in: tasks.map(t => t.id) } }, { task: { seriesId: { in: tasks.flatMap(t => t.seriesId ?? []) } } }] },
      ],
    },
    select: { taskId: true, startTime: true, task: { select: { seriesId: true } } },
  });
  const blocked = new Set(blocks.map(b => b.taskId));
  // Recurring blocks all link to one task of a repeating set, so the others go by the day.
  const onDay = new Set(blocks.flatMap(b => (b.task?.seriesId ? [`${b.task.seriesId} ${dateKeyInZone(b.startTime, timezone)}`] : [])));

  return tasks
    .filter(t => !blocked.has(t.id) && !(t.seriesId && t.dueDate && onDay.has(`${t.seriesId} ${t.dueDate.toISOString().slice(0, 10)}`)))
    .map(t => ({ goalId: t.goalId, at: t.completedAt!, ms: t.estimatedTime! * 60_000 }));
}
