// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Goal, Task } from '@/types';
import { toDateKey } from '@/lib/dates';
import { GoalProgress } from './GoalProgress';

afterEach(cleanup);

const goal = { id: 'g1', name: 'AWS', color: '#3B82F6', category: 'high', targetHoursWeekly: 8, targetHoursDaily: 1, currentWeeklyHours: 2, streakDays: 1 } as Goal;
const task = (id: string, status: Task['status']) => ({ id, goalId: 'g1', title: id, status, dueDate: toDateKey(), subtasks: [], tags: [] }) as unknown as Task;
const show = (tasks: Task[]) => render(<GoalProgress goals={[goal]} tasks={tasks} habits={[]} onGoalClick={vi.fn()} isMobile={false} />);

describe('goal progress on Today', () => {
  it('says what the bar measures, with what was ticked below it', () => {
    show([task('a', 'completed'), task('b', 'todo')]);
    expect(screen.getByText('Hours this week').parentElement!.textContent).toBe('Hours this week2.0h / 8h25%');
    expect(screen.getByText('Tasks 1 of 2')).toBeTruthy();
  });

  it('leaves the line out for a goal with nothing planned', () => {
    show([]);
    expect(screen.queryByText('This week')).toBeNull();
  });
});
