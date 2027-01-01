import { describe, expect, it } from 'vitest';
import { addDaysToKey, dueLabel, lengthLabel, weekStartKey } from './dates';

describe('lengthLabel', () => {
  it.each([[45, '45m'], [60, '1h'], [85, '1h 25m'], [150, '2h 30m']])('%i minutes is %s', (minutes, label) => {
    expect(lengthLabel(minutes)).toBe(label);
  });
});

describe('week helpers', () => {
  it('weeks start on Sunday, like the calendar', () => {
    expect(weekStartKey(new Date(2026, 9, 25))).toBe('2026-10-25'); // Sunday
    expect(weekStartKey(new Date(2026, 9, 31, 23, 59))).toBe('2026-10-25'); // Saturday night
    expect(weekStartKey(new Date(2026, 10, 1))).toBe('2026-11-01');
  });

  it('adds days across month and year ends', () => {
    expect(addDaysToKey('2026-10-25', 7)).toBe('2026-11-01');
    expect(addDaysToKey('2027-01-03', -7)).toBe('2026-12-27');
  });
});

describe('dueLabel', () => {
  it.each([
    ['2027-01-07', 'Overdue by 3 days'], ['2027-01-09', 'Overdue by 1 day'], ['2027-01-10', 'Due today'],
    ['2027-01-11', 'Due tomorrow'], ['2027-01-12', 'Due in 2 days'], ['2027-01-13', 'Jan 13'],
  ])('%s is "%s" on 10 January', (key, label) => expect(dueLabel(key, 'Jan 13', '2027-01-10')).toBe(label));
});
