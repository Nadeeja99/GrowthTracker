import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FocusSession, Goal, ScheduleActivity, Task } from '@/types';
import type { BackendHabitWithCompletions, BackendReflection } from '@/lib/api';
import { parseDateKey, toDateKey } from './dates';
import { applyGoalStats, estimatedWork, mapGoalUpdateToBackend } from './goalMapper';
import { mapBackendHabitToFrontend } from './habitMapper';
import { mapBackendTaskToFrontend, mapFrontendTaskToBackend, mapFrontendTaskUpdateToBackend } from './taskMapper';
import { mapBackendReflectionToRating, mapRatingToReflectionPayload } from './reflectionMapper';

// Wednesday 28 Oct 2026, 15:00 local time.
const NOW = new Date(2026, 9, 28, 15, 0, 0);
const keyDaysAgo = (n: number) => { const d = new Date(NOW); d.setDate(d.getDate() - n); return toDateKey(d); };
afterEach(() => vi.useRealTimers());

describe('date keys', () => {
  it('uses the local calendar day, not the UTC one', () => {
    // 00:30 local is still "yesterday" in UTC for zones east of UTC; the key must not shift.
    expect(toDateKey(new Date(2026, 9, 28, 0, 30))).toBe('2026-10-28');
    expect(toDateKey(new Date(2026, 9, 28, 23, 59))).toBe('2026-10-28');
  });

  it('parses a key as local midnight', () => {
    const d = parseDateKey('2026-10-28');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 9, 28, 0]);
  });
});

describe('goal stats', () => {
  const goal = { id: 'g1', currentWeeklyHours: 0, streakDays: 0 } as Goal;
  const block = (id: string, date: string, status: ScheduleActivity['status'] = 'completed'): ScheduleActivity =>
    ({ id, goalId: 'g1', title: 'Deep work', date, startTime: '09:00', endTime: '11:00', status });
  const session = (startedAt: Date, minutes: number, scheduleId?: string): FocusSession =>
    ({ id: `s${startedAt.getTime()}`, goalId: 'g1', scheduleId, startedAt: startedAt.toISOString(), endedAt: startedAt.toISOString(), durationSeconds: minutes * 60, plannedSeconds: 1500, completed: true });

  it('adds completed blocks and focus sessions this week', () => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    const stats = applyGoalStats(goal, [block('b1', keyDaysAgo(1)), block('b2', keyDaysAgo(0), 'pending')], [session(new Date(2026, 9, 28, 8), 30)], []);
    expect(stats.currentWeeklyHours).toBeCloseTo(2.5); // 2h block + 0.5h focus; pending block ignored
  });

  it('counts focused time instead of the planned block when a session ran inside it (no double counting)', () => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    const stats = applyGoalStats(goal, [block('b1', keyDaysAgo(1))], [session(new Date(2026, 9, 27, 9), 50, 'b1')], []);
    expect(stats.currentWeeklyHours).toBeCloseTo(50 / 60);
  });

  it('keeps a streak alive when today has no activity yet', () => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    const stats = applyGoalStats(goal, [block('b1', keyDaysAgo(1)), block('b2', keyDaysAgo(2)), block('b3', keyDaysAgo(4))], [], []);
    expect(stats.streakDays).toBe(2);
  });

  describe('finished tasks nobody timed', () => {
    const done = (id: string, daysAgo = 0, over: Partial<Task> = {}) => {
      const at = new Date(NOW); at.setDate(at.getDate() - daysAgo); at.setHours(0, 30);
      return { id, goalId: 'g1', title: id, status: 'completed', estimatedTime: 90, dueDate: keyDaysAgo(daysAgo), completedAt: at.toISOString(), ...over } as Task;
    };
    const stats = (tasks: Task[], activities: ScheduleActivity[] = [], sessions: FocusSession[] = []) => {
      vi.useFakeTimers(); vi.setSystemTime(NOW);
      return applyGoalStats(goal, activities, sessions, estimatedWork(tasks, activities, sessions));
    };
    const linked = (id: string, daysAgo: number, taskId: string, over: Partial<ScheduleActivity> = {}) => ({ ...block(id, keyDaysAgo(daysAgo)), taskId, ...over });

    it('count their estimate, on the local day they were finished', () => {
      const s = stats([done('a'), done('b', 1), done('last week', 4)]);
      expect(s.currentWeeklyHours).toBeCloseTo(3);
      expect(s.streakDays).toBe(2);
    });

    it('add nothing without an estimate, while open or missed, or for another goal', () => {
      const s = stats([
        done('a', 0, { estimatedTime: undefined }), done('b', 0, { status: 'todo', completedAt: undefined }),
        done('c', 0, { status: 'missed', completedAt: undefined }), done('d', 0, { goalId: 'g2' }), done('e', 0, { goalId: undefined }),
      ]);
      expect([s.currentWeeklyHours, s.streakDays]).toEqual([0, 0]);
    });

    it('give way to timed work and completed blocks, so nothing counts twice', () => {
      expect(stats([done('a', 0, { actualTime: 20 })], [], [session(new Date(2026, 9, 28, 8), 20)]).currentWeeklyHours).toBeCloseTo(20 / 60);
      expect(stats([done('a')], [linked('b1', 1, 'a')]).currentWeeklyHours).toBeCloseTo(2);
      // A block that wasn't done, or adds to no goal, doesn't stand for the task.
      expect(stats([done('a')], [linked('b1', 1, 'a', { status: 'skipped' })]).currentWeeklyHours).toBeCloseTo(1.5);
      expect(stats([done('a')], [linked('b1', 1, 'a', { goalId: undefined })]).currentWeeklyHours).toBeCloseTo(1.5);
    });

    it('match recurring blocks to a repeating task by the day', () => {
      const set = { seriesId: 's1' };
      const tasks = [done('mon', 2, set), done('tue', 1, set), done('wed', 0, set)];
      // Every block of a recurring set links to the same task.
      const blocks = [linked('b1', 2, 'mon'), linked('b2', 1, 'mon')];
      expect(stats(tasks, blocks).currentWeeklyHours).toBeCloseTo(2 + 2 + 1.5);
      // Focused in, but never ticked.
      const open = [linked('b1', 2, 'mon'), linked('b2', 1, 'mon', { status: 'pending' })];
      expect(stats(tasks, open, [session(new Date(2026, 9, 27, 9), 30, 'b2')]).currentWeeklyHours).toBeCloseTo(2 + 0.5 + 1.5);
    });
  });

  it('sends only the fields that changed (no reset of other settings)', () => {
    expect(mapGoalUpdateToBackend({ color: '#EF4444' })).toEqual({ color: '#EF4444' });
    expect(mapGoalUpdateToBackend({ description: '  ' })).toEqual({ description: null });
  });
});

describe('habit streaks', () => {
  const habit = (dates: string[]): BackendHabitWithCompletions => ({
    id: 'h1', name: 'Read', frequency: 'DAILY', targetCount: 1, daysOfWeek: [], goalId: null, userId: 'u', createdAt: '', updatedAt: '',
    completions: dates.map((date, i) => ({ id: `c${i}`, date: `${date}T00:00:00.000Z`, count: 1, habitId: 'h1', createdAt: '' })),
  });

  it('counts back from yesterday when today is not done yet', () => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    const h = mapBackendHabitToFrontend(habit([keyDaysAgo(1), keyDaysAgo(2), keyDaysAgo(4)]));
    expect(h.streak).toBe(2);
    expect(h.completedToday).toBe(false);
  });

  it('includes today once it is done', () => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    const h = mapBackendHabitToFrontend(habit([keyDaysAgo(0), keyDaysAgo(1)]));
    expect(h.streak).toBe(2);
    expect(h.completedToday).toBe(true);
  });
});

describe('task mapping', () => {
  it('sends new subtasks without an id and keeps existing ids', () => {
    const payload = mapFrontendTaskToBackend({
      title: 't', priority: 'high', status: 'todo', tags: ['a'],
      subtasks: [{ id: 'keep-me', title: 'old', completed: true }, { title: 'new', completed: false }],
    });
    expect(payload.subtasks).toEqual([{ id: 'keep-me', title: 'old', completed: true }, { title: 'new', completed: false }]);
    expect(payload.priority).toBe('HIGH');
  });

  it('keeps a missed task missed, both ways', () => {
    const row = { id: '1', title: 't', priority: 'MEDIUM' as const, status: 'CANCELLED' as const, createdAt: '', updatedAt: '' };
    expect(mapBackendTaskToFrontend(row).status).toBe('missed');
    expect(mapFrontendTaskUpdateToBackend({ status: 'missed' })).toEqual({ status: 'CANCELLED' });
  });

  it('clears a due date with null and unlinks a goal with null', () => {
    expect(mapFrontendTaskUpdateToBackend({ dueDate: '', goalId: '' })).toEqual({ dueDate: null, goalId: null });
  });

  it('clears an estimate with null, and leaves it alone when absent', () => {
    expect(mapFrontendTaskUpdateToBackend({ estimatedTime: null })).toEqual({ estimatedTime: null });
    expect(mapFrontendTaskUpdateToBackend({ estimatedTime: 45 })).toEqual({ estimatedTime: 45 });
    expect(mapFrontendTaskUpdateToBackend({ title: 'x' })).not.toHaveProperty('estimatedTime');
    const created = mapFrontendTaskToBackend({ title: 't', priority: 'low', status: 'todo', tags: [], subtasks: [], estimatedTime: null });
    expect(created.estimatedTime).toBeUndefined();
  });

  it('reads the estimate and logged time, treating null as absent', () => {
    const base = { id: '1', title: 't', priority: 'MEDIUM' as const, status: 'COMPLETED' as const, createdAt: '', updatedAt: '' };
    expect(mapBackendTaskToFrontend({ ...base, estimatedTime: 30, actualTime: 45 })).toMatchObject({ estimatedTime: 30, actualTime: 45 });
    const empty = mapBackendTaskToFrontend({ ...base, estimatedTime: null, actualTime: null });
    expect(empty.estimatedTime).toBeUndefined();
    expect(empty.actualTime).toBeUndefined();
  });
});

describe('reflection mapping', () => {
  it('maps "not set" (0 in the UI) to null and back', () => {
    expect(mapRatingToReflectionPayload({ performance: 0, energy: 4, mood: 6, notes: '  ' }))
      .toEqual({ performance: null, energy: 4, mood: null, notes: null });
    const r: BackendReflection = { id: 'r', date: '2026-10-28', performance: null, energy: 3, mood: null, notes: null };
    expect(mapBackendReflectionToRating(r)).toEqual({ date: '2026-10-28', performance: 0, energy: 3, mood: 0, notes: '' });
  });
});
