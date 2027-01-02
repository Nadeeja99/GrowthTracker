import { describe, expect, it } from 'vitest';
import type { ScheduleActivity, Task } from '@/types';
import { overlapsHour } from './dates';
import { changedFields, groupTasks, missedIds, quickMove, repeatChange, repeatDates, taskChoices, tasksToDo, blockDates, moveNote, taskDates, upcomingBlocks, upcomingInSeries, weekdaysOf } from './series';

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

describe('changing when something repeats', () => {
  it('finds its weekdays, leaving out one that was moved', () => {
    expect(weekdaysOf(['2027-01-04', '2027-01-06', '2027-01-11', '2027-01-13', '2027-01-18', '2027-01-21', '2027-01-25', '2027-01-27'])).toEqual([1, 3]);
    expect(weekdaysOf(['2027-01-31'])).toEqual([0]);
  });
  it('counts what’s added and removed after the task itself', () => {
    expect(repeatChange(['2027-01-04', '2027-01-06', '2027-01-11'], ['2027-01-11', '2027-01-18'])).toEqual({ added: 1, removed: 1 });
    expect(repeatChange(['2027-01-04'], ['2027-01-11'])).toEqual({ added: 0, removed: 1 });
    // The task takes the first date, so another one on it isn't needed.
    expect(repeatChange(['2027-01-06', '2027-01-13'], ['2027-01-06', '2027-01-13'])).toEqual({ added: 0, removed: 1 });
  });
});

describe('what comes after in a series', () => {
  it('counts unfinished tasks due later, of the same series', () => {
    const first = task('1', '2027-01-04');
    const tasks = [first, task('2', '2027-01-11'), task('3', '2027-01-18', { status: 'completed' }), task('4', '2027-01-25', { seriesId: 'other' }), task('5', '2026-12-28'), task('6')];
    expect(upcomingInSeries(tasks, first).map(t => t.id)).toEqual(['2']);
    expect(upcomingInSeries(tasks, task('7', '2027-01-01', { seriesId: undefined }))).toEqual([]);
  });
  it('leaves done and skipped blocks out', () => {
    const block = (id: string, date: string, status: ScheduleActivity['status'] = 'pending'): ScheduleActivity =>
      ({ id, date, status, title: 'Gym', startTime: '09:00', endTime: '10:00', seriesId: 's' });
    const blocks = [block('1', '2027-01-04'), block('2', '2027-01-05', 'skipped'), block('3', '2027-01-06', 'completed'), block('4', '2027-01-07'), block('5', '2027-01-03')];
    expect(upcomingBlocks(blocks, blocks[0]).map(b => b.id)).toEqual(['4']);
    // An edit can't change, or double, the finished and earlier ones.
    expect(blockDates(blocks, blocks[0])).toEqual({ upcoming: ['2027-01-07'], taken: ['2027-01-05', '2027-01-06', '2027-01-03'] });
    expect(taskDates([task('1', '2027-01-04', { seriesId: undefined }), task('2', '2027-01-05', { seriesId: undefined })], task('1', '2027-01-04', { seriesId: undefined }))).toEqual({ upcoming: [], taken: [] });
  });
});

describe('moving a series', () => {
  it('warns only when the weekdays would change', () => {
    expect(moveNote('2027-01-31', '2027-01-03')).not.toContain('weekdays');
    expect(moveNote('2027-01-31', '2027-01-01')).toContain('onto different weekdays');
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
  const alone = { seriesId: undefined };
  const shape = (tasks: Task[]) => {
    const { today: due, done, upcoming, missed } = groupTasks(tasks, today);
    const ids = (rows: typeof due) => rows.map(r => [r.task.id, r.others.map(t => t.id)]);
    return { today: ids(due), done: done.map(t => t.id), upcoming: ids(upcoming), missed: ids(missed) };
  };
  it('puts what’s due in Today and gives each series one line', () => {
    expect(shape([
      task('late', '2027-01-04'), task('today', today), task('b', '2027-01-25'), task('a', '2027-01-18'),
      task('n2', '2027-01-20', { seriesId: 'next' }), task('n1', '2027-01-13', { seriesId: 'next' }),
      task('old', '2027-01-02', alone), task('single', '2027-02-01', alone), task('someday', undefined, alone),
    ])).toEqual({
      today: [['today', ['a', 'b']], ['old', []]],
      done: [],
      upcoming: [['n1', ['n2']], ['single', []], ['someday', []]],
      missed: [['late', []]],
    });
  });
  it('keeps what was finished today, and moves on to the next one', () => {
    const at = (key: string) => new Date(`${key}T12:00:00`).toISOString();
    expect(shape([
      task('1', today, { status: 'completed', completedAt: at(today) }), task('2', '2027-01-18'), task('3', '2027-01-25'),
      task('0', '2027-01-04', { status: 'completed', completedAt: at('2027-01-04') }),
    ])).toEqual({ today: [], done: ['1'], upcoming: [['2', ['3']]], missed: [] });
  });
  it('a repeat whose date was cleared stands on its own', () => {
    expect(shape([task('1', '2027-01-18'), task('2', undefined)]).upcoming).toEqual([['1', []], ['2', []]]);
  });
  it('a repeating task is overdue for one day, then missed; a one-time task stays overdue', () => {
    expect(shape([task('1', '2027-01-08'), task('2', '2027-01-09'), task('3', '2027-01-10'), task('4', '2027-01-12')]))
      .toEqual({ today: [['3', ['4']]], done: [], upcoming: [], missed: [['2', ['1']]] });
    expect([...missedIds([
      task('a', '2027-01-09', { seriesId: 'a' }), task('b', '2027-01-08', { seriesId: 'b', status: 'in-progress' }),
      task('c', '2026-12-01', alone), task('d', undefined), task('e', '2027-01-08', { seriesId: 'b', status: 'completed' }),
    ], '2027-01-10')]).toEqual(['b']);
  });
  it('is missed once the next one comes due, even if that one is finished', () => {
    expect([...missedIds([task('1', '2027-01-10'), task('2', today, { status: 'completed' })], today)]).toEqual(['1']);
  });
  it('one marked as missed leaves the list, and isn’t changed along with the rest', () => {
    const marked = task('1', today, { status: 'missed' });
    const tasks = [marked, task('0', '2027-01-04'), task('2', '2027-01-18'), task('x', '2027-01-01', { ...alone, status: 'missed' })];
    expect(shape(tasks)).toEqual({ today: [], done: [], upcoming: [['2', []]], missed: [['1', ['0']], ['x', []]] });
    expect(upcomingInSeries(tasks, tasks[1]).map(t => t.id)).toEqual(['2']);
    expect(tasksToDo([marked, tasks[2], tasks[3]]).map(t => t.id)).toEqual(['2']);
    expect(tasksToDo([marked, tasks[2], tasks[3]], 'x').map(t => t.id)).toEqual(['2', 'x']);
  });
  it('offers today for what’s late, tomorrow for what’s due today, and never a day the series already has', () => {
    const move = (t: Task, ...others: Task[]) => quickMove([t, ...others], t, today)?.date ?? null;
    expect(move(task('1', '2027-01-08', alone))).toBe(today);
    expect(move(task('1', undefined, alone))).toBe(today);
    expect(move(task('1', today))).toBe('2027-01-12');
    expect(move(task('1', today, { status: 'missed' }))).toBe(today);
    expect(move(task('1', '2027-01-10'), task('2', today))).toBeNull();
    expect(move(task('1', today), task('2', '2027-01-12'))).toBeNull();
    expect(move(task('1', '2027-01-20'))).toBeNull();
    expect(move(task('1', '2027-01-08', { status: 'completed' }))).toBeNull();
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
