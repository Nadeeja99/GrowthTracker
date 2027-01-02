// Repeating tasks and time blocks. Each one is an ordinary task or block; those
// created together share a seriesId, so a change can also be given to the
// unfinished ones that come after it.
import type { ScheduleActivity, Task } from '@/types';
import { addDaysToKey, parseDateKey, toDateKey } from '@/lib/dates';

/** Change just this one, or also the unfinished ones after it. */
export type SeriesScope = 'one' | 'upcoming';

/** The most the API creates at once. */
export const MAX_REPEATS = { tasks: 100, blocks: 200 } as const;

const LONGEST_RANGE_DAYS = 366;

/** The dates from `start` to `end` (inclusive) that fall on the chosen weekdays. */
export function repeatDates(start: string, end: string, weekdays: number[]): string[] {
  const dates: string[] = [];
  if (!start || !end) return dates;
  for (let key = start, i = 0; key <= end && i < LONGEST_RANGE_DAYS; key = addDaysToKey(key, 1), i++) {
    if (weekdays.includes(parseDateKey(key).getDay())) dates.push(key);
  }
  return dates;
}

/** "Mon, Jan 4" */
export const shortDate = (key: string) =>
  parseDateKey(key).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

const isOpen = (task: Task) => task.status !== 'completed' && task.status !== 'missed';

/** The unfinished tasks after this one in its series, soonest first. */
export const upcomingInSeries = (tasks: Task[], task: Task): Task[] =>
  !task.seriesId || !task.dueDate ? []
    : tasks
      .filter(t => t.id !== task.id && t.seriesId === task.seriesId && isOpen(t) && !!t.dueDate && t.dueDate >= task.dueDate!)
      .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));

/**
 * The weekdays a series falls on. One moved to another day doesn't count: a
 * day needs at least half as many dates as the busiest one.
 */
export function weekdaysOf(dates: string[]): number[] {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const date of dates) counts[parseDateKey(date).getDay()]++;
  const most = Math.max(...counts);
  return [0, 1, 2, 3, 4, 5, 6].filter(day => counts[day] > 0 && counts[day] * 2 >= most);
}

/**
 * What giving a task new repeat dates adds and removes (the API does the same):
 * the task takes the first date, and those after it stay if their date does.
 */
export function repeatChange([, ...dates]: string[], upcoming: string[]): { added: number; removed: number } {
  const missing = new Set(dates);
  const removed = upcoming.filter(date => !missing.delete(date)).length;
  return { added: missing.size, removed };
}

/** The blocks after this one in its series that are still to be done, soonest first. */
export function upcomingBlocks(blocks: ScheduleActivity[], block: ScheduleActivity): ScheduleActivity[] {
  if (!block.seriesId) return [];
  const at = (b: ScheduleActivity) => `${b.date}T${b.startTime}`;
  return blocks
    .filter(b => b.id !== block.id && b.seriesId === block.seriesId && b.status !== 'completed' && b.status !== 'skipped' && at(b) >= at(block))
    .sort((a, b) => at(a).localeCompare(at(b)));
}

/**
 * The other dates in a series: the unfinished ones after the one being edited,
 * which an edit can change, and the rest (finished or earlier), which it can't.
 */
export interface OtherDates { upcoming: string[]; taken: string[] }

function otherDates<T extends { id: string; seriesId?: string }>(items: T[], item: T, upcoming: T[], dateOf: (item: T) => string | undefined): OtherDates {
  const ids = new Set([item, ...upcoming].map(i => i.id));
  const dates = (list: T[]) => list.flatMap(i => dateOf(i) ?? []);
  return {
    upcoming: dates(upcoming),
    taken: item.seriesId ? dates(items.filter(i => i.seriesId === item.seriesId && !ids.has(i.id))) : [],
  };
}

export const taskDates = (tasks: Task[], task: Task) => otherDates(tasks, task, upcomingInSeries(tasks, task), t => t.dueDate);
export const blockDates = (blocks: ScheduleActivity[], block: ScheduleActivity) => otherDates(blocks, block, upcomingBlocks(blocks, block), b => b.date);

/** Confirms new repeat dates: "“Gym” now repeats 8 times, until Mon, Jan 25." */
export const repeatedMessage = (title: string, dates: string[]) => dates.length === 1
  ? `“${title}” is now only on ${shortDate(dates[0])}.`
  : `“${title}” now repeats ${dates.length} times, until ${shortDate(dates[dates.length - 1])}.`;

/** What giving the rest of a series a new date does. Anything but whole weeks changes their weekdays. */
export function moveNote(from: string, to: string): string {
  const sameDays = parseDateKey(from).getDay() === parseDateKey(to).getDay();
  return `Upcoming ones would move by the same number of days${sameDays ? '' : ', onto different weekdays. To keep their weekdays, cancel and use “Change days or end date”'}. Finished ones stay as they are.`;
}

/**
 * Only what an edit changed, so giving it to a whole series doesn't undo other
 * changes made to single ones. An emptied field is '' (the API clears it).
 */
export function changedFields<T extends object>(before: T, after: Partial<T>): Partial<T> {
  const text = (value: unknown) => JSON.stringify(value === '' || value === null ? undefined : value);
  return Object.fromEntries(
    Object.entries(after)
      .filter(([key, value]) => text(value) !== text(before[key as keyof T]))
      .map(([key, value]) => [key, value === undefined ? '' : value])
  ) as Partial<T>;
}

/**
 * The tasks that count as missed. A one-time task stays overdue until it's done,
 * moved, deleted or marked as missed. A repeating one has a next time, so it's
 * overdue for one day, or until the next is due, and then is missed. The API
 * applies the same rule (stillToDo in backend/src/utils/series.ts). Needs all
 * the tasks, as it compares those of a series.
 */
export function missedIds(tasks: Task[], today = toDateKey()): Set<string> {
  const latestDue = new Map<string, string>();
  for (const { seriesId, dueDate } of tasks) {
    if (seriesId && dueDate && dueDate <= today && dueDate > (latestDue.get(seriesId) ?? '')) latestDue.set(seriesId, dueDate);
  }
  const yesterday = addDaysToKey(today, -1);
  const hasPassed = ({ seriesId, dueDate }: Task) =>
    !!seriesId && !!dueDate && (dueDate < yesterday || dueDate < (latestDue.get(seriesId) ?? ''));
  return new Set(tasks.filter(t => t.status === 'missed' || (isOpen(t) && hasPassed(t))).map(t => t.id));
}

/** Tasks still to do, plus the one with `keepId`, for choosing one from a list. */
export function tasksToDo(tasks: Task[], keepId?: string): Task[] {
  const missed = missedIds(tasks);
  return tasks.filter(t => t.status !== 'completed' && (!missed.has(t.id) || t.id === keepId));
}

/** A line in the task list. For a repeating task, `others` are its other unfinished dates. */
export interface TaskRow { task: Task; others: Task[] }

/**
 * Splits tasks into what needs doing today (due or overdue), what comes later,
 * and what was missed. Each series takes one line in each: its latest due or
 * missed, or else its next one. `done` is what was finished today. Keeps the
 * order given. Pass `missed` when `tasks` isn't all of them.
 */
export function groupTasks(tasks: Task[], today = toDateKey(), missed = missedIds(tasks, today)): { today: TaskRow[]; done: Task[]; upcoming: TaskRow[]; missed: TaskRow[] } {
  const isDue = (task: Task) => !!task.dueDate && task.dueDate <= today;

  const toRows = (list: Task[], order: 1 | -1): TaskRow[] => {
    const series = new Map<string, Task[]>();
    for (const task of list) {
      // One whose date was cleared stands on its own.
      if (task.seriesId && task.dueDate) series.set(task.seriesId, [...(series.get(task.seriesId) ?? []), task]);
    }
    for (const dates of series.values()) dates.sort((a, b) => a.dueDate!.localeCompare(b.dueDate!) * order);
    return list.flatMap((task): TaskRow[] => {
      const dates = task.seriesId && task.dueDate ? series.get(task.seriesId)! : [task];
      return dates[0] === task ? [{ task, others: dates.slice(1) }] : [];
    });
  };

  // What's still due of a series comes before its later dates.
  const open = toRows(tasks.filter(t => t.status !== 'completed' && !missed.has(t.id)), 1);
  return {
    today: open.filter(row => isDue(row.task)),
    done: tasks.filter(t => t.status === 'completed' && !!t.completedAt && toDateKey(new Date(t.completedAt)) === today),
    upcoming: open.filter(row => !isDue(row.task)),
    missed: toRows(tasks.filter(t => missed.has(t.id)), -1),
  };
}

/**
 * The days a task can be moved to in one tap: to today when it's late, missed
 * or has no date, or from today to tomorrow. Not where its series already has one.
 */
export function quickMove(tasks: Task[], task: Task, today = toDateKey()): { label: string; date: string } | null {
  if (task.status === 'completed') return null;
  const tomorrow = addDaysToKey(today, 1);
  const [label, date] = task.dueDate === today && task.status !== 'missed' ? ['Move to tomorrow', tomorrow] : ['Move to today', today];
  if (task.dueDate && task.dueDate > today) return null;
  const taken = !!task.seriesId && tasks.some(t => t.id !== task.id && t.seriesId === task.seriesId && t.dueDate === date);
  return taken ? null : { label, date };
}

/** Tasks to offer in a dropdown: only the next of each series, named with its date. */
export function taskChoices(tasks: Task[], selectedId?: string): Array<{ task: Task; label: string }> {
  const next = new Map<string, Task>();
  for (const task of tasks) {
    const current = task.seriesId ? next.get(task.seriesId) : undefined;
    if (task.seriesId && (!current || (task.dueDate ?? '') < (current.dueDate ?? ''))) next.set(task.seriesId, task);
  }
  return tasks
    .filter(task => !task.seriesId || task.id === selectedId || next.get(task.seriesId)?.id === task.id)
    .map(task => ({ task, label: task.seriesId && task.dueDate ? `${task.title} (${shortDate(task.dueDate)})` : task.title }));
}
