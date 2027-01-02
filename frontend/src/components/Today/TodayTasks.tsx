'use client';

import { useState } from 'react';
import { CheckSquare, ChevronRight } from 'lucide-react';
import type { Goal, Task } from '@/types';
import type { FocusTarget } from '@/contexts/FocusContext';
import { TaskRow } from '@/components/Tasks/TaskRow';
import { useTaskDialogs, type TaskHandlers } from '@/components/Tasks/useTaskDialogs';
import { toDateKey } from '@/lib/dates';
import { groupTasks } from '@/lib/series';

/** How many show before "Show all". */
const SHOWN = 5;
const PRIORITY = { high: 0, medium: 1, low: 2 };

interface TodayTasksProps extends TaskHandlers {
  goals: Goal[];
  tasks: Task[];
  isMobile: boolean;
  onNavigate: (href: string) => void;
  onStartFocus: (target: FocusTarget) => void;
}

/** Today's tasks first, then overdue ones, ones without a date, and what's done. */
export function TodayTasks({ goals, tasks, isMobile, onNavigate, onStartFocus, ...handlers }: TodayTasksProps) {
  const [showAll, setShowAll] = useState(false);
  const { actions, dialogs } = useTaskDialogs({ goals, tasks, isMobile, ...handlers });

  const today = toDateKey();
  const groups = groupTasks(tasks, today);
  const byPriority = [...groups.today].sort((a, b) => PRIORITY[a.task.priority] - PRIORITY[b.task.priority]);
  const dueToday = byPriority.filter(({ task }) => task.dueDate === today);
  const overdue = byPriority
    .filter(({ task }) => task.dueDate !== today)
    .sort((a, b) => b.task.dueDate!.localeCompare(a.task.dueDate!)); // the latest first
  const rows = [
    ...dueToday,
    ...overdue,
    ...groups.upcoming.filter(({ task }) => !task.dueDate),
    ...groups.done.map(task => ({ task, others: [] })),
  ];
  const shown = showAll ? rows : rows.slice(0, SHOWN);
  const note = [
    overdue.length && `${overdue.length} overdue`,
    groups.done.length ? `${groups.done.length} of ${groups.done.length + groups.today.length} done` : groups.today.length && `${groups.today.length} to do`,
  ].filter(Boolean).join(' · ');

  return (
    <>
      {rows.length > 0 && (
        <section aria-labelledby="today-tasks" className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700">
          <div className="flex items-start justify-between gap-3 px-4 md:px-6 pt-4 md:pt-6 pb-2">
            <div className="sm:flex sm:items-baseline sm:gap-3">
              <h2 id="today-tasks" className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                <CheckSquare className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                Today&apos;s Tasks
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400">{note}</p>
            </div>
            <button
              onClick={() => onNavigate('/plan')}
              className="flex-shrink-0 text-sm text-blue-600 dark:text-blue-400 flex items-center gap-1 hover:underline"
            >
              All tasks <ChevronRight className="w-3 h-3" />
            </button>
          </div>

          <ul aria-label="Today’s tasks" className="divide-y divide-gray-100 dark:divide-gray-700 md:px-1 pb-1">
            {shown.map(({ task, others }) => (
              <TaskRow
                key={task.id}
                task={task}
                others={others}
                goal={goals.find(g => g.id === task.goalId)}
                actions={{ ...actions, onFocus: t => onStartFocus({ taskId: t.id, goalId: t.goalId, label: t.title }) }}
                heading="h3"
              />
            ))}
          </ul>

          {rows.length > SHOWN && (
            <div className="px-4 md:px-6 py-3 border-t border-gray-100 dark:border-gray-700">
              <button type="button" aria-expanded={showAll} onClick={() => setShowAll(!showAll)} className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline">
                {showAll ? 'Show fewer' : `Show all ${rows.length}`}
              </button>
            </div>
          )}
        </section>
      )}
      {dialogs}
    </>
  );
}
