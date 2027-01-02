export interface Milestone {
  id: string;
  title: string;
  completed: boolean;
  targetDate?: string;
}

export interface Goal {
  id: string;
  name: string;
  description?: string;
  targetDate?: string;
  milestones: Milestone[];
  color: string;
  category: 'high' | 'medium' | 'low';
  targetHoursWeekly: number;
  targetHoursDaily: number;
  currentWeeklyHours: number;
  streakDays: number;
  createdAt: string;
  priority: number;
  status: 'ACTIVE' | 'COMPLETED' | 'PAUSED' | 'CANCELLED';
  progress: number;
}

// Fields the user edits on a goal; the rest are computed or server-managed.
export type GoalInput = Pick<Goal, 'name' | 'description' | 'targetDate' | 'color' | 'category' | 'targetHoursWeekly' | 'targetHoursDaily'>;

export interface FocusSession {
  id: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  plannedSeconds: number;
  completed: boolean;
  goalId?: string;
  taskId?: string;
  scheduleId?: string;
}

export interface ScheduleActivity {
  id: string;
  goalId?: string;
  taskId?: string;
  taskTitle?: string;
  title: string;
  startTime: string;
  endTime: string;
  date: string;
  status: 'pending' | 'completed' | 'in-progress' | 'skipped' | 'rescheduled';
  notes?: string;
  actualTimeSpent?: number;
  /** Shared by the blocks of one repeating set. */
  seriesId?: string;
}

export interface Task {
  id: string;
  goalId?: string;
  title: string;
  description?: string;
  priority: 'high' | 'medium' | 'low';
  /** 'missed' is the user's own choice; missedIds() also finds repeating ones whose day has passed. */
  status: 'todo' | 'in-progress' | 'completed' | 'missed';
  dueDate?: string;
  createdAt: string;
  completedAt?: string;
  subtasks: SubTask[];
  tags: string[];
  /** Minutes. null means the estimate was cleared (sent to the API as null). */
  estimatedTime?: number | null;
  /** Minutes logged with the focus timer. */
  actualTime?: number;
  /** Shared by the tasks of one repeating set. */
  seriesId?: string;
}

export interface SubTask {
  /** Absent until the subtask has been saved. */
  id?: string;
  title: string;
  completed: boolean;
}

export interface DailyRating {
  date: string;
  performance: number;
  energy: number;
  mood: number;
  notes?: string;
}

export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  notifications: boolean;
  workingHours: {
    start: string;
    end: string;
  };
  pomodoroSettings: {
    workDuration: number;
    breakDuration: number;
    longBreakDuration: number;
    cyclesBeforeLongBreak: number;
  };
}

export interface WeeklyStats {
  week: string;
  totalHours: number;
  plannedHours: number;
  completionRate: number;
  goalStats: Array<{
    goalId: string;
    hours: number;
    target: number;
    completionRate: number;
  }>;
}

export interface DeviceInfo {
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  screenWidth: number;
  screenHeight: number;
}

export interface HabitCompletion {
  id: string;
  date: string;
  count: number;
  notes?: string;
  habitId: string;
}

// Fields the user edits on a habit. A null goal unlinks it.
export type HabitInput = Pick<Habit, 'name' | 'description' | 'frequency' | 'targetCount' | 'daysOfWeek'> & { goalId: string | null };

export interface Habit {
  id: string;
  name: string;
  description?: string;
  frequency: 'daily' | 'weekly' | 'monthly';
  targetCount: number;
  /** Weekdays a daily habit is planned for (0 = Sunday); empty means every day. */
  daysOfWeek: number[];
  goalId?: string;
  createdAt: string;
  completions: HabitCompletion[];
  /** In days, or in weeks or months for a weekly or monthly habit. */
  streak: number;
  completedToday: boolean;
  totalCompletions: number;
}

