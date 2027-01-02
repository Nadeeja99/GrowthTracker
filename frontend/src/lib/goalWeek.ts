// What was done towards a goal this week, counted from its linked tasks and
// habits. Shown beside the goal's hours, never mixed into them.
import type { Habit, Task } from '@/types';
import { addDaysToKey, weekStartKey } from '@/lib/dates';
import { periodProgress } from '@/lib/habitSchedule';

export interface WeekCount { done: number; planned: number }

/** Tasks due this week (Sunday to Saturday), and times each habit was planned. A missed task still counts as planned. */
export function goalWeek(goalId: string, tasks: Task[], habits: Habit[]): { tasks: WeekCount; habits: WeekCount } {
  const start = weekStartKey();
  const end = addDaysToKey(start, 6);
  const due = tasks.filter(t => t.goalId === goalId && !!t.dueDate && t.dueDate >= start && t.dueDate <= end);
  // A monthly habit has no plan for a single week.
  const kept = habits.filter(h => h.goalId === goalId && h.frequency !== 'monthly').map(periodProgress);
  return {
    tasks: { done: due.filter(t => t.status === 'completed').length, planned: due.length },
    habits: {
      // Extra days on one habit don't make up for another.
      done: kept.reduce((sum, h) => sum + Math.min(h.done, h.planned), 0),
      planned: kept.reduce((sum, h) => sum + h.planned, 0),
    },
  };
}
