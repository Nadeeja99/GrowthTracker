'use client';

import { PlanView } from '@/components/Plan/PlanView';
import { PageError, combineQueries } from '@/components/ui/PageState';
import { PlanSkeleton } from '@/components/ui/Skeleton';
import { useFocus } from '@/contexts/FocusContext';
import { useDeviceDetection } from '@/hooks/useDeviceDetection';
import { useGoalsWithStats } from '@/hooks/data/useGoals';
import { useScheduleMutations, useSchedules } from '@/hooks/data/useSchedules';
import { useCheckIns } from '@/hooks/data/useCheckIns';
import { useTasks } from '@/hooks/data/useTasks';
import { useTaskHandlers } from '@/hooks/useTaskHandlers';

export default function PlanPage() {
  const { isMobile } = useDeviceDetection();
  const { focusOn } = useFocus();
  const goals = useGoalsWithStats();
  const tasks = useTasks();
  const schedules = useSchedules();
  const taskHandlers = useTaskHandlers();
  const s = useScheduleMutations();
  const checkIn = useCheckIns();

  const status = combineQueries(goals, tasks, schedules);
  if (status.isLoading) return <PlanSkeleton />;
  if (status.error) return <PageError error={status.error} onRetry={status.retry} />;

  return (
    <PlanView
      goals={goals.data}
      tasks={tasks.data ?? []}
      activities={schedules.data ?? []}
      {...taskHandlers}
      onCreateActivity={activity => s.create.mutate(activity)}
      onCreateActivities={async list => { await s.createMany.mutateAsync(list); }}
      onUpdateActivity={(id, updates, scope, repeatDates) => (repeatDates ? s.repeat.mutate({ id, updates, repeatDates }) : s.update.mutate({ id, updates, scope }))}
      onDeleteActivity={(id, scope) => s.remove.mutate({ id, scope })}
      onActivityStatusChange={checkIn.block}
      onStartFocus={focusOn}
      isMobile={isMobile}
    />
  );
}
