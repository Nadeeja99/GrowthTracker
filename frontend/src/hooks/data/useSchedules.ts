'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ScheduleActivity } from '@/types';
import { apiClient, BackendSchedule } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import {
  mapBackendScheduleToFrontend,
  mapFrontendActivityToBackend,
  mapFrontendActivityUpdateToBackend,
} from '@/lib/scheduleMapper';
import { withPendingBlocks } from '@/lib/checkIns';
import { toast } from '@/lib/toast';
import { repeatedMessage, type SeriesScope } from '@/lib/series';

export type ActivityInput = Omit<ScheduleActivity, 'id' | 'taskTitle'>;

export function useSchedules() {
  return useQuery({
    queryKey: queryKeys.schedules,
    queryFn: async () => withPendingBlocks((await apiClient.getSchedules()).data!.schedules.map(mapBackendScheduleToFrontend)),
  });
}

export function useScheduleMutations() {
  const queryClient = useQueryClient();

  // Any change to blocks can change their risk (a crowded day, a new miss).
  const refreshRisks = () => queryClient.invalidateQueries({ queryKey: queryKeys.skipRisk });

  const putActivity = (backendSchedule: BackendSchedule) => {
    refreshRisks();
    const activity = mapBackendScheduleToFrontend(backendSchedule);
    queryClient.setQueryData<ScheduleActivity[]>(queryKeys.schedules, old =>
      old?.some(a => a.id === activity.id)
        ? old.map(a => (a.id === activity.id ? activity : a))
        : [...(old ?? []), activity]
    );
  };

  const create = useMutation({
    meta: { action: 'add the time block' },
    mutationFn: (activity: ActivityInput) => apiClient.createSchedule(mapFrontendActivityToBackend(activity)),
    onSuccess: res => putActivity(res.data!.schedule),
  });

  const refetch = () => queryClient.invalidateQueries({ queryKey: queryKeys.schedules });

  // Recurring schedules: one request for all blocks, then refetch.
  const createMany = useMutation({
    meta: { action: 'create the recurring blocks' },
    mutationFn: (activities: ActivityInput[]) => apiClient.createSchedulesBulk(activities.map(mapFrontendActivityToBackend), { repeating: true }),
    onSuccess: () => {
      refreshRisks();
      return refetch();
    },
  });

  const update = useMutation({
    meta: { action: 'save the time block' },
    mutationFn: ({ id, updates, scope }: { id: string; updates: Partial<ScheduleActivity>; scope?: SeriesScope }) => {
      const current = queryClient.getQueryData<ScheduleActivity[]>(queryKeys.schedules)?.find(a => a.id === id);
      return apiClient.updateSchedule(id, mapFrontendActivityUpdateToBackend(updates, current?.date), scope);
    },
    onSuccess: (res, { scope }) => {
      putActivity(res.data!.schedule);
      if (scope === 'upcoming') return refetch();
    },
  });

  // Saves a block and sets the days it repeats on from now on.
  const repeat = useMutation({
    meta: { action: 'save the recurring blocks' },
    mutationFn: ({ id, updates, repeatDates }: { id: string; updates: Partial<ScheduleActivity>; repeatDates: string[] }) => {
      const current = queryClient.getQueryData<ScheduleActivity[]>(queryKeys.schedules)?.find(a => a.id === id);
      const { timeZone: timezone } = Intl.DateTimeFormat().resolvedOptions();
      return apiClient.updateSchedule(id, { ...mapFrontendActivityUpdateToBackend(updates, current?.date), repeatDates, timezone });
    },
    onSuccess: (res, { repeatDates }) => {
      toast.success(repeatedMessage(res.data!.schedule.title, repeatDates));
      refreshRisks();
      return refetch();
    },
  });

  const remove = useMutation({
    meta: { action: 'delete the time block' },
    mutationFn: ({ id, scope }: { id: string; scope?: SeriesScope }) => apiClient.deleteSchedule(id, scope),
    onSuccess: (_res, { id, scope }) => {
      refreshRisks();
      queryClient.setQueryData<ScheduleActivity[]>(queryKeys.schedules, old => old?.filter(a => a.id !== id));
      if (scope === 'upcoming') return refetch();
    },
  });

  return { create, createMany, update, repeat, remove };
}
