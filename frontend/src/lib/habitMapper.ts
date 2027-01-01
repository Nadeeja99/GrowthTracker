import { Habit, HabitCompletion } from '@/types';
import { BackendHabitWithCompletions } from '@/lib/api';
import { toDateKey } from '@/lib/dates';
import { computeStreak } from '@/lib/habitSchedule';

export function mapBackendHabitToFrontend(backendHabit: BackendHabitWithCompletions): Habit {
  const today = toDateKey();
  const completions: HabitCompletion[] = (backendHabit.completions || []).map(c => ({
    id: c.id,
    date: c.date,
    count: c.count,
    notes: c.notes,
    habitId: c.habitId,
  }));
  const completedToday = completions.some(c => c.date.split('T')[0] === today);
  const schedule = {
    frequency: backendHabit.frequency.toLowerCase() as Habit['frequency'],
    targetCount: backendHabit.targetCount,
    daysOfWeek: backendHabit.daysOfWeek ?? [],
  };
  return {
    ...schedule,
    id: backendHabit.id,
    name: backendHabit.name,
    description: backendHabit.description,
    goalId: backendHabit.goalId ?? undefined,
    createdAt: backendHabit.createdAt,
    completions,
    streak: computeStreak(schedule, completions),
    completedToday,
    totalCompletions: backendHabit._count?.completions ?? completions.length,
  };
}
