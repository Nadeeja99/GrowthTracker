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

/** How many unfinished tasks come after this one in its series. */
export const upcomingTasks = (tasks: Task[], task: Task) =>
  !task.seriesId || !task.dueDate ? 0
    : tasks.filter(t => t.id !== task.id && t.seriesId === task.seriesId && t.status !== 'completed' && !!t.dueDate && t.dueDate >= task.dueDate!).length;

/** How many blocks after this one in its series are still to be done. */
export function upcomingBlocks(blocks: ScheduleActivity[], block: ScheduleActivity): number {
  if (!block.seriesId) return 0;
  const from = `${block.date}T${block.startTime}`;
  return blocks.filter(b =>
    b.id !== block.id && b.seriesId === block.seriesId && b.status !== 'completed' && b.status !== 'skipped' && `${b.date}T${b.startTime}` >= from
  ).length;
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
 * Keeps a list short: of each series, what's due (or overdue) and the next one
 * stay, and the rest wait behind that next one. Returns the tasks to hide,
 * counted by the id of the task they're behind.
 */
export function laterRepeats(tasks: Task[], today = toDateKey()): { hidden: Set<string>; behind: Map<string, number> } {
  const next = new Map<string, Task>();
  const later = tasks.filter(t => t.seriesId && t.status === 'todo' && t.dueDate && t.dueDate > today);
  for (const task of later) {
    const current = next.get(task.seriesId!);
    if (!current || task.dueDate! < current.dueDate!) next.set(task.seriesId!, task);
  }
  const hidden = new Set<string>();
  const behind = new Map<string, number>();
  for (const task of later) {
    const first = next.get(task.seriesId!)!;
    if (first.id === task.id) continue;
    hidden.add(task.id);
    behind.set(first.id, (behind.get(first.id) ?? 0) + 1);
  }
  return { hidden, behind };
}

/** For Today: the latest due of each series, with how many earlier ones are still open. */
export function latestDue(tasks: Task[]): Array<{ task: Task; earlier: number }> {
  const bySeries = new Map<string, { task: Task; earlier: number }>();
  const result: Array<{ task: Task; earlier: number }> = [];
  for (const task of tasks) {
    const entry = task.seriesId ? bySeries.get(task.seriesId) : undefined;
    if (entry) {
      entry.earlier++;
      if ((task.dueDate ?? '') > (entry.task.dueDate ?? '')) entry.task = task;
      continue;
    }
    const added = { task, earlier: 0 };
    if (task.seriesId) bySeries.set(task.seriesId, added);
    result.push(added);
  }
  return result;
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
