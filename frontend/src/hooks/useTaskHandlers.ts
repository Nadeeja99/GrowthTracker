'use client';

import type { TaskHandlers } from '@/components/Tasks/useTaskDialogs';
import { useCheckIns } from '@/hooks/data/useCheckIns';
import { useTaskMutations } from '@/hooks/data/useTasks';
import { toDateKey } from '@/lib/dates';
import { shortDate } from '@/lib/series';
import { toast } from '@/lib/toast';

/** Saves changes to tasks. A change of status alone is a check-in, so it works offline. */
export function useTaskHandlers(): TaskHandlers {
  const t = useTaskMutations();
  const checkIn = useCheckIns();

  return {
    onCreateTask: (task, dueDates) => (dueDates ? t.createRepeating.mutate({ task, dueDates }) : t.create.mutate(task)),
    onUpdateTask: (id, updates, scope, repeatDates) => {
      const keys = Object.keys(updates);
      if (repeatDates) t.repeat.mutate({ id, updates, repeatDates });
      else if (keys.length === 1 && updates.status) checkIn.task(id, updates.status);
      else t.update.mutate({ id, updates, scope });
    },
    onMoveTask: (task, date) => t.update.mutate(
      { id: task.id, updates: { dueDate: date, ...(task.status === 'missed' && { status: 'todo' }) } },
      { onSuccess: () => toast.success(`“${task.title}” is now due ${date === toDateKey() ? 'today' : shortDate(date)}.`) }
    ),
    onDeleteTask: (id, scope) => t.remove.mutate({ id, scope }),
    onUpdateSubTask: (taskId, subtaskId, updates) => checkIn.subtask(taskId, subtaskId, !!updates.completed),
  };
}
