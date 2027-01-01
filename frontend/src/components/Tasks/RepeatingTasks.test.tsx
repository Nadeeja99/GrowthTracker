// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Goal, Task } from '@/types';
import { addDaysToKey, toDateKey } from '@/lib/dates';
import { ConfirmProvider } from '@/components/ui/ConfirmDialog';
import { TaskManager } from './TaskManager';

const goals = [{ id: 'g1', name: 'Money', color: '#000' }] as Goal[];
const today = toDateKey();
const repeat = (id: string, days: number): Task => ({
  id, goalId: 'g1', title: 'Review budget', priority: 'medium', status: 'todo', createdAt: '2027-01-01T00:00:00Z',
  subtasks: [], tags: [], dueDate: addDaysToKey(today, days), seriesId: 's',
});
const handlers = { onCreateTask: vi.fn(), onUpdateTask: vi.fn(), onDeleteTask: vi.fn(), onUpdateSubTask: vi.fn() };

const show = (tasks: Task[]) => render(
  <QueryClientProvider client={new QueryClient()}>
    <ConfirmProvider><TaskManager goals={goals} tasks={tasks} {...handlers} isMobile={false} /></ConfirmProvider>
  </QueryClientProvider>
);
const click = (name: string | RegExp, within_: ReturnType<typeof within> = screen) => fireEvent.click(within_.getByRole('button', { name }));

beforeEach(() => Object.values(handlers).forEach(h => h.mockClear()));
afterEach(cleanup);

describe('creating a repeating task', () => {
  it('follows the start date until days are chosen, and sends one due date each', () => {
    show([]);
    click('Add Task');
    fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'Review budget' } });
    fireEvent.click(screen.getByLabelText('Repeat this task'));
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '2027-01-04' } });
    expect(screen.getByRole('button', { name: 'Monday' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('4 tasks')).toBeTruthy();
    click('Create 4 Tasks');
    expect(handlers.onCreateTask).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Review budget', status: 'todo' }),
      ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']
    );
  });

  it('explains too many tasks, and no days', () => {
    show([]);
    click('Add Task');
    fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'Walk' } });
    fireEvent.click(screen.getByLabelText('Repeat this task'));
    fireEvent.change(screen.getByLabelText('Repeat Until'), { target: { value: addDaysToKey(today, 200) } });
    click('Every day');
    click(/^Create \d+ Tasks$/);
    expect(screen.getByText(/That’s 201 tasks/)).toBeTruthy();
    for (const day of ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']) click(day);
    click('Create Task', within(screen.getByRole('dialog')));
    expect(screen.getByText('Choose at least one day')).toBeTruthy();
    expect(handlers.onCreateTask).not.toHaveBeenCalled();
  });

  it('an ordinary task is unchanged', () => {
    show([]);
    click('Add Task');
    fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'Once' } });
    click('Create Task', within(screen.getByRole('dialog')));
    expect(handlers.onCreateTask.mock.calls[0][1]).toBeUndefined();
  });
});

describe('a series in the list', () => {
  const tasks = [repeat('1', 1), repeat('2', 8), repeat('3', 15)];

  it('shows the next one, and the rest on request', () => {
    show(tasks);
    expect(screen.getAllByRole('heading', { name: 'Review budget' })).toHaveLength(1);
    click('Show 2 more');
    expect(screen.getAllByRole('heading', { name: 'Review budget' })).toHaveLength(3);
    click('Show fewer');
    expect(screen.getAllByRole('heading', { name: 'Review budget' })).toHaveLength(1);
  });

  const editTitle = () => {
    show(tasks);
    click('Edit Review budget');
    fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'Budget' } });
    click('Update Task');
  };

  it('asks whether a change is for the rest, and sends only what changed', async () => {
    editTitle();
    click('Change this and 2 upcoming', within(await screen.findByRole('alertdialog')));
    await waitFor(() => expect(handlers.onUpdateTask).toHaveBeenCalledWith('1', { title: 'Budget' }, 'upcoming'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the form and its edits when that’s cancelled', async () => {
    editTitle();
    click('Cancel', within(await screen.findByRole('alertdialog')));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByLabelText('Task title')).toHaveProperty('value', 'Budget');
    expect(handlers.onUpdateTask).not.toHaveBeenCalled();
  });

  it('doesn’t ask when only the status changed', async () => {
    show(tasks);
    click('Edit Review budget');
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'in-progress' } });
    click('Update Task');
    await waitFor(() => expect(handlers.onUpdateTask).toHaveBeenCalledWith('1', { status: 'in-progress' }, 'one'));
  });

  it('deletes one or the rest too, starting on Cancel', async () => {
    show(tasks);
    click('Delete Review budget');
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(document.activeElement).toBe(dialog.getByRole('button', { name: 'Cancel' }));
    click('Delete only this one', dialog);
    await waitFor(() => expect(handlers.onDeleteTask).toHaveBeenCalledWith('1', 'one'));
  });

  it('the last one just asks to confirm', async () => {
    show([repeat('1', 1)]);
    click('Delete Review budget');
    click('Delete', within(await screen.findByRole('alertdialog')));
    await waitFor(() => expect(handlers.onDeleteTask).toHaveBeenCalledWith('1', 'one'));
  });
});
