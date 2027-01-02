'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Task } from '@/types';
import { apiClient, BackendTask } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { withPendingTasks } from '@/lib/checkIns';
import { toast } from '@/lib/toast';
import { repeatedMessage, type SeriesScope } from '@/lib/series';
import { mapBackendTaskToFrontend, mapFrontendTaskToBackend, mapFrontendTaskUpdateToBackend } from '@/lib/taskMapper';

export function useTasks() {
  return useQuery({
    queryKey: queryKeys.tasks,
    queryFn: async () => withPendingTasks((await apiClient.getTasks()).data!.tasks.map(mapBackendTaskToFrontend)),
  });
}

export function useTaskMutations() {
  const queryClient = useQueryClient();

  const putTask = (backendTask: BackendTask, { prepend = false } = {}) => {
    const task = mapBackendTaskToFrontend(backendTask);
    queryClient.setQueryData<Task[]>(queryKeys.tasks, old => {
      if (old?.some(t => t.id === task.id)) return old.map(t => (t.id === task.id ? task : t));
      return prepend ? [task, ...(old ?? [])] : [...(old ?? []), task];
    });
  };

  const create = useMutation({
    meta: { action: 'create the task' },
    mutationFn: (task: Omit<Task, 'id' | 'createdAt'>) => apiClient.createTask(mapFrontendTaskToBackend(task)),
    onSuccess: res => putTask(res.data!.task, { prepend: true }),
  });

  const refetch = () => queryClient.invalidateQueries({ queryKey: queryKeys.tasks });

  // One ordinary task per due date.
  const createRepeating = useMutation({
    meta: { action: 'create the repeating task' },
    mutationFn: ({ task, dueDates }: { task: Omit<Task, 'id' | 'createdAt'>; dueDates: string[] }) => {
      const { title, description, priority, estimatedTime, goalId, tags, subtasks } = mapFrontendTaskToBackend(task);
      return apiClient.createRepeatingTask({ title, description, priority, estimatedTime, goalId, tags, subtasks, dueDates });
    },
    onSuccess: (res, { task }) => {
      const { count } = res.data!;
      toast.success(count === 1 ? `Added “${task.title}”.` : `Added “${task.title}” ${count} times, each with its own due date.`);
      return refetch();
    },
  });

  const update = useMutation({
    meta: { action: 'save the task' },
    mutationFn: ({ id, updates, scope }: { id: string; updates: Partial<Task>; scope?: SeriesScope }) =>
      apiClient.updateTask(id, mapFrontendTaskUpdateToBackend(updates), scope),
    onSuccess: (res, { scope }) => {
      putTask(res.data!.task);
      if (scope === 'upcoming') return refetch();
    },
  });

  // Saves a task and sets the dates it repeats on from now on.
  const repeat = useMutation({
    meta: { action: 'save the repeating task' },
    mutationFn: ({ id, updates, repeatDates }: { id: string; updates: Partial<Task>; repeatDates: string[] }) =>
      apiClient.updateTask(id, { ...mapFrontendTaskUpdateToBackend(updates), repeatDates }),
    onSuccess: (res, { repeatDates }) => {
      toast.success(repeatedMessage(res.data!.task.title, repeatDates));
      queryClient.invalidateQueries({ queryKey: queryKeys.schedules }); // blocks of removed ones lose their task link
      return refetch();
    },
  });

  const remove = useMutation({
    meta: { action: 'delete the task' },
    mutationFn: ({ id, scope }: { id: string; scope?: SeriesScope }) => apiClient.deleteTask(id, scope),
    onSuccess: (_res, { id, scope }) => {
      queryClient.setQueryData<Task[]>(queryKeys.tasks, old => old?.filter(t => t.id !== id));
      queryClient.invalidateQueries({ queryKey: queryKeys.schedules }); // blocks lose their task link
      if (scope === 'upcoming') return refetch();
    },
  });

  return { create, createRepeating, update, repeat, remove };
}
