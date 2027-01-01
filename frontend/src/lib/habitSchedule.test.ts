import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Habit } from '@/types';
import { computeStreak, isForToday, isRestDay, periodProgress, scheduleLabel } from './habitSchedule';

// Wednesday 28 October 2026, 15:00 local time.
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 9, 28, 15)); });
afterEach(() => vi.useRealTimers());

const plan = (frequency: Habit['frequency'], daysOfWeek: number[] = [], targetCount = 1) => ({ frequency, daysOfWeek, targetCount });
const on = (...days: string[]) => days.map(date => ({ date: `${date}T00:00:00.000Z` }));
const habit = (schedule: ReturnType<typeof plan>, ...days: string[]) =>
  ({ ...schedule, completions: on(...days), completedToday: days.includes('2026-10-28') }) as Habit;

describe('streaks on chosen days', () => {
  const tueThu = plan('daily', [2, 4]);

  it('steps over rest days', () => {
    expect(computeStreak(tueThu, on('2026-10-20', '2026-10-22', '2026-10-27'))).toBe(3);
  });

  it('breaks when a planned day was missed', () => {
    expect(computeStreak(tueThu, on('2026-10-20', '2026-10-27'))).toBe(1);
  });

  it('counts a rest day done anyway', () => {
    expect(computeStreak(tueThu, on('2026-10-22', '2026-10-25', '2026-10-27'))).toBe(3);
  });

  it('waits for today when it’s planned but not done yet', () => {
    expect(computeStreak(plan('daily', [1, 3]), on('2026-10-21', '2026-10-26'))).toBe(2);
  });

  it('still breaks on any gap when no days are chosen', () => {
    expect(computeStreak(plan('daily'), on('2026-10-24', '2026-10-26', '2026-10-27'))).toBe(2);
  });
});

describe('weekly and monthly streaks', () => {
  it('counts weeks that reached the target, on any days, without breaking on the current one', () => {
    const threeAWeek = plan('weekly', [], 3);
    const twoGoodWeeks = on('2026-10-11', '2026-10-13', '2026-10-17', '2026-10-18', '2026-10-20', '2026-10-24');
    expect(computeStreak(threeAWeek, twoGoodWeeks)).toBe(2);
    expect(computeStreak(threeAWeek, [...twoGoodWeeks, ...on('2026-10-25', '2026-10-26', '2026-10-27')])).toBe(3);
  });

  it('breaks on a week that fell short', () => {
    expect(computeStreak(plan('weekly', [], 2), on('2026-10-12', '2026-10-13', '2026-10-20'))).toBe(0);
  });

  it('counts months across a year boundary', () => {
    vi.setSystemTime(new Date(2027, 0, 5, 9));
    expect(computeStreak(plan('monthly'), on('2026-11-30', '2026-12-01'))).toBe(2);
  });
});

describe('labels and today’s list', () => {
  it('names each schedule', () => {
    expect([plan('daily'), plan('daily', [1, 2, 3, 4, 5]), plan('daily', [1, 3, 5]), plan('weekly'), plan('weekly', [], 3), plan('monthly', [], 2)].map(scheduleLabel))
      .toEqual(['Daily', 'Mon–Fri', 'Mon, Wed, Fri', 'Weekly', '3× a week', '2× a month']);
  });

  it('leaves resting habits off today, unless they were done anyway', () => {
    expect(isRestDay(plan('daily', [2, 4]), '2026-10-28')).toBe(true);
    expect(isForToday(habit(plan('daily', [2, 4])))).toBe(false);
    expect(isForToday(habit(plan('daily', [2, 4]), '2026-10-28'))).toBe(true);
    expect(isForToday(habit(plan('daily', [3])))).toBe(true);
    expect(isForToday(habit(plan('daily')))).toBe(true);
    expect(isForToday(habit(plan('weekly')))).toBe(false);
  });

  it('measures this week against the plan', () => {
    expect(periodProgress(habit(plan('daily', [1, 3, 5]), '2026-10-23', '2026-10-26')).label).toBe('1 of 3 this week');
    expect(periodProgress(habit(plan('daily'), '2026-10-25', '2026-10-26')).label).toBe('2 of 7 this week');
    expect(periodProgress(habit(plan('monthly', [], 4), '2026-09-30', '2026-10-01')).label).toBe('1 of 4 this month');
  });
});
