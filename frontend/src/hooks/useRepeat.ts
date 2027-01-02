'use client';

import { useState } from 'react';
import { addDaysToKey, parseDateKey, toDateKey } from '@/lib/dates';
import { repeatChange, repeatDates, weekdaysOf, type OtherDates } from '@/lib/series';

/** What's being edited, and the other dates in its series (none if it doesn't repeat yet). */
export interface RepeatItem extends OtherDates {
  date?: string;
  repeats: boolean;
}

/**
 * The repeat part of a form: which weekdays, and until when. Until they're
 * chosen, they follow the start date: that weekday, for four weeks. Something
 * that already repeats starts from its own days and end date.
 */
export function useRepeat({ start, max, item }: { start: string; max: number; item?: RepeatItem }) {
  const [on, setOn] = useState(false);
  const [chosenDays, setChosenDays] = useState<number[] | null>(null);
  const [chosenUntil, setChosenUntil] = useState<string | null>(null);
  const [error, setError] = useState('');

  const days = chosenDays ?? (start ? [parseDateKey(start).getDay()] : []);
  const until = chosenUntil ?? (start ? addDaysToKey(start, 27) : '');
  // The dates it has now, from this one on. Changing them never adds one in
  // the past, or doubles one that's finished.
  const current = item?.date ? [item.date, ...item.upcoming] : [];
  const today = toDateKey();
  const dates = on
    ? repeatDates(start, until, days).filter(date => !item || current.includes(date) || (date >= today && !item.taken.includes(date)))
    : [];

  return {
    on, days, until, dates, error,
    /** It repeats already, so the form shows when and offers to change that. */
    current: item?.repeats && current.length ? current : null,
    /** What saving would add and remove; null for something new. */
    change: item ? repeatChange(dates, item.upcoming) : null,
    toggle() {
      if (!on && item?.repeats && current.length) {
        setChosenDays(weekdaysOf(current));
        setChosenUntil(current[current.length - 1]);
      }
      setOn(!on);
      setError('');
    },
    setDays(next: number[]) { setChosenDays(next); setError(''); },
    setUntil(next: string) { setChosenUntil(next); setError(''); },
    clearError() { setError(''); },
    /** Explains what's wrong, if anything. True when it can be saved. */
    validate(noun: string): boolean {
      const problem = !on ? ''
        : !start || !until ? 'Choose a start and an end date'
        : until < start ? 'The end date must be after the start'
        : !days.length ? 'Choose at least one day'
        : !dates.length ? 'None of those days fall between the two dates'
        : dates.length > max ? `That’s ${dates.length} ${noun}s. Choose fewer days or an earlier end date, for ${max} at most.`
        : '';
      setError(problem);
      return !problem;
    },
  };
}

export type Repeat = ReturnType<typeof useRepeat>;
