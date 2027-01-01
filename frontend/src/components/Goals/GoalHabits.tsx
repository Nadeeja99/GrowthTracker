import { Repeat } from 'lucide-react';
import { Habit } from '@/types';
import { periodProgress } from '@/lib/habitSchedule';

// The habits that support a goal, and how well each was kept this week. Shown
// beside the goal's progress rather than mixed into it: milestones measure how
// far the goal has come, habits how steadily it's being worked on.
export function GoalHabits({ habits }: { habits: Habit[] }) {
  if (habits.length === 0) return null;

  return (
    <div className="pt-3 border-t border-gray-100 dark:border-gray-700">
      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Habits</span>
      <ul className="mt-2 space-y-1">
        {habits.map(habit => (
          <li key={habit.id} className="flex items-center gap-2 text-sm">
            <Repeat className="w-4 h-4 flex-shrink-0 text-gray-500 dark:text-gray-400" aria-hidden="true" />
            <span className="flex-1 truncate text-gray-800 dark:text-gray-200">{habit.name}</span>
            <span className="text-xs text-gray-500 dark:text-gray-400 flex-shrink-0">{periodProgress(habit).label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
