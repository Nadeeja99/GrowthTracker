// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScheduleActivity } from '@/types';
import type { OtherDates } from '@/lib/series';
import { ActivityForm } from './ActivityForm';

// Mondays, seen on Friday 1 January.
const block: ScheduleActivity = { id: '1', title: 'Gym', date: '2027-01-04', startTime: '09:00', endTime: '10:00', status: 'pending', seriesId: 's' };
const onSubmit = vi.fn();
const show = (over: Partial<ScheduleActivity> = {}, otherDates?: OtherDates) =>
  render(<ActivityForm goals={[]} tasks={[]} activity={{ ...block, ...over }} otherDates={otherDates} onSubmit={onSubmit} onCancel={vi.fn()} isMobile={false} />);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => { onSubmit.mockClear(); vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T12:00:00') }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('changing when a time block repeats', () => {
  it('starts from its days and end date, and skips a day that’s already finished', () => {
    show({}, { upcoming: ['2027-01-11', '2027-01-18'], taken: ['2027-01-14'] });
    expect(screen.getByText('until Mon, Jan 18', { exact: false })).toBeTruthy();
    click('Change days or end date');
    expect(screen.getByText('3 blocks')).toBeTruthy();
    click('Thursday');
    // 7 and (not 14) 21 January are Thursdays; the end date is still the 18th.
    expect(screen.getByText(/Saving adds 1\./)).toBeTruthy();
    click('Update 4 blocks');
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ date: '2027-01-04' }), ['2027-01-04', '2027-01-07', '2027-01-11', '2027-01-18']);
  });

  it('keeps its weekdays when the start moves to another week', () => {
    show({ date: '2027-01-31' }, { upcoming: ['2027-02-07', '2027-02-14'], taken: [] });
    click('Change days or end date');
    fireEvent.change(screen.getByLabelText('First day'), { target: { value: '2027-01-01' } });
    click('Update 7 blocks');
    expect(onSubmit.mock.calls[0][1].slice(0, 2)).toEqual(['2027-01-03', '2027-01-10']);
  });

  it('explains a choice that leaves nothing', () => {
    show({}, { upcoming: ['2027-01-11'], taken: [] });
    click('Change days or end date');
    click('Monday');
    click('Update');
    expect(screen.getByText('Choose at least one day')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('left alone, it saves as before; a single block can start repeating', () => {
    show({ seriesId: undefined });
    click('Update');
    expect(onSubmit.mock.calls[0][1]).toBeUndefined();
    fireEvent.click(screen.getByLabelText('Repeat this block'));
    click('Update 4 blocks');
    expect(onSubmit.mock.calls[1][1]).toEqual(['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
  });

  it('isn’t offered for a finished one', () => {
    show({ status: 'completed' });
    expect(screen.queryByLabelText('Repeat this block')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change days or end date' })).toBeNull();
  });
});
