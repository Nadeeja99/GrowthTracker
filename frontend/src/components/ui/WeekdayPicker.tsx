'use client';

import { useId } from 'react';
import { cn } from '@/lib/utils';
import { EVERY_DAY, WEEKDAYS } from '@/lib/habitSchedule';

const SHORTCUTS = [
  { label: 'Weekdays', days: [1, 2, 3, 4, 5] },
  { label: 'Weekends', days: [0, 6] },
  { label: 'Every day', days: EVERY_DAY },
];

/** Chooses days of the week, 0 (Sunday) to 6. Used wherever something repeats. */
export function WeekdayPicker({ value, onChange, label = 'Repeat On', error, hint }: {
  value: number[];
  onChange: (days: number[]) => void;
  label?: string;
  error?: string;
  hint?: string;
}) {
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId}>
      <span id={labelId} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{label}</span>
      <div className="flex gap-2">
        {WEEKDAYS.map((day, index) => {
          const chosen = value.includes(index);
          return (
            <button
              key={day}
              type="button"
              aria-label={day}
              aria-pressed={chosen}
              title={day}
              onClick={() => onChange(chosen ? value.filter(d => d !== index) : [...value, index].sort())}
              className={cn(
                'flex-1 h-10 rounded-lg text-sm font-semibold transition-all border-2',
                chosen
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:border-blue-300'
              )}
            >
              {day[0]}
            </button>
          );
        })}
      </div>
      <div className="flex gap-3 mt-1.5">
        {SHORTCUTS.map(({ label: name, days }) => (
          <button key={name} type="button" onClick={() => onChange(days)} className="text-xs text-blue-600 dark:text-blue-400 hover:underline">{name}</button>
        ))}
      </div>
      {error
        ? <p className="text-red-600 dark:text-red-400 text-xs mt-1">{error}</p>
        : hint && <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{hint}</p>}
    </div>
  );
}
