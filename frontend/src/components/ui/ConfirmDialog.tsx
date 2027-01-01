'use client';

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Repeat } from 'lucide-react';
import { useDialog } from '@/hooks/useDialog';
import { cn } from '@/lib/utils';
import type { SeriesScope } from '@/lib/series';

interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
}

interface ScopeOptions {
  title: string;
  message?: string;
  /** What the buttons do, e.g. "Delete". */
  verb: string;
  /** How many others come after this one. */
  upcoming: number;
  destructive?: boolean;
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;
type AskScope = (options: ScopeOptions) => Promise<SeriesScope | null>;
type Question =
  | { kind: 'confirm'; options: ConfirmOptions }
  | { kind: 'scope'; options: ScopeOptions };
type Answer = SeriesScope | null;

const ConfirmContext = createContext<{ confirm: Confirm; askScope: AskScope } | undefined>(undefined);

const SOLID = { red: 'text-white bg-red-600 hover:bg-red-700', blue: 'text-white bg-blue-600 hover:bg-blue-700' };
const OUTLINE = {
  red: 'border border-red-300 dark:border-red-700 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20',
  blue: 'border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700',
};
const CANCEL = 'text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600';
const BUTTON = 'px-4 py-2 rounded-lg text-sm font-medium transition-colors';

function QuestionDialog({ question: { kind, options }, onAnswer }: { question: Question; onAnswer: (answer: Answer) => void }) {
  const dialogRef = useDialog<HTMLDivElement>(() => onAnswer(null));
  const red = kind === 'confirm' || options.destructive;
  const tone = red ? 'red' : 'blue';
  const Icon = kind === 'confirm' ? AlertTriangle : Repeat;
  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={e => e.target === e.currentTarget && onAnswer(null)}>
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={options.message ? 'confirm-message' : undefined}
        className="w-full max-w-sm rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-xl p-6"
      >
        <div className="flex gap-3">
          <div className={cn('flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center', red ? 'bg-red-50 dark:bg-red-900/30' : 'bg-blue-50 dark:bg-blue-900/30')}>
            <Icon className={cn('w-5 h-5', red ? 'text-red-600 dark:text-red-400' : 'text-blue-600 dark:text-blue-400')} />
          </div>
          <div className="min-w-0">
            <h2 id="confirm-title" className="font-semibold text-gray-900 dark:text-white break-words">{options.title}</h2>
            {options.message && (
              <p id="confirm-message" className="mt-1 text-sm text-gray-500 dark:text-gray-400">{options.message}</p>
            )}
          </div>
        </div>
        {kind === 'confirm' ? (
          <div className="mt-6 flex justify-end gap-2">
            {/* Cancel comes first so it receives initial focus: the safe default. */}
            <button onClick={() => onAnswer(null)} className={cn(BUTTON, CANCEL)}>Cancel</button>
            <button onClick={() => onAnswer('one')} className={cn(BUTTON, SOLID.red)}>{options.confirmLabel ?? 'Delete'}</button>
          </div>
        ) : (
          <div className="mt-6 flex flex-col gap-2">
            {/* One tap each. The narrower choice leads; deleting starts on Cancel. */}
            <button onClick={() => onAnswer('one')} className={cn(BUTTON, SOLID[tone])}>{options.verb} only this one</button>
            <button onClick={() => onAnswer('upcoming')} className={cn(BUTTON, OUTLINE[tone])}>{options.verb} this and {options.upcoming} upcoming</button>
            <button autoFocus={options.destructive} onClick={() => onAnswer(null)} className={cn(BUTTON, CANCEL)}>Cancel</button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Provides `useConfirm()` and `useAskScope()`: accessible, promise-based replacements for window.confirm. */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [question, setQuestion] = useState<Question | null>(null);
  const resolveRef = useRef<((answer: Answer) => void) | null>(null);

  const ask = useCallback((next: Question) => {
    setQuestion(next);
    return new Promise<Answer>(resolve => {
      resolveRef.current = resolve;
    });
  }, []);

  const value = useMemo(() => ({
    confirm: (options: ConfirmOptions) => ask({ kind: 'confirm', options }).then(answer => answer !== null),
    askScope: (options: ScopeOptions) => ask({ kind: 'scope', options }),
  }), [ask]);

  const finish = (answer: Answer) => {
    resolveRef.current?.(answer);
    resolveRef.current = null;
    setQuestion(null);
  };

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {question && <QuestionDialog question={question} onAnswer={finish} />}
    </ConfirmContext.Provider>
  );
}

function useQuestions() {
  const context = useContext(ConfirmContext);
  if (!context) throw new Error('useConfirm must be used within a ConfirmProvider');
  return context;
}

/** Asks yes or no before something that can't be undone. */
export const useConfirm = () => useQuestions().confirm;

/** Asks whether a change to something repeating is for it alone; null means cancelled. */
export const useAskScope = () => useQuestions().askScope;
