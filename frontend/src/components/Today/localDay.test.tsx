// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Task } from '@/types';
import { ConfirmProvider } from '@/components/ui/ConfirmDialog';
import { WeeklyTrendsChart } from '@/components/Analytics/WeeklyTrendsChart';
import { TodayView } from './TodayView';

vi.mock('@/components/Coach/CoachCard', () => ({ CoachCard: () => null }));
vi.mock('@/hooks/data/useSkipRisk', () => ({ useSkipRisks: () => new Map() }));

// Sunday 3 January, 02:00 in Colombo, where it's still Saturday in UTC.
const NOW = new Date('2027-01-02T20:30:00Z');
const zone = process.env.TZ;
beforeEach(() => {
  process.env.TZ = 'Asia/Colombo';
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
});

const done = (title: string, completedAt: string): Task =>
  ({ id: title, title, priority: 'medium', status: 'completed', completedAt, createdAt: completedAt, subtasks: [], tags: [] });
const tasks = [
  done('After midnight', '2027-01-02T20:00:00Z'), // Sunday 01:30
  done('Saturday night', '2027-01-02T17:00:00Z'), // Saturday 22:30
  done('Early Saturday', '2027-01-01T21:00:00Z'), // Saturday 02:30
];

describe('tasks finished just after midnight, ahead of UTC', () => {
  it('count as done today, and last night’s don’t', () => {
    const fn = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ConfirmProvider>
          <TodayView
            goals={[]} activities={[]} tasks={tasks} habits={[]} dailyRating={null} isMobile={false}
            onActivityStatusChange={fn} onCompleteHabit={fn} onSaveDailyRating={fn} onNavigate={fn} onStartFocus={fn}
            onCreateTask={fn} onUpdateTask={fn} onMoveTask={fn} onDeleteTask={fn} onUpdateSubTask={fn}
          />
        </ConfirmProvider>
      </QueryClientProvider>
    );
    expect(screen.getByText('Tasks done').parentElement!.textContent).toBe('Tasks done1');
  });

  it('are on the right day in the Insights trends', () => {
    render(<WeeklyTrendsChart activities={[]} tasks={tasks} ratings={[]} timeRange="week" isMobile={false} />);
    const perDay = screen.getAllByText(/^\d+ tasks$/).map(bar => bar.textContent);
    expect(perDay.slice(-2)).toEqual(['2 tasks', '1 tasks']);
  });
});
