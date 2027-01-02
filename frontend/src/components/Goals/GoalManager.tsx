'use client';

import React, { useState } from 'react';
import { Plus, Edit2, Trash2, Target, Flame, Clock, TrendingUp } from 'lucide-react';
import { Goal, GoalInput, Habit, Task } from '@/types';
import { getProgressPercentage, getCategoryBadgeColor } from '@/lib/utils';
import { cn } from '@/lib/utils';
import { MobileDrawer } from '@/components/ui/MobileDrawer';
import { MilestoneList } from './MilestoneList';
import { GoalHabits } from './GoalHabits';
import { GoalWeek } from './GoalWeek';
import { submitOnModEnter } from '@/lib/forms';
import { useConfirm } from '@/components/ui/ConfirmDialog';

interface GoalManagerProps {
  goals: Goal[];
  habits: Habit[];
  tasks: Task[];
  onCreateGoal: (goal: GoalInput) => Promise<void>;
  onUpdateGoal: (goalId: string, updates: Partial<GoalInput>) => Promise<void>;
  onDeleteGoal: (goalId: string) => Promise<void>;
  onAddMilestone: (goalId: string, title: string, targetDate?: string) => Promise<void>;
  onToggleMilestone: (milestoneId: string, completed: boolean) => Promise<void>;
  onDeleteMilestone: (milestoneId: string) => Promise<void>;
  isMobile: boolean;
  isLoading?: boolean;
}

export function GoalManager({
  goals, habits, tasks, onCreateGoal, onUpdateGoal, onDeleteGoal, onAddMilestone, onToggleMilestone, onDeleteMilestone, isMobile, isLoading = false,
}: GoalManagerProps) {
  const confirm = useConfirm();
  const [isCreating, setIsCreating] = useState(false);
  const [editingGoal, setEditingGoal] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const emptyForm: GoalInput = {
    name: '',
    description: '',
    targetDate: '',
    color: '#3B82F6',
    category: 'medium',
    targetHoursWeekly: 10,
    targetHoursDaily: 1.5,
  };
  const [formData, setFormData] = useState<GoalInput>(emptyForm);

  const predefinedColors = [
    '#3B82F6', // Blue
    '#10B981', // Emerald
    '#8B5CF6', // Purple
    '#F97316', // Orange
    '#EF4444', // Red
    '#06B6D4', // Cyan
    '#84CC16', // Lime
    '#F59E0B', // Amber
    '#EC4899', // Pink
    '#6366F1'  // Indigo
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      if (editingGoal) {
        await onUpdateGoal(editingGoal, formData);
        setEditingGoal(null);
      } else {
        await onCreateGoal(formData);
      }
      setIsCreating(false);
      resetForm();
    } catch (error) {
      // Error is already handled in the parent component
      console.error('Error saving goal:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEdit = (goal: Goal) => {
    setFormData({
      name: goal.name,
      description: goal.description ?? '',
      targetDate: goal.targetDate ?? '',
      color: goal.color,
      category: goal.category,
      targetHoursWeekly: goal.targetHoursWeekly,
      targetHoursDaily: goal.targetHoursDaily,
    });
    setEditingGoal(goal.id);
    setIsCreating(true);
  };

  const resetForm = () => setFormData(emptyForm);

  const handleCancel = () => {
    setIsCreating(false);
    setEditingGoal(null);
    resetForm();
  };

  const handleDelete = async (goalId: string) => {
    const goal = goals.find(g => g.id === goalId);
    if (await confirm({
      title: `Delete "${goal?.name ?? 'this goal'}"?`,
      message: 'Its milestones are deleted. Linked tasks, habits and time blocks are kept, just unlinked.',
    })) {
      try {
        await onDeleteGoal(goalId);
      } catch (error) {
        // Error is already handled in the parent component
        console.error('Error deleting goal:', error);
      }
    }
  };

  const GoalForm = (
    <form onKeyDown={submitOnModEnter} onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Goal Name
          </label>
          <input aria-label="Goal name" autoFocus
            type="text"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
            placeholder="e.g., Programming & Development"
            required
          />
        </div>

        <div>
          <label htmlFor="goal-description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Why it matters <span className="font-normal text-gray-500 dark:text-gray-400">(optional)</span>
          </label>
          <textarea
            id="goal-description"
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white resize-none"
            rows={2}
            maxLength={2000}
            placeholder="What will reaching this goal change for you?"
          />
        </div>

        <div>
          <label htmlFor="goal-target-date" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Target date <span className="font-normal text-gray-500 dark:text-gray-400">(optional)</span>
          </label>
          <input
            id="goal-target-date"
            type="date"
            value={formData.targetDate}
            onChange={(e) => setFormData({ ...formData, targetDate: e.target.value })}
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Category
            </label>
            <select aria-label="Category"
              value={formData.category}
              onChange={(e) => setFormData({ ...formData, category: e.target.value as Goal['category'] })}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
            >
              <option value="high">High Priority</option>
              <option value="medium">Medium Priority</option>
              <option value="low">Low Priority</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Weekly Target (hours)
            </label>
            <input aria-label="Weekly target in hours"
              type="number"
              value={formData.targetHoursWeekly}
              onChange={(e) => setFormData({ ...formData, targetHoursWeekly: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              min="0.5"
              step="0.5"
              required
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Daily Target (hours)
          </label>
          <input aria-label="Daily target in hours"
            type="number"
            value={formData.targetHoursDaily}
            onChange={(e) => setFormData({ ...formData, targetHoursDaily: Number(e.target.value) })}
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
            min="0.1"
            step="0.1"
            required
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Color
          </label>
          <div className="flex flex-wrap gap-2">
            {predefinedColors.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setFormData({ ...formData, color })}
                className={cn(
                  'w-8 h-8 rounded-full border-2 transition-all',
                  formData.color === color 
                    ? 'border-gray-900 dark:border-white scale-110' 
                    : 'border-gray-300 dark:border-gray-600 hover:scale-105'
                )}
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="flex space-x-3 pt-4">
        <button
          type="submit"
          disabled={isSubmitting}
          className="flex-1 px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-blue-400 disabled:cursor-not-allowed transition-colors"
        >
          {isSubmitting ? 'Saving...' : (editingGoal ? 'Update Goal' : 'Create Goal')}
        </button>
        <button
          type="button"
          onClick={handleCancel}
          className="px-6 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
        >
          Cancel
        </button>
      </div>
    </form>
  );

  return (
    <div className={cn('space-y-4 md:space-y-6', isMobile && 'pb-20')}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <Target className="w-6 h-6 text-blue-600 dark:text-blue-400" />
          <h1 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white">Goals</h1>
        </div>
        <button
          onClick={() => setIsCreating(true)}
          className="flex items-center space-x-2 px-3 md:px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm md:text-base"
        >
          <Plus className="w-4 h-4" />
          <span>Add Goal</span>
        </button>
      </div>

      {/* Desktop Create/Edit Form */}
      {!isMobile && isCreating && (
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            {editingGoal ? 'Edit Goal' : 'Create New Goal'}
          </h2>
          {GoalForm}
        </div>
      )}

      {/* Mobile Drawer Form */}
      {isMobile && (
        <MobileDrawer
          isOpen={isCreating}
          onClose={handleCancel}
          title={editingGoal ? 'Edit Goal' : 'Create New Goal'}
          position="bottom"
        >
          {GoalForm}
        </MobileDrawer>
      )}

      {/* Loading State */}
      {isLoading && (
        <div className="text-center py-12">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-500 dark:text-gray-400">Loading goals...</p>
        </div>
      )}

      {/* Goals List */}
      {!isLoading && (
        <div className={cn(
          'grid gap-4 md:gap-6',
          isMobile 
            ? 'grid-cols-1' 
            : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
        )}>
          {goals.map((goal) => {
          const progressPercentage = getProgressPercentage(goal.currentWeeklyHours, goal.targetHoursWeekly);
          
          return (
            <div
              key={goal.id}
              className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-4 md:p-6 hover:shadow-md transition-all duration-200"
            >
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center space-x-3 flex-1 min-w-0">
                  <div
                    className="w-4 h-4 rounded-full flex-shrink-0"
                    style={{ backgroundColor: goal.color }}
                  />
                  <h2 className={cn(
                    'font-semibold text-gray-900 dark:text-white truncate',
                    isMobile ? 'text-base' : 'text-base'
                  )}>
                    {goal.name}
                  </h2>
                </div>
                <div className="flex items-center space-x-1 flex-shrink-0">
                  <button aria-label={`Edit ${goal.name}`}
                    onClick={() => handleEdit(goal)}
                    className="p-2 text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button aria-label={`Delete ${goal.name}`}
                    onClick={() => handleDelete(goal.id)}
                    className="p-2 text-gray-500 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {goal.description && (
                <p className="-mt-2 mb-4 text-sm text-gray-500 dark:text-gray-400 line-clamp-2">{goal.description}</p>
              )}

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className={cn(
                    'px-2 py-1 rounded font-medium',
                    getCategoryBadgeColor(goal.category),
                    isMobile ? 'text-xs' : 'text-xs'
                  )}>
                    {goal.category.toUpperCase()}
                  </span>
                  <div className={cn('flex items-center space-x-1', goal.streakDays > 0 ? 'text-orange-700 dark:text-orange-400' : 'text-gray-500 dark:text-gray-400')}>
                    <Flame className="w-4 h-4" />
                    <span className={cn('font-medium', isMobile ? 'text-sm' : 'text-sm')}>
                      {goal.streakDays} days
                    </span>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-2">
                    <span className={cn(
                      'font-medium text-gray-700 dark:text-gray-300',
                      isMobile ? 'text-sm' : 'text-sm'
                    )}>
                      Weekly Progress
                    </span>
                    <span className={cn(
                      'font-bold text-gray-900 dark:text-white',
                      isMobile ? 'text-sm' : 'text-sm'
                    )}>
                      {goal.currentWeeklyHours.toFixed(1)}h / {goal.targetHoursWeekly}h
                    </span>
                  </div>
                  <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-3">
                    <div
                      className="bg-blue-500 h-3 rounded-full transition-all duration-500"
                      style={{ width: `${progressPercentage}%` }}
                    />
                  </div>
                </div>

                <div className={cn(
                  'flex items-center justify-between text-gray-500 dark:text-gray-400',
                  isMobile ? 'text-sm' : 'text-sm'
                )}>
                  <div className="flex items-center space-x-1">
                    <Clock className="w-4 h-4" />
                    <span>{goal.targetHoursDaily}h/day</span>
                  </div>
                  <div className="flex items-center space-x-1">
                    <TrendingUp className="w-4 h-4" />
                    <span>{Math.round(progressPercentage)}%</span>
                  </div>
                </div>

                <GoalWeek goalId={goal.id} tasks={tasks} habits={habits} />

                <GoalHabits habits={habits.filter(h => h.goalId === goal.id)} />

                <MilestoneList
                  goalId={goal.id}
                  goalTitle={goal.name}
                  milestones={goal.milestones}
                  onAdd={(title, targetDate) => onAddMilestone(goal.id, title, targetDate)}
                  onToggle={onToggleMilestone}
                  onDelete={onDeleteMilestone}
                />
              </div>
            </div>
          );
        })}
        </div>
      )}

      {!isLoading && goals.length === 0 && !isCreating && (
        <div className="text-center py-12">
          <Target className="w-16 h-16 mx-auto mb-4 text-gray-300 dark:text-gray-600" />
          <h2 className={cn(
            'font-medium text-gray-900 dark:text-white mb-2',
            isMobile ? 'text-base' : 'text-lg'
          )}>
            No goals yet
          </h2>
          <p className={cn(
            'text-gray-500 dark:text-gray-400 mb-6',
            isMobile ? 'text-sm' : 'text-base'
          )}>
            Start by creating your first personal development goal
          </p>
          <button
            onClick={() => setIsCreating(true)}
            className="px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            Create Your First Goal
          </button>
        </div>
      )}
    </div>
  );
}