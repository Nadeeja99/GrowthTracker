'use client';

import { useId } from 'react';
import { Repeat as RepeatIcon } from 'lucide-react';
import { WeekdayPicker } from '@/components/ui/WeekdayPicker';
import type { Repeat } from '@/hooks/useRepeat';
import { scheduleLabel } from '@/lib/habitSchedule';
import { shortDate, weekdaysOf } from '@/lib/series';
import { cn } from '@/lib/utils';

/** "Saving adds 4 and removes 1." */
function describeChange({ added, removed }: { added: number; removed: number }): string {
  const parts = [added && `adds ${added}`, removed && `removes ${removed}`].filter(Boolean);
  return parts.length ? `Saving ${parts.join(' and ')}.` : 'The other dates stay the same.';
}

/** The last date something repeats. */
export function RepeatUntil({ repeat, start }: { repeat: Repeat; start: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Repeat Until</label>
      <input
        id={id}
        type="date"
        value={repeat.until}
        min={start}
        onChange={(e) => repeat.setUntil(e.target.value)}
        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
      />
    </div>
  );
}

/**
 * Makes something repeat, or changes when it does, and says what saving will
 * do. `children` go above the weekdays.
 */
export function RepeatFields({ repeat, noun, onToggle, children }: { repeat: Repeat; noun: 'task' | 'block'; onToggle?: () => void; children?: React.ReactNode }) {
  const { on, current, dates, change, error } = repeat;
  const toggle = () => { onToggle?.(); repeat.toggle(); };
  const last = dates[dates.length - 1];

  return (
    <div className={cn('rounded-lg border p-3', on ? 'border-blue-200 dark:border-blue-700 space-y-4' : 'border-gray-200 dark:border-gray-600')}>
      {current ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="flex items-center gap-1.5 text-sm text-gray-600 dark:text-gray-300">
            <RepeatIcon className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
            <span>
              <strong className="font-medium text-gray-900 dark:text-white">{scheduleLabel({ frequency: 'daily', targetCount: 1, daysOfWeek: weekdaysOf(current) })}</strong>
              {' '}until {shortDate(current[current.length - 1])}
            </span>
          </p>
          <button type="button" aria-expanded={on} onClick={toggle} className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline">
            {on ? 'Keep it as it is' : 'Change days or end date'}
          </button>
        </div>
      ) : (
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={on}
            onChange={toggle}
            className="w-4 h-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 focus:ring-2 focus:ring-blue-500"
          />
          <span className="flex items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-gray-300">
            <RepeatIcon className="w-4 h-4" aria-hidden="true" />
            Repeat this {noun}
          </span>
        </label>
      )}
      {on && (
        <>
          {children}
          <WeekdayPicker value={repeat.days} onChange={repeat.setDays} error={error} />
          {!error && dates.length > 0 && (
            <p aria-live="polite" className="text-sm text-gray-600 dark:text-gray-300">
              <strong className="font-semibold text-gray-900 dark:text-white">{dates.length} {noun}{dates.length === 1 ? '' : 's'}</strong>
              {dates.length === 1 ? `, ${noun === 'task' ? 'due' : 'on'} ${shortDate(last)}.` : `, from ${shortDate(dates[0])} to ${shortDate(last)}.`}
              {' '}
              {change
                ? `${describeChange(change)} Anything else you change here applies to all of them. Finished ones stay as they are.`
                : dates.length > 1 && 'Each has its own due date and is ticked off separately.'}
            </p>
          )}
        </>
      )}
    </div>
  );
}
