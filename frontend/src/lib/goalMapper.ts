import { FocusSession, Goal, GoalInput, ScheduleActivity, Task } from '@/types';
import { BackendGoal, GoalWritePayload } from '@/lib/api';
import { parseDateKey, toDateKey } from '@/lib/dates';

const PRIORITY_TO_NUMBER: Record<BackendGoal['priority'], number> = {
  LOW: 1, MEDIUM: 2, HIGH: 3,
};

const PRIORITY_TO_CATEGORY: Record<BackendGoal['priority'], Goal['category']> = {
  LOW: 'low', MEDIUM: 'medium', HIGH: 'high',
};

const CATEGORY_TO_PRIORITY: Record<Goal['category'], BackendGoal['priority']> = {
  low: 'LOW', medium: 'MEDIUM', high: 'HIGH',
};

// Calendar-day goal dates are stored as UTC midnight.
const toDayKey = (iso?: string | null) => (iso ? iso.slice(0, 10) : undefined);
const fromDayKey = (key?: string) => (key ? new Date(`${key}T00:00:00.000Z`).toISOString() : undefined);

/** Maps the stored goal. Time stats start at zero; see `applyGoalStats`. */
export function mapBackendGoalToFrontend(backendGoal: BackendGoal): Goal {
  return {
    id: backendGoal.id,
    name: backendGoal.title,
    description: backendGoal.description ?? undefined,
    targetDate: toDayKey(backendGoal.targetDate),
    milestones: (backendGoal.milestones ?? []).map(m => ({
      id: m.id,
      title: m.title,
      completed: m.completed,
      targetDate: toDayKey(m.targetDate),
    })),
    color: backendGoal.color,
    category: PRIORITY_TO_CATEGORY[backendGoal.priority] ?? 'medium',
    targetHoursWeekly: backendGoal.targetHoursWeekly,
    targetHoursDaily: backendGoal.targetHoursDaily,
    currentWeeklyHours: 0,
    streakDays: 0,
    createdAt: backendGoal.createdAt,
    priority: PRIORITY_TO_NUMBER[backendGoal.priority] ?? 2,
    status: backendGoal.status,
    progress: backendGoal.progress,
  };
}

const blockHours = (a: ScheduleActivity) =>
  (new Date(`2000-01-01T${a.endTime}`).getTime() - new Date(`2000-01-01T${a.startTime}`).getTime()) / 3_600_000;

export interface EstimatedWork { goalId: string; date: string; hours: number }

/**
 * Finished tasks nobody timed, with their estimate standing in for the time. A
 * task worked on with the focus timer, or in a completed time block, is left
 * out: that time is counted already. The server applies the same rule
 * (estimatedTaskTime in backend/src/services/ai/taskTime.ts).
 */
export function estimatedWork(tasks: Task[], activities: ScheduleActivity[], focusSessions: FocusSession[]): EstimatedWork[] {
  const seriesOf = new Map(tasks.flatMap(t => (t.seriesId ? [[t.id, t.seriesId] as const] : [])));
  const focused = new Set(focusSessions.map(s => s.scheduleId));
  const blocks = activities.filter(a => a.goalId && a.taskId && (a.status === 'completed' || focused.has(a.id)));
  const blocked = new Set(blocks.map(a => a.taskId));
  // Recurring blocks all link to one task of a repeating set, so the others go by the day.
  const onDay = new Set(blocks.map(a => `${seriesOf.get(a.taskId!)} ${a.date}`));

  return tasks.flatMap(t =>
    t.status === 'completed' && t.completedAt && t.goalId && t.estimatedTime && !t.actualTime &&
    !blocked.has(t.id) && !(t.seriesId && onDay.has(`${t.seriesId} ${t.dueDate}`))
      ? [{ goalId: t.goalId, date: toDateKey(new Date(t.completedAt)), hours: t.estimatedTime / 60 }]
      : []
  );
}

/**
 * Derives the time spent on a goal from completed schedule blocks, logged focus
 * sessions and finished tasks nobody timed, and the streak of consecutive days
 * with any such time.
 */
export function applyGoalStats(goal: Goal, activities: ScheduleActivity[], focusSessions: FocusSession[], estimated: EstimatedWork[]): Goal {
  const startOfWeek = new Date();
  startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
  startOfWeek.setHours(0, 0, 0, 0);

  const sessions = focusSessions.filter(s => s.goalId === goal.id);
  // A block someone focused in counts its focused time (via the sessions),
  // not its planned duration, so the same hour is never counted twice.
  const focusedBlockIds = new Set(focusSessions.flatMap(s => (s.scheduleId ? [s.scheduleId] : [])));
  const blocks = activities.filter(a => a.goalId === goal.id && a.status === 'completed' && !focusedBlockIds.has(a.id));
  const work = estimated.filter(w => w.goalId === goal.id);

  const weeklyHours =
    blocks.filter(a => parseDateKey(a.date) >= startOfWeek).reduce((sum, a) => sum + blockHours(a), 0) +
    sessions.filter(s => new Date(s.startedAt) >= startOfWeek).reduce((sum, s) => sum + s.durationSeconds / 3600, 0) +
    work.filter(w => parseDateKey(w.date) >= startOfWeek).reduce((sum, w) => sum + w.hours, 0);

  const activeDays = new Set([
    ...blocks.map(a => a.date),
    ...sessions.map(s => toDateKey(new Date(s.startedAt))),
    ...work.map(w => w.date),
  ]);
  let streak = 0;
  const day = new Date();
  // Today without activity yet doesn't break the streak.
  if (!activeDays.has(toDateKey(day))) day.setDate(day.getDate() - 1);
  while (activeDays.has(toDateKey(day))) {
    streak++;
    day.setDate(day.getDate() - 1);
  }

  return { ...goal, currentWeeklyHours: weeklyHours, streakDays: streak };
}

export function mapGoalInputToBackend(input: GoalInput): GoalWritePayload & { title: string } {
  return {
    title: input.name,
    description: input.description?.trim() || undefined,
    targetDate: fromDayKey(input.targetDate),
    priority: CATEGORY_TO_PRIORITY[input.category] ?? 'MEDIUM',
    color: input.color,
    targetHoursWeekly: input.targetHoursWeekly,
    targetHoursDaily: input.targetHoursDaily,
  };
}

/** Sends only the fields present in `updates`, so other fields are never reset. */
export function mapGoalUpdateToBackend(updates: Partial<GoalInput & Pick<Goal, 'status' | 'progress'>>): GoalWritePayload {
  const result: GoalWritePayload = {};
  if (updates.name !== undefined) result.title = updates.name;
  if (updates.description !== undefined) result.description = updates.description.trim() || null;
  if (updates.targetDate !== undefined) result.targetDate = fromDayKey(updates.targetDate) ?? null;
  if (updates.category !== undefined) result.priority = CATEGORY_TO_PRIORITY[updates.category];
  if (updates.color !== undefined) result.color = updates.color;
  if (updates.targetHoursWeekly !== undefined) result.targetHoursWeekly = updates.targetHoursWeekly;
  if (updates.targetHoursDaily !== undefined) result.targetHoursDaily = updates.targetHoursDaily;
  if (updates.status !== undefined) result.status = updates.status;
  if (updates.progress !== undefined) result.progress = updates.progress;
  return result;
}
