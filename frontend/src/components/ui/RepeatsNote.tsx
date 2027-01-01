import { Repeat } from 'lucide-react';

/** Marks an item as part of a repeating set: "Repeats · 11 more upcoming". */
export function RepeatsNote({ upcoming = 0 }: { upcoming?: number }) {
  return (
    <p className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
      <Repeat className="w-3 h-3 flex-shrink-0" aria-hidden="true" />
      {upcoming ? `Repeats · ${upcoming} more upcoming` : 'Repeats · last one'}
    </p>
  );
}
