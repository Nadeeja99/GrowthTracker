import { describe, expect, it } from 'vitest';
import type { ScheduleActivity, Task } from '@/types';
import { overlapsHour } from './dates';
import { changedFields, laterRepeats, latestDue, repeatDates, taskChoices, upcomingBlocks, upcomingTasks } from './series';

const task = (id: string, dueDate?: string, over: Partial<Task> = {}): Task => ({
  id, dueDate, title: `T${id}`, priority: 'medium', status: 'todo', createdAt: '2027-01-01T00:00:00Z', subtasks: [], tags: [], seriesId: 's', ...over,
});

describe('repeatDates', () => {
  it('picks the chosen weekdays, both ends included', () => {
    expect(repeatDates('2027-01-04', '2027-01-18', [1])).toEqual(['2027-01-04', '2027-01-11', '2027-01-18']);
    expect(repeatDates('2027-01-01', '2027-01-07', [2, 4])).toEqual(['2027-01-05', '2027-01-07']);
  });
  it('is empty without days, dates or a range', () => {
    expect(repeatDates('2027-01-04', '2027-01-18', [])).toEqual([]);
    expect(repeatDates('', '2027-01-18', [1])).toEqual([]);
    expect(repeatDates('2027-01-18', '2027-01-04', [1])).toEqual([]);
  });
});

describe('what comes after in a series', () => {
  it('counts unfinished tasks due later, of the same series', () => {
    const first = task('1', '2027-01-04');
    const tasks = [first, task('2', '2027-01-11'), task('3', '2027-01-18', { status: 'completed' }), task('4', '2027-01-25', { seriesId: 'other' }), task('5', '2026-12-28'), task('6')];
    expect(upcomingTasks(tasks, first)).toBe(1);
    expect(upcomingTasks(tasks, task('7', '2027-01-01', { seriesId: undefined }))).toBe(0);
  });
  it('leaves done and skipped blocks out', () => {
    const block = (id: string, date: string, status: ScheduleActivity['status'] = 'pending'): ScheduleActivity =>
      ({ id, date, status, title: 'Gym', startTime: '09:00', endTime: '10:00', seriesId: 's' });
    const blocks = [block('1', '2027-01-04'), block('2', '2027-01-05', 'skipped'), block('3', '2027-01-06', 'completed'), block('4', '2027-01-07'), block('5', '2027-01-03')];
    expect(upcomingBlocks(blocks, blocks[0])).toBe(1);
  });
});

describe('changedFields', () => {
  it('sends only what changed, treating empty and absent as the same', () => {
    const before = task('1', '2027-01-04', { goalId: 'g', description: undefined, estimatedTime: 30 });
    expect(changedFields(before, { title: 'T1', description: '', goalId: 'g', estimatedTime: 30, tags: [] })).toEqual({});
    expect(changedFields(before, { title: 'New', goalId: undefined, estimatedTime: null })).toEqual({ title: 'New', goalId: '', estimatedTime: null });
  });
});

describe('keeping lists short', () => {
  const today = '2027-01-11';
  it('hides repeats after the next one, never what’s due', () => {
    const tasks = [task('late', '2027-01-04'), task('today', today), task('b', '2027-01-25'), task('a', '2027-01-18'), task('c', '2027-02-01'), task('single', '2027-02-01', { seriesId: undefined })];
    const { hidden, behind } = laterRepeats(tasks, today);
    expect([...hidden].sort()).toEqual(['b', 'c']);
    expect([...behind]).toEqual([['a', 2]]);
  });
  it('shows a missed repeating task once on Today', () => {
    const result = latestDue([task('1', '2027-01-04'), task('x', undefined, { seriesId: undefined }), task('3', '2027-01-06'), task('2', '2027-01-05')]);
    expect(result.map(r => [r.task.id, r.earlier])).toEqual([['3', 2], ['x', 0]]);
  });
  it('offers the next of each series in a dropdown, and the one already chosen', () => {
    const tasks = [task('2', '2027-01-11'), task('1', '2027-01-04'), task('3', '2027-01-18'), task('x', '2027-01-04', { seriesId: undefined })];
    expect(taskChoices(tasks).map(c => c.label)).toEqual(['T1 (Mon, Jan 4)', 'Tx']);
    expect(taskChoices(tasks, '3').map(c => c.task.id)).toEqual(['1', '3', 'x']);
  });
});

describe('overlapsHour', () => {
  const hours = (start: string, end: string) => Array.from({ length: 24 }, (_, h) => h).filter(h => overlapsHour(start, end, h));
  it.each([
    ['09:00', '10:00', [9]], ['09:00', '09:30', [9]], ['09:30', '10:30', [9, 10]], ['22:30', '00:00', [22, 23]],
  ])('%s to %s takes up %j', (start, end, expected) => expect(hours(start, end)).toEqual(expected));
});
