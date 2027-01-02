'use client';

import React, { useState, useMemo } from 'react';
import { ArrowLeft, CheckSquare, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { Task, Goal } from '@/types';
import { cn } from '@/lib/utils';
import { daysUntil, lengthLabel } from '@/lib/dates';
import { TaskRow, type TaskActions } from './TaskRow';
import { useTaskDialogs, type TaskHandlers } from './useTaskDialogs';
import { groupTasks, missedIds, type TaskRow as TaskLine } from '@/lib/series';

interface TaskManagerProps extends TaskHandlers {
  goals: Goal[];
  tasks: Task[];
  /** Plan a time block for this task. */
  onScheduleTask?: (task: Task) => void;
  onStartFocus?: (task: Task) => void;
  isMobile: boolean;
}

type TaskFilter = 'all' | Task['status'];
type TaskPriority = 'high' | 'medium' | 'low';
type TaskSort = 'dueDate' | 'priority' | 'createdAt' | 'title';

/** How many upcoming, and finished or missed, tasks show before "Show all". */
const SHOWN = { upcoming: 6, past: 20 };

const CARD = 'bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700';
const LINK = 'text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline';
const SELECT = 'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent';

/** A card of task lines under a heading, with a short note beside it. */
function TaskSection({ title, note, children, footer }: { title: React.ReactNode; note?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <section className={CARD}>
      <div className="flex items-baseline justify-between gap-3 px-4 md:px-5 pt-4 pb-2">
        <h3 className="font-semibold text-gray-900 dark:text-white">{title}</h3>
        {note && <p className="text-sm text-gray-500 dark:text-gray-400 text-right">{note}</p>}
      </div>
      {children}
      {footer && <div className="px-4 md:px-5 py-3 border-t border-gray-100 dark:border-gray-700">{footer}</div>}
    </section>
  );
}

/** One choice out of a few, as a row of buttons. */
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label}>
      <span aria-hidden="true" className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">{label}</span>
      <div className="flex flex-wrap gap-1 bg-gray-100 dark:bg-gray-700 rounded-lg p-1">
        {options.map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-pressed={value === id}
            onClick={() => onChange(id)}
            className={cn(
              'flex-1 px-1.5 sm:px-2 py-1 rounded-md text-xs sm:text-sm font-medium whitespace-nowrap transition-colors',
              value === id ? 'bg-white dark:bg-gray-600 text-gray-900 dark:text-white shadow-sm' : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
            )}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

export function TaskManager({
  goals,
  tasks,
  onScheduleTask,
  onStartFocus,
  isMobile,
  ...handlers
}: TaskManagerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<TaskFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'all'>('all');
  const [goalFilter, setGoalFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<TaskSort>('dueDate');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const [showFilters, setShowFilters] = useState(false);
  const [showAll, setShowAll] = useState(false);

  // Everything the search and filters match, whatever its status.
  const matching = useMemo(() => {
    const filtered = tasks.filter(task => {
      // Priority filter
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
      
      // Goal filter
      if (goalFilter !== 'all' && task.goalId !== goalFilter) return false;
      
      // Search query
      const query = searchQuery.trim().toLowerCase();
      return !query || [task.title, task.description, ...task.tags].some(text => text?.toLowerCase().includes(query));
    });

    // Sorting
    const PRIORITY_ORDER = { high: 3, medium: 2, low: 1 };
    const direction = sortOrder === 'asc' ? 1 : -1;
    const sortKey = (task: Task): number | string => {
      switch (sortBy) {
        // Without a date it goes last, either way round.
        case 'dueDate': return task.dueDate ? new Date(task.dueDate).getTime() : Infinity * direction;
        case 'priority': return PRIORITY_ORDER[task.priority];
        case 'createdAt': return new Date(task.createdAt).getTime();
        case 'title': return task.title.toLowerCase();
      }
    };
    filtered.sort((a, b) => {
      const aKey = sortKey(a);
      const bKey = sortKey(b);
      if (aKey === bKey) return 0;
      const cmp = typeof aKey === 'string' ? aKey.localeCompare(String(bKey)) : aKey - Number(bKey);
      return cmp * direction;
    });

    return filtered;
  }, [tasks, priorityFilter, goalFilter, searchQuery, sortBy, sortOrder]);

  // Two short lists: what today needs, then what's next. A repeating task takes
  // one line, so a month of them doesn't bury everything else.
  const missed = missedIds(tasks);
  const groups = groupTasks(
    statusFilter === 'todo' || statusFilter === 'in-progress' ? matching.filter(t => t.status === statusFilter) : matching,
    undefined, missed
  );
  // What's over shows the latest first, unless another order was chosen.
  const latestFirst = (list: TaskLine[], dateOf: (task: Task) => string | undefined) => sortBy !== 'dueDate' ? list
    : [...list].sort((a, b) => (dateOf(b.task) ?? '').localeCompare(dateOf(a.task) ?? ''));
  const completedCount = matching.filter(t => t.status === 'completed').length;
  const missedCount = matching.filter(t => missed.has(t.id)).length;
  const past = statusFilter === 'completed'
    ? { title: 'Completed', count: completedCount, rows: latestFirst(matching.filter(t => t.status === 'completed').map(task => ({ task, others: [] })), t => t.completedAt) }
    : statusFilter === 'missed'
      ? { title: 'Missed', count: missedCount, rows: latestFirst(groups.missed, t => t.dueDate) }
      : null;
  const filterCount = [statusFilter, priorityFilter, goalFilter].filter(f => f !== 'all').length;
  const narrowed = filterCount > 0 || searchQuery.trim() !== '';
  const todayMinutes = groups.today.reduce((sum, { task }) => sum + (task.estimatedTime ?? 0), 0);
  const overdue = groups.today.filter(({ task }) => daysUntil(task.dueDate!) < 0).length;

  const chooseStatus = (status: TaskFilter) => {
    setStatusFilter(status);
    setShowAll(false);
  };
  const clearFilters = () => {
    chooseStatus('all');
    setPriorityFilter('all');
    setGoalFilter('all');
    setSearchQuery('');
  };

  const { create, actions: taskActions, dialogs } = useTaskDialogs({ goals, tasks, isMobile, ...handlers });
  const actions: TaskActions = { ...taskActions, onSchedule: onScheduleTask, onFocus: onStartFocus };
  const row = (task: Task, others?: Task[]) => (
    <TaskRow key={task.id} task={task} others={others} missed={missed.has(task.id)} goal={goals.find(g => g.id === task.goalId)} actions={actions} />
  );

  // While searching or filtering, everything that matches shows.
  const upcoming = showAll || narrowed ? groups.upcoming : groups.upcoming.slice(0, SHOWN.upcoming);
  const shownPast = showAll ? past?.rows : past?.rows.slice(0, SHOWN.past);
  const nothing = past ? !past.count : !groups.today.length && !groups.done.length && !groups.upcoming.length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className={cn(CARD, 'p-4 md:p-5')}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <CheckSquare className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            Tasks
          </h2>

          <button
            onClick={create}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors flex items-center space-x-2"
          >
            <Plus className="w-4 h-4" />
            <span className="sr-only sm:not-sr-only">Add Task</span>
          </button>
        </div>

        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-500 dark:text-gray-400" />
            <input aria-label="Search tasks"
              type="text"
              placeholder="Search tasks..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
          <button
            type="button"
            aria-expanded={showFilters}
            aria-controls="task-filters"
            onClick={() => setShowFilters(!showFilters)}
            className={cn(
              'px-3 py-2 border rounded-lg text-sm font-medium flex items-center gap-2 transition-colors',
              filterCount
                ? 'border-blue-500 text-blue-700 bg-blue-50 dark:text-blue-300 dark:bg-blue-900/20'
                : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700'
            )}
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            Filter{filterCount > 0 && ` (${filterCount})`}
          </button>
        </div>

        {showFilters && (
          <div id="task-filters" className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700 space-y-4">
            <Choice label="Status" value={statusFilter} onChange={chooseStatus}
              options={[['all', 'All'], ['todo', 'To do'], ['in-progress', 'In progress'], ['completed', 'Completed'], ['missed', 'Missed']]} />
            <Choice label="Priority" value={priorityFilter} onChange={setPriorityFilter}
              options={[['all', 'All'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="task-goal-filter" className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">Goal</label>
                <select id="task-goal-filter" value={goalFilter} onChange={(e) => setGoalFilter(e.target.value)} className={SELECT}>
                  <option value="all">All goals</option>
                  {goals.map((goal) => (
                    <option key={goal.id} value={goal.id}>{goal.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="task-sort" className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">Sort by</label>
                <select id="task-sort"
                  value={`${sortBy}-${sortOrder}`}
                  onChange={(e) => {
                    const [newSortBy, newSortOrder] = e.target.value.split('-');
                    setSortBy(newSortBy as TaskSort);
                    setSortOrder(newSortOrder as 'asc' | 'desc');
                  }}
                  className={SELECT}
                >
                  <option value="dueDate-asc">Due date (earliest)</option>
                  <option value="dueDate-desc">Due date (latest)</option>
                  <option value="priority-desc">Priority (high to low)</option>
                  <option value="priority-asc">Priority (low to high)</option>
                  <option value="createdAt-desc">Created (newest)</option>
                  <option value="createdAt-asc">Created (oldest)</option>
                  <option value="title-asc">Title (A-Z)</option>
                  <option value="title-desc">Title (Z-A)</option>
                </select>
              </div>
            </div>
            {filterCount > 0 && <button type="button" onClick={clearFilters} className={LINK}>Clear filters</button>}
          </div>
        )}
      </div>

      {nothing ? (
        <div className={cn(CARD, 'text-center px-4 py-12')}>
          <CheckSquare className="w-12 h-12 text-gray-400 dark:text-gray-500 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
            {narrowed ? 'No tasks found' : tasks.length ? 'All done' : 'No tasks yet'}
          </h3>
          <p className="text-gray-500 dark:text-gray-400 mb-4">
            {narrowed ? 'Nothing matches your search or filters' : tasks.length ? 'Nothing left to do. Add what’s next when you’re ready.' : 'Create your first task to get started'}
          </p>
          {narrowed ? (
            <button type="button" onClick={clearFilters} className={LINK}>Clear search and filters</button>
          ) : (
            <button
              onClick={create}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors inline-flex items-center space-x-2"
            >
              <Plus className="w-4 h-4" />
              <span>Create Task</span>
            </button>
          )}
        </div>
      ) : past ? (
        <TaskSection
          title={past.title}
          note={String(past.count)}
          footer={shownPast!.length < past.rows.length && (
            <button type="button" onClick={() => setShowAll(true)} className={LINK}>Show all</button>
          )}
        >
          <ul aria-label={`${past.title} tasks`} className="divide-y divide-gray-100 dark:divide-gray-700">{shownPast!.map(({ task, others }) => row(task, others))}</ul>
        </TaskSection>
      ) : (
        <>
          {/* Hidden when a search or filter leaves it empty: "nothing due" wouldn't be true. */}
          {(!narrowed || groups.today.length + groups.done.length > 0) && (
            <TaskSection
              title="Today"
              note={[
                overdue && `${overdue} overdue`,
                groups.done.length ? `${groups.done.length} of ${groups.done.length + groups.today.length} done` : groups.today.length && `${groups.today.length} to do`,
                todayMinutes && `about ${lengthLabel(todayMinutes)}${groups.done.length ? ' left' : ''}`,
              ].filter(Boolean).join(' · ')}
            >
              {groups.today.length + groups.done.length > 0 ? (
                <ul aria-label="Today’s tasks" className="divide-y divide-gray-100 dark:divide-gray-700">
                  {groups.today.map(({ task, others }) => row(task, others))}
                  {groups.done.map(task => row(task))}
                </ul>
              ) : (
                <p className="px-4 md:px-5 pb-4 text-sm text-gray-500 dark:text-gray-400">Nothing due today.</p>
              )}
            </TaskSection>
          )}

          {groups.upcoming.length > 0 && (
            <TaskSection
              title="Upcoming"
              note={String(groups.upcoming.length)}
              footer={!narrowed && groups.upcoming.length > SHOWN.upcoming && (
                <button type="button" aria-expanded={showAll} onClick={() => setShowAll(!showAll)} className={LINK}>
                  {showAll ? 'Show fewer' : `Show all ${groups.upcoming.length}`}
                </button>
              )}
            >
              <ul aria-label="Upcoming tasks" className="divide-y divide-gray-100 dark:divide-gray-700">
                {upcoming.map(({ task, others }) => row(task, others))}
              </ul>
            </TaskSection>
          )}
        </>
      )}

      {past ? (
        <button type="button" onClick={() => chooseStatus('all')} className={cn(LINK, 'px-1 inline-flex items-center gap-1.5')}>
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to today and upcoming
        </button>
      ) : completedCount + missedCount > 0 && (
        <div className="flex flex-wrap gap-x-5 gap-y-2 px-1">
          {completedCount > 0 && <button type="button" onClick={() => chooseStatus('completed')} className={LINK}>View {completedCount} completed</button>}
          {missedCount > 0 && <button type="button" onClick={() => chooseStatus('missed')} className={LINK}>View {missedCount} missed</button>}
        </div>
      )}

      {dialogs}
    </div>
  );
}
