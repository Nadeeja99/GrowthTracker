'use client';

import React, { useState } from 'react';
import { X, Save, CheckSquare, Square, Plus, Trash2, Flag, Repeat } from 'lucide-react';
import { Task, Goal, SubTask } from '@/types';
import { cn } from '@/lib/utils';
import { submitOnModEnter } from '@/lib/forms';
import { addDaysToKey, parseDateKey, toDateKey } from '@/lib/dates';
import { MAX_REPEATS, repeatDates, shortDate } from '@/lib/series';
import { useDialog } from '@/hooks/useDialog';
import { RepeatsNote } from '@/components/ui/RepeatsNote';
import { WeekdayPicker } from '@/components/ui/WeekdayPicker';
import { EstimateSuggestion } from './EstimateSuggestion';

const PRIORITY_TO_API = { low: 'LOW', medium: 'MEDIUM', high: 'HIGH' } as const;

/** Whole minutes, 1 to 1440; null for empty; 'invalid' for anything else. */
export function parseEstimate(text: string): number | null | 'invalid' {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return 'invalid';
  const minutes = Number(trimmed);
  return minutes >= 1 && minutes <= 1440 ? minutes : 'invalid';
}

interface TaskFormProps {
  goals: Goal[];
  task?: Task | null;
  /** For a repeating task: how many come after it. */
  upcoming?: number;
  /** With due dates, the new task repeats: one for each. */
  onSubmit: (task: Omit<Task, 'id' | 'createdAt'>, dueDates?: string[]) => void;
  onCancel: () => void;
  isMobile: boolean;
}

export function TaskForm({
  goals,
  task,
  upcoming,
  onSubmit,
  onCancel,
  isMobile
}: TaskFormProps) {
  const dialogRef = useDialog<HTMLDivElement>(onCancel);
  // The form mounts fresh each time it opens, so `task` only seeds initial state.
  const [formData, setFormData] = useState(() => ({
    goalId: task ? task.goalId || '' : goals[0]?.id ?? '',
    title: task?.title ?? '',
    description: task?.description ?? '',
    priority: task?.priority ?? ('medium' as Task['priority']),
    status: task?.status ?? ('todo' as Task['status']),
    dueDate: task?.dueDate ?? '',
    tags: task ? [...task.tags] : ([] as string[]),
    subtasks: task ? task.subtasks.map(st => ({ ...st })) : ([] as SubTask[]),
  }));

  const [estimate, setEstimate] = useState(() => (task?.estimatedTime ? String(task.estimatedTime) : ''));
  const minutes = parseEstimate(estimate);

  // Repeating (new tasks only): which weekdays, and until when. Until they're
  // chosen, they follow the start date: that weekday, for four weeks.
  const [repeats, setRepeats] = useState(false);
  const [chosenDays, setChosenDays] = useState<number[] | null>(null);
  const [chosenUntil, setChosenUntil] = useState<string | null>(null);
  const start = formData.dueDate;
  const days = chosenDays ?? (start ? [parseDateKey(start).getDay()] : []);
  const until = chosenUntil ?? (start ? addDaysToKey(start, 27) : '');
  const dueDates = repeats ? repeatDates(start, until, days) : [];

  const toggleRepeats = () => {
    if (!repeats && !start) setFormData(prev => ({ ...prev, dueDate: toDateKey() }));
    setRepeats(!repeats);
    setErrors(prev => ({ ...prev, repeat: '' }));
  };

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [newTag, setNewTag] = useState('');
  const [newSubTask, setNewSubTask] = useState('');

  const validateForm = () => {
    const newErrors: Record<string, string> = {};

    if (!formData.goalId) {
      newErrors.goalId = 'Please select a goal';
    }
    if (!formData.title.trim()) {
      newErrors.title = 'Please enter a task title';
    }
    if (minutes === 'invalid') {
      newErrors.estimate = 'Enter whole minutes, from 1 to 1440';
    }
    if (repeats) {
      if (!start || !until) newErrors.repeat = 'Choose a start and an end date';
      else if (until < start) newErrors.repeat = 'The end date must be after the start';
      else if (!days.length) newErrors.repeat = 'Choose at least one day';
      else if (!dueDates.length) newErrors.repeat = 'None of those days fall between the two dates';
      else if (dueDates.length > MAX_REPEATS.tasks) newErrors.repeat = `That’s ${dueDates.length} tasks. Choose fewer days or an earlier end date, for ${MAX_REPEATS.tasks} at most.`;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (validateForm()) {
      // Subtasks keep their own ids (new ones have none), so removing or
      // reordering items never reassigns an id to a different subtask.
      // An emptied estimate on an existing task is cleared (null); otherwise left out.
      const estimatedTime = typeof minutes === 'number' ? minutes : task?.estimatedTime ? null : undefined;
      if (repeats) onSubmit({ ...formData, status: 'todo', estimatedTime }, dueDates);
      else onSubmit({ ...formData, estimatedTime });
    }
  };

  const handleInputChange = (field: string, value: string | string[]) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: '' }));
    }
  };

  const addTag = () => {
    if (newTag.trim() && !formData.tags.includes(newTag.trim())) {
      setFormData(prev => ({
        ...prev,
        tags: [...prev.tags, newTag.trim()]
      }));
      setNewTag('');
    }
  };

  const removeTag = (tagToRemove: string) => {
    setFormData(prev => ({
      ...prev,
      tags: prev.tags.filter(tag => tag !== tagToRemove)
    }));
  };

  const addSubTask = () => {
    if (newSubTask.trim()) {
      setFormData(prev => ({
        ...prev,
        subtasks: [...prev.subtasks, { title: newSubTask.trim(), completed: false }]
      }));
      setNewSubTask('');
    }
  };

  const removeSubTask = (index: number) => {
    setFormData(prev => ({
      ...prev,
      subtasks: prev.subtasks.filter((_, i) => i !== index)
    }));
  };

  const updateSubTask = (index: number, field: string, value: string | boolean) => {
    setFormData(prev => ({
      ...prev,
      subtasks: prev.subtasks.map((st, i) => 
        i === index ? { ...st, [field]: value } : st
      )
    }));
  };

  const getPriorityColor = (priority: Task['priority']) => {
    switch (priority) {
      case 'high':
        return 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300';
      case 'medium':
        return 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/50 dark:text-yellow-300';
      case 'low':
        return 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-300';
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="task-form-title" className={cn(
        'bg-white dark:bg-gray-800 rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto',
        isMobile && 'max-w-full mx-4'
      )}>
        <div className="p-6">
          {/* Header */}
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center space-x-3">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                <CheckSquare className="w-4 h-4" />
              </div>
              <div>
                <h2 id="task-form-title" className="text-xl font-semibold text-gray-900 dark:text-white">
                  {task ? 'Edit Task' : 'Create Task'}
                </h2>
                {task?.seriesId && <RepeatsNote upcoming={upcoming} />}
              </div>
            </div>
            <button aria-label="Close"
              onClick={onCancel}
              className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Form */}
          <form onKeyDown={submitOnModEnter} onSubmit={handleSubmit} className="space-y-6">
            {/* Basic Info */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Goal Area
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {goals.map((goal) => (
                    <button
                      key={goal.id}
                      type="button"
                      onClick={() => handleInputChange('goalId', goal.id)}
                      className={cn(
                        'p-3 rounded-lg border-2 transition-all duration-200 text-left',
                        formData.goalId === goal.id
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20'
                          : 'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500'
                      )}
                    >
                      <div className="flex items-center space-x-2">
                        <div 
                          className="w-3 h-3 rounded-full flex-shrink-0"
                          style={{ backgroundColor: goal.color }}
                        />
                        <span className="text-sm font-medium text-gray-900 dark:text-white">
                          {goal.name}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
                {errors.goalId && (
                  <p className="text-red-600 dark:text-red-400 text-sm mt-1">{errors.goalId}</p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Priority
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['low', 'medium', 'high'] as const).map((priority) => (
                    <button
                      key={priority}
                      type="button"
                      onClick={() => handleInputChange('priority', priority)}
                      className={cn(
                        'p-3 rounded-lg border-2 transition-all duration-200 text-center',
                        formData.priority === priority
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20'
                          : 'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500'
                      )}
                    >
                      <span className={cn(
                        'text-sm font-medium',
                        getPriorityColor(priority)
                      )}>
                        {priority.charAt(0).toUpperCase() + priority.slice(1)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Title and Description */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Task Title
              </label>
              <input aria-label="Task title" autoFocus
                type="text"
                value={formData.title}
                onChange={(e) => handleInputChange('title', e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="Enter task title"
              />
              {errors.title && (
                <p className="text-red-600 dark:text-red-400 text-sm mt-1">{errors.title}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Description (Optional)
              </label>
              <textarea aria-label="Description"
                value={formData.description}
                onChange={(e) => handleInputChange('description', e.target.value)}
                rows={3}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="Add task description..."
              />
            </div>

            {/* Due Date and Status; for a repeating task, when it starts and ends */}
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    {repeats ? 'Starts' : 'Due Date (Optional)'}
                  </label>
                  <input aria-label={repeats ? 'Starts' : 'Due date'}
                    type="date"
                    value={formData.dueDate}
                    onChange={(e) => { handleInputChange('dueDate', e.target.value); setErrors(prev => ({ ...prev, repeat: '' })); }}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>

                {repeats ? (
                  <div>
                    <label htmlFor="task-until" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Repeat Until
                    </label>
                    <input
                      id="task-until"
                      type="date"
                      value={until}
                      min={start}
                      onChange={(e) => { setChosenUntil(e.target.value); setErrors(prev => ({ ...prev, repeat: '' })); }}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Status
                    </label>
                    <select aria-label="Status"
                      value={formData.status}
                      onChange={(e) => handleInputChange('status', e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    >
                      <option value="todo">To Do</option>
                      <option value="in-progress">In Progress</option>
                      <option value="completed">Completed</option>
                    </select>
                  </div>
                )}
              </div>

              {!task && (
                <div className={cn('rounded-lg border p-3', repeats ? 'border-blue-200 dark:border-blue-700 space-y-4' : 'border-gray-200 dark:border-gray-600')}>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={repeats}
                      onChange={toggleRepeats}
                      className="w-4 h-4 rounded border-gray-300 dark:border-gray-600 text-blue-600 focus:ring-2 focus:ring-blue-500"
                    />
                    <span className="flex items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-gray-300">
                      <Repeat className="w-4 h-4" aria-hidden="true" />
                      Repeat this task
                    </span>
                  </label>
                  {repeats && (
                    <>
                      <WeekdayPicker
                        value={days}
                        onChange={next => { setChosenDays(next); setErrors(prev => ({ ...prev, repeat: '' })); }}
                        error={errors.repeat}
                      />
                      {!errors.repeat && dueDates.length > 0 && (
                        <p aria-live="polite" className="text-sm text-gray-600 dark:text-gray-300">
                          <strong className="font-semibold text-gray-900 dark:text-white">{dueDates.length} {dueDates.length === 1 ? 'task' : 'tasks'}</strong>
                          {dueDates.length === 1
                            ? `, due ${shortDate(dueDates[0])}.`
                            : `, from ${shortDate(dueDates[0])} to ${shortDate(dueDates[dueDates.length - 1])}. Each has its own due date and is ticked off separately.`}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Estimate, with what the person's own timed tasks suggest */}
            <div>
              <label htmlFor="task-estimate" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Estimate in minutes (Optional)
              </label>
              <input
                id="task-estimate"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={estimate}
                onChange={(e) => {
                  setEstimate(e.target.value);
                  if (errors.estimate) setErrors(prev => ({ ...prev, estimate: '' }));
                }}
                aria-invalid={Boolean(errors.estimate)}
                aria-describedby={errors.estimate ? 'task-estimate-error' : undefined}
                placeholder="e.g. 45"
                className="w-full md:w-48 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
              {errors.estimate && (
                <p id="task-estimate-error" className="text-red-600 dark:text-red-400 text-sm mt-1">{errors.estimate}</p>
              )}
              {formData.status !== 'completed' && (
                <EstimateSuggestion
                  params={typeof minutes === 'number' ? {
                    minutes,
                    priority: PRIORITY_TO_API[formData.priority],
                    subtasks: formData.subtasks.length,
                    hasDueDate: Boolean(formData.dueDate),
                    goalId: formData.goalId || undefined,
                    excludeTaskId: task?.id,
                  } : null}
                  onUse={value => setEstimate(String(value))}
                />
              )}
            </div>

            {/* Tags */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Tags
              </label>
              <div className="space-y-3">
                {/* Add Tag Input */}
                <div className="flex space-x-2">
                  <input aria-label="New tag"
                    type="text"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && (e.preventDefault(), addTag())}
                    placeholder="Add a tag..."
                    className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                  <button aria-label="Add tag"
                    type="button"
                    onClick={addTag}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {/* Tags Display */}
                {formData.tags.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {formData.tags.map((tag, index) => (
                      <span
                        key={index}
                        className="inline-flex items-center space-x-1 px-3 py-1 bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 rounded-full text-sm"
                      >
                        <Flag className="w-3 h-3" />
                        <span>{tag}</span>
                        <button aria-label={`Remove tag ${tag}`}
                          type="button"
                          onClick={() => removeTag(tag)}
                          className="ml-1 text-emerald-600 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-200"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Sub-tasks */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Sub-tasks
              </label>
              <div className="space-y-3">
                {/* Add Sub-task Input */}
                <div className="flex space-x-2">
                  <input aria-label="New subtask"
                    type="text"
                    value={newSubTask}
                    onChange={(e) => setNewSubTask(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && (e.preventDefault(), addSubTask())}
                    placeholder="Add a sub-task..."
                    className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                  <button aria-label="Add subtask"
                    type="button"
                    onClick={addSubTask}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {/* Sub-tasks List */}
                {formData.subtasks.length > 0 && (
                  <div className="space-y-2">
                    {formData.subtasks.map((subTask, index) => (
                      <div key={index} className="flex items-center space-x-3 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg border border-gray-200 dark:border-gray-600">
                        <button aria-label={subTask.completed ? `Mark "${subTask.title}" as not done` : `Mark "${subTask.title}" as done`} aria-pressed={subTask.completed}
                          type="button"
                          onClick={() => updateSubTask(index, 'completed', !subTask.completed)}
                          className="flex-shrink-0"
                        >
                          {subTask.completed ? (
                            <CheckSquare className="w-4 h-4 text-emerald-500" />
                          ) : (
                            <Square className="w-4 h-4 text-gray-500 dark:text-gray-400 hover:text-gray-600 dark:hover:text-gray-300" />
                          )}
                        </button>
                        <input aria-label={`Subtask ${index + 1}`}
                          type="text"
                          value={subTask.title}
                          onChange={(e) => updateSubTask(index, 'title', e.target.value)}
                          className="flex-1 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-600 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        />
                        <button aria-label={`Remove subtask ${subTask.title}`}
                          type="button"
                          onClick={() => removeSubTask(index)}
                          className="p-1 text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 rounded transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end space-x-3 pt-4 border-t border-gray-200 dark:border-gray-700">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors flex items-center space-x-2"
              >
                <Save className="w-4 h-4" />
                <span>{task ? 'Update Task' : dueDates.length > 1 ? `Create ${dueDates.length} Tasks` : 'Create Task'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
