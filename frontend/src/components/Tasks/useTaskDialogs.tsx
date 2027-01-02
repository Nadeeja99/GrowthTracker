'use client';

import { useState } from 'react';
import type { Goal, SubTask, Task } from '@/types';
import { useAskScope, useConfirm } from '@/components/ui/ConfirmDialog';
import { toDateKey } from '@/lib/dates';
import { SeriesScope, changedFields, missedIds, moveNote, quickMove, taskDates, upcomingInSeries } from '@/lib/series';
import { toast } from '@/lib/toast';
import { TaskDetails } from './TaskDetails';
import { TaskForm } from './TaskForm';
import type { TaskActions } from './TaskRow';

/** How changes to tasks are saved; useTaskHandlers() is the real one. */
export interface TaskHandlers {
  /** With due dates, it repeats: one task for each. */
  onCreateTask: (task: Omit<Task, 'id' | 'createdAt'>, dueDates?: string[]) => void;
  /** With repeat dates, they become when it and the ones after it are due. */
  onUpdateTask: (taskId: string, updates: Partial<Task>, scope?: SeriesScope, repeatDates?: string[]) => void;
  onMoveTask: (task: Task, date: string) => void;
  onDeleteTask: (taskId: string, scope?: SeriesScope) => void;
  onUpdateSubTask: (taskId: string, subTaskId: string, updates: Partial<SubTask>) => void;
}

interface TaskDialogsOptions extends TaskHandlers {
  goals: Goal[];
  /** All of them, so the rest of a series can be found. */
  tasks: Task[];
  isMobile: boolean;
}

/** What can be done to a task, with the dialogs for it. Render `dialogs` once. */
export function useTaskDialogs({ goals, tasks, isMobile, onCreateTask, onUpdateTask, onMoveTask, onDeleteTask, onUpdateSubTask }: TaskDialogsOptions) {
  const confirm = useConfirm();
  const askScope = useAskScope();
  const [form, setForm] = useState<{ task: Task | null } | null>(null);
  const [selected, setSelected] = useState<Task | null>(null);

  const submit = async (taskData: Omit<Task, 'id' | 'createdAt'>, dueDates?: string[]) => {
    const editing = form?.task;
    // Giving a missed task a new day means it's to be done after all.
    const newDate = dueDates?.[0] ?? taskData.dueDate;
    if (editing?.status === 'missed' && taskData.status === 'missed' && newDate !== editing.dueDate && (!newDate || newDate >= toDateKey())) {
      taskData = { ...taskData, status: 'todo' };
    }

    if (!editing) {
      onCreateTask(taskData, dueDates);
    } else if (dueDates) {
      // The form has already said this is for all of them, and what it adds or removes.
      const changes = changedFields<Task>(editing, taskData);
      delete changes.dueDate; // the first of the dates
      onUpdateTask(editing.id, changes, 'upcoming', dueDates);
    } else if (!editing.seriesId) {
      onUpdateTask(editing.id, taskData);
    } else {
      const changes = changedFields<Task>(editing, taskData);
      // Ticking things off is about this one; anything else could be meant for the rest too.
      const titles = (list: SubTask[]) => list.map(st => st.title).join('\n');
      const shared = Object.keys(changes).some(key =>
        key !== 'status' && (key !== 'subtasks' || titles(editing.subtasks) !== titles(taskData.subtasks)));
      const upcoming = upcomingInSeries(tasks, editing).length;
      let scope: SeriesScope | null = 'one';
      if (shared && upcoming) {
        scope = await askScope({
          title: 'This task repeats',
          message: changes.dueDate
            ? moveNote(editing.dueDate!, changes.dueDate)
            : 'Finished ones stay as they are.',
          verb: 'Change',
          upcoming,
        });
        if (!scope) return; // the form stays open, with the edits in it
      }
      if (Object.keys(changes).length) onUpdateTask(editing.id, changes, scope);
    }
    setForm(null);
  };

  const remove = async (task: Task) => {
    const title = `Delete "${task.title}"?`;
    const message = 'Its subtasks are deleted too. This can’t be undone.';
    const upcoming = upcomingInSeries(tasks, task).length;
    const scope = upcoming
      ? await askScope({ title, message, verb: 'Delete', upcoming, destructive: true })
      : (await confirm({ title, message })) && 'one';
    if (scope) onDeleteTask(task.id, scope);
  };

  const setStatus = (task: Task, status: Task['status']) => {
    onUpdateTask(task.id, { status });
    // It leaves the list, so say where it went and offer the way back.
    if (status === 'missed') {
      toast.success(`“${task.title}” is marked as missed.`, { label: 'Undo', onSelect: () => onUpdateTask(task.id, { status: task.status }) });
    }
  };

  const edit = (task: Task | null) => setForm({ task });
  const toggleSubTask = (taskId: string, subTaskId: string, completed: boolean) => onUpdateSubTask(taskId, subTaskId, { completed });

  const actions: TaskActions = {
    onToggle: task => setStatus(task, task.status === 'completed' ? 'todo' : 'completed'),
    onToggleSubTask: toggleSubTask,
    onOpen: setSelected,
    onEdit: edit,
    onDelete: remove,
    onMissed: task => setStatus(task, 'missed'),
    onMove: onMoveTask,
    moveFor: task => quickMove(tasks, task),
  };

  const dialogs = (
    <>
      {form && (
        <TaskForm
          key={form.task?.id ?? 'new'}
          goals={goals}
          task={form.task}
          otherDates={form.task ? taskDates(tasks, form.task) : undefined}
          onSubmit={submit}
          onCancel={() => setForm(null)}
          isMobile={isMobile}
        />
      )}
      {selected && (
        <TaskDetails
          task={selected}
          missed={missedIds(tasks).has(selected.id)}
          goal={goals.find(g => g.id === selected.goalId)}
          onClose={() => setSelected(null)}
          onEdit={() => { edit(selected); setSelected(null); }}
          onDelete={() => { remove(selected); setSelected(null); }}
          onStatusChange={status => { setStatus(selected, status); setSelected(null); }}
          onSubTaskToggle={toggleSubTask}
          isMobile={isMobile}
        />
      )}
    </>
  );

  return { create: () => edit(null), actions, dialogs };
}
