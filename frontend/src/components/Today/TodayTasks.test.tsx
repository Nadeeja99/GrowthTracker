// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Task } from '@/types';
import { addDaysToKey, toDateKey } from '@/lib/dates';
import { dismiss, toastStore } from '@/lib/toast';
import { ConfirmProvider } from '@/components/ui/ConfirmDialog';
import { Toaster } from '@/components/ui/Toaster';
import { TodayTasks } from './TodayTasks';

const today = toDateKey();
const task = (title: string, days: number | null, over: Partial<Task> = {}): Task => ({
  id: title, title, priority: 'medium', status: 'todo', createdAt: '2027-01-01T00:00:00Z', subtasks: [], tags: [],
  dueDate: days === null ? undefined : addDaysToKey(today, days), ...over,
});
const handlers = { onCreateTask: vi.fn(), onUpdateTask: vi.fn(), onMoveTask: vi.fn(), onDeleteTask: vi.fn(), onUpdateSubTask: vi.fn(), onNavigate: vi.fn(), onStartFocus: vi.fn() };
const show = (tasks: Task[]) => render(
  <QueryClientProvider client={new QueryClient()}>
    <ConfirmProvider><TodayTasks goals={[]} tasks={tasks} isMobile={false} {...handlers} /><Toaster /></ConfirmProvider>
  </QueryClientProvider>
);
const names = () => within(screen.getByRole('list', { name: 'Today’s tasks' })).getAllByRole('heading').map(h => h.textContent);
const menu = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
  return screen.getAllByRole('menuitem').map(item => item.textContent);
};

beforeEach(() => Object.values(handlers).forEach(h => h.mockClear()));
afterEach(() => { cleanup(); toastStore.getSnapshot().forEach(t => dismiss(t.id)); });

describe('today’s tasks', () => {
  it('puts today’s first, then overdue and undated ones, and shows the rest on request', () => {
    show([
      task('Someday', null), task('Old', -5), task('Late', -1), task('Plain', 0), task('Urgent', 0, { priority: 'high' }),
      task('Finished', 0, { status: 'completed', completedAt: new Date().toISOString() }), task('Later', 3),
    ]);
    expect(names()).toEqual(['Urgent', 'Plain', 'Late', 'Old', 'Someday']);
    expect(screen.getByText('2 overdue · 1 of 5 done')).toBeTruthy();
    expect(screen.getByText('Overdue by 5 days')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 6' }));
    expect(names()).toContain('Finished');
  });

  it('marks one as missed, and can undo it', () => {
    show([task('Gym', -1, { status: 'in-progress' })]);
    expect(menu('Gym')).toEqual(['Details', 'Mark as missed', 'Move to today', 'Edit', 'Delete']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark as missed' }));
    expect(handlers.onUpdateTask).toHaveBeenLastCalledWith('Gym', { status: 'missed' });
    act(() => screen.getByRole('button', { name: 'Undo' }).click());
    expect(handlers.onUpdateTask).toHaveBeenLastCalledWith('Gym', { status: 'in-progress' });
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('moves one to tomorrow, and asks which of a repeating one to delete', async () => {
    const s = { seriesId: 's' };
    show([task('Gym', -2, s), task('Gym today', 0, s), task('Gym next', 7, s), task('Once', 0)]);
    expect(names()).toEqual(['Gym today', 'Once']);
    menu('Once');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to tomorrow' }));
    expect(handlers.onMoveTask).toHaveBeenCalledWith(expect.objectContaining({ id: 'Once' }), addDaysToKey(today, 1));
    menu('Gym today');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete this and 1 upcoming' }));
    await vi.waitFor(() => expect(handlers.onDeleteTask).toHaveBeenCalledWith('Gym today', 'upcoming'));
  });

  it('shows nothing when there’s nothing to do', () => {
    show([task('Later', 3)]);
    expect(screen.queryByRole('heading')).toBeNull();
  });
});
