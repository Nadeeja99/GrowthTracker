'use client';

import { useState } from 'react';
import { CalendarClock, CalendarPlus, CheckSquare, ChevronDown, CircleSlash, Edit, Eye, Repeat, Square, Timer, Trash2 } from 'lucide-react';
import type { Goal, Task } from '@/types';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { cn } from '@/lib/utils';
import { daysUntil, dueLabel, toDateKey } from '@/lib/dates';
import { scheduleLabel } from '@/lib/habitSchedule';
import { shortDate, weekdaysOf } from '@/lib/series';

export interface TaskActions {
  onToggle: (task: Task) => void;
  onToggleSubTask: (taskId: string, subTaskId: string, completed: boolean) => void;
  onOpen: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  onMissed: (task: Task) => void;
  onMove: (task: Task, date: string) => void;
  /** The day it can be moved to in one tap, if any. */
  moveFor: (task: Task) => { label: string; date: string } | null;
  onSchedule?: (task: Task) => void;
  onFocus?: (task: Task) => void;
}

const TOGGLE = 'inline-flex items-center gap-0.5 text-blue-600 dark:text-blue-400 hover:underline';

function Tick({ done, label, onClick, small }: { done: boolean; label: string; onClick: () => void; small?: boolean }) {
  const size = small ? 'w-4 h-4' : 'w-5 h-5';
  return (
    <button type="button" aria-label={`Mark "${label}" as ${done ? 'not done' : 'done'}`} aria-pressed={done} onClick={onClick} className="flex-shrink-0 -m-2 p-2">
      {done
        ? <CheckSquare className={cn(size, 'text-emerald-500')} />
        : <Square className={cn(size, 'text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400')} />}
    </button>
  );
}

/** When it's due, only as much as the section it's in doesn't already say. */
function DueText({ task, missed }: { task: Task; missed: boolean }) {
  if (task.status === 'completed') {
    const on = task.completedAt && toDateKey(new Date(task.completedAt));
    return on && on !== toDateKey() ? <span>Done {shortDate(on)}</span> : null;
  }
  if (!task.dueDate) return <span>{missed ? 'Missed' : 'No due date'}</span>;
  if (missed) return <span>Missed {shortDate(task.dueDate)}</span>;
  const days = daysUntil(task.dueDate);
  if (days < 0) return <span className="font-medium text-red-600 dark:text-red-400">{dueLabel(task.dueDate, '')}</span>;
  if (days === 0) return null;
  return <span className={cn(days === 1 && 'font-medium text-gray-700 dark:text-gray-200')}>{days === 1 ? 'Tomorrow' : shortDate(task.dueDate)}</span>;
}

/**
 * One task on two lines: what it is, then its goal, date and progress. A
 * repeating task keeps its other dates behind a toggle; with `missed`, they're
 * the other ones missed.
 */
export function TaskRow({ task, others = [], missed = false, goal, actions, heading: Heading = 'h4' }: {
  task: Task; others?: Task[]; missed?: boolean; goal?: Goal; actions: TaskActions; heading?: 'h3' | 'h4';
}) {
  const [showDates, setShowDates] = useState(false);
  const [showSubTasks, setShowSubTasks] = useState(false);
  const done = task.status === 'completed';
  const today = toDateKey();
  const otherDates = `${others.length} more`;
  const subTasksDone = task.subtasks.filter(st => st.completed).length;

  const menu = (item: Task, name: string) => {
    const open = item.status !== 'completed' && !missed;
    const move = actions.moveFor(item);
    return <ActionMenu
      label={`Actions for ${name}`}
      actions={[
        { label: 'Details', icon: <Eye className="w-4 h-4" />, onSelect: () => actions.onOpen(item) },
        ...(open && item.dueDate && item.dueDate <= today
          ? [{ label: 'Mark as missed', icon: <CircleSlash className="w-4 h-4" />, onSelect: () => actions.onMissed(item) }] : []),
        ...(move ? [{ label: move.label, icon: <CalendarClock className="w-4 h-4" />, onSelect: () => actions.onMove(item, move.date) }] : []),
        ...(actions.onSchedule && open
          ? [{ label: 'Add time block', icon: <CalendarPlus className="w-4 h-4" />, onSelect: () => actions.onSchedule!(item) }] : []),
        { label: 'Edit', icon: <Edit className="w-4 h-4" />, onSelect: () => actions.onEdit(item) },
        { label: 'Delete', icon: <Trash2 className="w-4 h-4" />, onSelect: () => actions.onDelete(item), destructive: true },
      ]}
    />;
  };

  return (
    <li className="px-4 md:px-5 py-3">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex"><Tick done={done} label={task.title} onClick={() => actions.onToggle(task)} /></div>

        <div className="flex-1 min-w-0">
          <Heading className="font-medium leading-snug break-words">
            <button
              type="button"
              onClick={() => actions.onOpen(task)}
              className={cn('text-left hover:underline', done ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-900 dark:text-white')}
            >
              {task.title}
            </button>
          </Heading>

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500 dark:text-gray-400">
            <DueText task={task} missed={missed} />
            {task.seriesId && task.dueDate && !done && (!missed || others.length > 0) && (
              <span className="inline-flex items-center gap-1.5">
                <Repeat className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                {others.length === 0 ? (!missed && 'Last one') : (
                  <>
                    {!missed && <span>{scheduleLabel({ frequency: 'daily', targetCount: 1, daysOfWeek: weekdaysOf([task, ...others].map(t => t.dueDate!)) })}</span>}
                    <button type="button" aria-label={`${otherDates} of ${task.title}`} aria-expanded={showDates} onClick={() => setShowDates(!showDates)} className={TOGGLE}>
                      {otherDates}
                      <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', showDates && 'rotate-180')} aria-hidden="true" />
                    </button>
                  </>
                )}
              </span>
            )}
            {goal && (
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: goal.color || '#6B7280' }} />
                <span className="truncate">{goal.name}</span>
              </span>
            )}
            {/* Medium is the usual, so only the others are worth a label. */}
            {!done && task.priority !== 'medium' && (
              <span className={cn(
                'px-1.5 py-0.5 rounded text-xs font-medium',
                task.priority === 'high'
                  ? 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300'
                  : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
              )}>
                {task.priority === 'high' ? 'High' : 'Low'}
              </span>
            )}
            {task.status === 'in-progress' && (
              <span className="px-1.5 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">In progress</span>
            )}
            {task.subtasks.length > 0 && (
              <button type="button" aria-label={`${subTasksDone}/${task.subtasks.length} subtasks of ${task.title}`} aria-expanded={showSubTasks} onClick={() => setShowSubTasks(!showSubTasks)} className={TOGGLE}>
                {subTasksDone}/{task.subtasks.length} subtasks
                <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', showSubTasks && 'rotate-180')} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center flex-shrink-0 -mr-2 -mt-1">
          {!done && !missed && actions.onFocus && (
            <button
              type="button"
              onClick={() => actions.onFocus!(task)}
              aria-label={`Focus on ${task.title}`}
              title="Start a focus timer"
              className="p-2 text-gray-500 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors"
            >
              <Timer className="w-4 h-4" />
            </button>
          )}
          {menu(task, task.title)}
        </div>
      </div>

      {showSubTasks && (
        <ul aria-label={`Subtasks of ${task.title}`} className="mt-2 ml-8 space-y-2">
          {task.subtasks.map(subTask => (
            <li key={subTask.id} className="flex items-center gap-2.5 text-sm">
              <Tick small done={subTask.completed} label={subTask.title} onClick={() => subTask.id && actions.onToggleSubTask(task.id, subTask.id, !subTask.completed)} />
              <span className={cn('min-w-0 break-words', subTask.completed ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-700 dark:text-gray-300')}>{subTask.title}</span>
            </li>
          ))}
        </ul>
      )}

      {showDates && (
        <ul aria-label={`Other dates of ${task.title}`} className="mt-2 ml-8 rounded-lg bg-gray-50 dark:bg-gray-700/40 divide-y divide-gray-200 dark:divide-gray-700">
          {others.map(other => {
            const date = shortDate(other.dueDate!);
            return (
              <li key={other.id} className="flex items-center gap-2.5 pl-3 pr-1 text-sm">
                <Tick small done={false} label={`${other.title}, ${date}`} onClick={() => actions.onToggle(other)} />
                <span className="flex-1 min-w-0 text-gray-700 dark:text-gray-300">
                  {date}
                  {/* One that was renamed on its own. */}
                  {other.title !== task.title && <span className="block truncate text-gray-500 dark:text-gray-400">{other.title}</span>}
                </span>
                {menu(other, `${other.title}, ${date}`)}
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}
