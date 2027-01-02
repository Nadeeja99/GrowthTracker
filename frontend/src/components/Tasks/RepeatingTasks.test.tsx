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
const handlers = { onCreateTask: vi.fn(), onUpdateTask: vi.fn(), onMoveTask: vi.fn(), onDeleteTask: vi.fn(), onUpdateSubTask: vi.fn() };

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

  // Everything but ticking off and the timer is in the row's menu.
  const choose = (action: string) => {
    click('Actions for Review budget');
    fireEvent.click(screen.getByRole('menuitem', { name: action }));
  };

  it('shows the next one, and its other dates on request', () => {
    show(tasks);
    expect(screen.getAllByRole('heading', { name: 'Review budget' })).toHaveLength(1);
    expect(screen.queryByRole('list', { name: /Other dates/ })).toBeNull();
    click('2 more of Review budget');
    const dates = within(screen.getByRole('list', { name: 'Other dates of Review budget' }));
    expect(dates.getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(dates.getAllByRole('button', { name: /as done/ })[1]);
    expect(handlers.onUpdateTask).toHaveBeenCalledWith('3', { status: 'completed' });
  });

  it('lists today’s and upcoming ones apart, without the finished ones', () => {
    const single = (id: string, title: string, over: Partial<Task>) => ({ ...repeat(id, 0), title, seriesId: undefined, ...over });
    show([
      single('a', 'Pay rent', { estimatedTime: 20 }), single('b', 'Old', { status: 'completed', completedAt: '2026-01-01T09:00:00Z' }),
      single('c', 'Call home', { status: 'completed', completedAt: new Date().toISOString() }), ...tasks,
    ]);
    const names = (list: string) => within(screen.getByRole('list', { name: list })).getAllByRole('heading').map(h => h.textContent);
    expect(names('Today’s tasks')).toEqual(['Pay rent', 'Call home']);
    expect(names('Upcoming tasks')).toEqual(['Review budget']);
    expect(screen.getByText('1 of 2 done · about 20m left')).toBeTruthy();
    click('View 2 completed');
    expect(names('Completed tasks')).toEqual(['Call home', 'Old']);
  });

  it('keeps missed ones behind a link, where they can still be done', () => {
    show([repeat('1', -14), repeat('2', -7), repeat('3', 7), { ...repeat('4', -1), title: 'Pay rent', seriesId: undefined }]);
    const names = (list: string) => within(screen.getByRole('list', { name: list })).getAllByRole('heading').map(h => h.textContent);
    expect(names('Today’s tasks')).toEqual(['Pay rent']);
    expect(names('Upcoming tasks')).toEqual(['Review budget']);
    click('View 2 missed');
    expect(names('Missed tasks')).toEqual(['Review budget']);
    click('1 more of Review budget');
    fireEvent.click(within(screen.getByRole('list', { name: 'Other dates of Review budget' })).getByRole('button', { name: /as done/ }));
    expect(handlers.onUpdateTask).toHaveBeenCalledWith('1', { status: 'completed' });
    choose('Move to today');
    expect(handlers.onMoveTask).toHaveBeenCalledWith(expect.objectContaining({ id: '2' }), today);
    click('Back to today and upcoming');
    expect(names('Today’s tasks')).toEqual(['Pay rent']);
  });

  it('a missed task given a new day is to be done again', async () => {
    show([{ ...repeat('1', -3), seriesId: undefined, status: 'missed' }]);
    click('View 1 missed');
    choose('Edit');
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: addDaysToKey(today, 2) } });
    click('Update Task');
    await waitFor(() => expect(handlers.onUpdateTask).toHaveBeenCalledWith('1', expect.objectContaining({ status: 'todo', dueDate: addDaysToKey(today, 2) })));
  });

  it('changes its days and end date, saying what that adds and removes', async () => {
    const at = (key: string, id: string): Task => ({ ...repeat(id, 0), dueDate: key });
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T12:00:00') });
    try {
      show([at('2027-01-04', '1'), at('2027-01-11', '2'), at('2027-01-18', '3')]);
      choose('Edit');
      expect(screen.getByText('until Mon, Jan 18', { exact: false })).toBeTruthy();
      click('Change days or end date');
      expect(screen.getByRole('button', { name: 'Monday' }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByText(/The other dates stay the same/)).toBeTruthy();
      click('Thursday');
      fireEvent.change(screen.getByLabelText('Repeat Until'), { target: { value: '2027-01-14' } });
      expect(screen.getByText(/Saving adds 2 and removes 1\./)).toBeTruthy();
      fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'Budget' } });
      click('Update 4 Tasks');
      await waitFor(() => expect(handlers.onUpdateTask).toHaveBeenCalledWith('1', { title: 'Budget' }, 'upcoming', ['2027-01-04', '2027-01-07', '2027-01-11', '2027-01-14']));
      expect(screen.queryByRole('alertdialog')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('makes an ordinary task repeat', async () => {
    show([{ ...repeat('1', 3), seriesId: undefined }]);
    choose('Edit');
    fireEvent.click(screen.getByLabelText('Repeat this task'));
    click('Update 4 Tasks');
    await waitFor(() => expect(handlers.onUpdateTask).toHaveBeenCalledWith('1', {}, 'upcoming', [3, 10, 17, 24].map(n => addDaysToKey(today, n))));
  });

  it('warns when moving them all would change their weekdays', async () => {
    show(tasks);
    choose('Edit');
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: addDaysToKey(today, 3) } });
    click('Update Task');
    expect((await screen.findByRole('alertdialog')).textContent).toContain('onto different weekdays');
  });

  const editTitle = () => {
    show(tasks);
    choose('Edit');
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
    choose('Edit');
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'in-progress' } });
    click('Update Task');
    await waitFor(() => expect(handlers.onUpdateTask).toHaveBeenCalledWith('1', { status: 'in-progress' }, 'one'));
  });

  it('deletes one or the rest too, starting on Cancel', async () => {
    show(tasks);
    choose('Delete');
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(document.activeElement).toBe(dialog.getByRole('button', { name: 'Cancel' }));
    click('Delete only this one', dialog);
    await waitFor(() => expect(handlers.onDeleteTask).toHaveBeenCalledWith('1', 'one'));
  });

  it('the last one just asks to confirm', async () => {
    show([repeat('1', 1)]);
    choose('Delete');
    click('Delete', within(await screen.findByRole('alertdialog')));
    await waitFor(() => expect(handlers.onDeleteTask).toHaveBeenCalledWith('1', 'one'));
  });
});
