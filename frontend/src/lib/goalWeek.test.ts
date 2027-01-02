import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Habit, Task } from '@/types';
import { goalWeek } from './goalWeek';

const task = (dueDate: string | undefined, status: Task['status'] = 'todo', goalId = 'g'): Task =>
  ({ id: `${dueDate}${status}`, goalId, dueDate, status, title: 't', priority: 'medium', createdAt: '', subtasks: [], tags: [] });
const habit = (over: Partial<Habit>, ...dates: string[]) =>
  ({ goalId: 'g', frequency: 'daily', targetCount: 1, daysOfWeek: [], completions: dates.map(date => ({ date })), ...over }) as Habit;

describe('a goal’s week', () => {
  beforeEach(() => { vi.useFakeTimers({ now: new Date('2027-01-06T12:00:00') }); }); // a Wednesday; the week is Jan 3 to 9
  afterEach(() => { vi.useRealTimers(); });

  it('counts its tasks due this week, missed ones included', () => {
    const tasks = [task('2027-01-03', 'completed'), task('2027-01-05', 'missed'), task('2027-01-09'),
      task('2027-01-02'), task('2027-01-10'), task(undefined), task('2027-01-05', 'completed', 'other')];
    expect(goalWeek('g', tasks, []).tasks).toEqual({ done: 1, planned: 3 });
  });

  it('adds up its habits, without letting extra days on one cover for another', () => {
    const habits = [
      habit({ daysOfWeek: [1, 3] }, '2027-01-03', '2027-01-04', '2027-01-05'), // 3 of 2
      habit({ frequency: 'weekly', targetCount: 4 }, '2027-01-04', '2027-01-02'), // 1 of 4
      habit({ frequency: 'monthly', targetCount: 9 }, '2027-01-04'),
      habit({ goalId: 'other' }, '2027-01-04'),
    ];
    expect(goalWeek('g', [], habits).habits).toEqual({ done: 3, planned: 6 });
  });
});
