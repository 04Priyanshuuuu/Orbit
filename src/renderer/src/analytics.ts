import { createdDay, overallStreak, taskStreak } from './streaks';
import { isTaskScheduledForDate } from './taskInput';

const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const addDays = (date: Date, days: number) => {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
};

const parseDateKey = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
};

export type PeriodProgress = {
  completed: number;
  total: number;
  percent: number;
};

export type TaskStreak = {
  taskId: string;
  title: string;
  days: number;
  maxDays: number;
};

export type ProductivityAnalytics = {
  daily: PeriodProgress;
  weekly: PeriodProgress;
  monthly: PeriodProgress;
  activeStreaks: TaskStreak[];
  myDayCurrentStreak: number;
  myDayMaxStreak: number;
};

function getScheduledTasksForList(tasks: OrbitTask[], key: string, listId: string | null): OrbitTask[] {
  const createdCutoff = key;
  const filtered = tasks.filter(task => {
    if (listId !== null && task.listId !== listId) return false;
    const createdKey = createdDay(task);
    if (createdKey && createdKey > createdCutoff) return false;
    return isTaskScheduledForDate(task, key);
  });
  return [...new Map(filtered.map(task => [task.id, task])).values()];
}

function calculateDayTotals(data: OrbitData, key: string, listId: string | null): { completed: number; total: number } {
  const record = data.history[key];
  if (record && (listId === 'daily' || listId === null)) {
    const others = listId === null ? getScheduledTasksForList(data.tasks, key, null).filter(t => t.listId !== 'daily') : [];
    return {total: record.totalTasks + others.length,
      completed: record.completedTasks + others.filter(t => data.completions[key]?.[t.id]).length};
  }
  const scheduled = getScheduledTasksForList(data.tasks, key, listId);
  const completed = scheduled.filter(task => data.completions[key]?.[task.id] === true).length;
  return { completed, total: scheduled.length };
}

function summarizeDates(data: OrbitData, dates: Date[], listId: string | null): PeriodProgress {
  let completed = 0;
  let total = 0;
  for (const date of dates) {
    const day = calculateDayTotals(data, dateKey(date), listId);
    completed += day.completed;
    total += day.total;
  }
  return {
    completed,
    total,
    percent: total ? Math.round(completed / total * 100) : 0
  };
}

export function calculateListDayProgress(data: OrbitData, date: Date, listId: string | null): PeriodProgress {
  return summarizeDates(data, [date], listId);
}

export function calculateProductivityAnalytics(
  data: OrbitData,
  now = new Date(),
  listId: string | null = 'daily'
): ProductivityAnalytics {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daily = summarizeDates(data, [today], listId);

  const weekOffset = (today.getDay() + 6) % 7;
  const weekStart = addDays(today, -weekOffset);
  const weekDates = Array.from({ length: weekOffset + 1 }, (_, index) => addDays(weekStart, index));
  const weekly = summarizeDates(data, weekDates, listId);

  const monthDates = Array.from(
    { length: today.getDate() },
    (_, index) => new Date(today.getFullYear(), today.getMonth(), index + 1)
  );
  const monthly = summarizeDates(data, monthDates, listId);

  const activeStreaks = data.tasks
    .filter(task => task.listId === 'daily' && (task.recurrence?.type !== 'once' ||
      (task.recurrence.endDate || task.recurrence.date) >= dateKey(addDays(today, -9))))
    .map(task => {
      const { current, max } = taskStreak(task, data, today);
      return {
        taskId: task.id,
        title: task.title,
        days: current,
        maxDays: max
      };
    })
    .sort((left, right) => right.days - left.days || right.maxDays - left.maxDays || left.title.localeCompare(right.title));

  const myDayStreaks = overallStreak(data.history, today);

  return {
    daily,
    weekly,
    monthly,
    activeStreaks,
    myDayCurrentStreak: myDayStreaks.current,
    myDayMaxStreak: myDayStreaks.max
  };
}

export { parseDateKey };