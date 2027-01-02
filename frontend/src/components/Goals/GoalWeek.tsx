import type { Habit, Task } from '@/types';
import { goalWeek } from '@/lib/goalWeek';

/** "This week   Tasks 2 of 3 · Habits 4 of 6", leaving out whichever the goal has none of. */
export function GoalWeek({ goalId, tasks, habits }: { goalId: string; tasks: Task[]; habits: Habit[] }) {
  const week = goalWeek(goalId, tasks, habits);
  const counts = ([['Tasks', week.tasks], ['Habits', week.habits]] as const).filter(([, count]) => count.planned > 0);
  if (!counts.length) return null;

  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="font-medium text-gray-700 dark:text-gray-300">This week</span>
      <span className="text-right text-gray-600 dark:text-gray-300 tabular-nums">
        {counts.map(([name, { done, planned }]) => `${name} ${done} of ${planned}`).join(' · ')}
      </span>
    </div>
  );
}
