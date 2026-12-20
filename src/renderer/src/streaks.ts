import { isTaskScheduledForDate } from './taskInput';

export function localDay(d: Date) {
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
}

export function shiftedDay(date: Date, offset: number) {
  return localDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset));
}

export function createdDay(task: OrbitTask) {
  const date = new Date(task.createdAt);
  return Number.isNaN(date.getTime()) ? '' : localDay(date);
}

export function snapshot(data: Pick<OrbitData,'tasks'|'completions'>, day: string): OrbitDailyHistory {
  const taskIds = [...new Set(data.tasks.filter(task => task.listId === 'daily' &&
    createdDay(task) <= day && isTaskScheduledForDate(task, day)).map(task => task.id))];
  const totalTasks = taskIds.length;
  const completedTasks = taskIds.filter(id => data.completions[day]?.[id] === true).length;
  return {taskIds, totalTasks, completedTasks, percentage: totalTasks ? Math.round(100 * completedTasks / totalTasks) : 0};
}

export function complete(day?: OrbitDailyHistory) {
  return !!day && day.totalTasks > 0 && day.totalTasks === day.completedTasks;
}

// Keep historical counts independent of changes to the current task list.
export function rollDay(data: OrbitData, now: Date) {
  const today = localDay(now);
  const cutoff = shiftedDay(now, -9);
  data.history[today] = snapshot(data, today);
  const ids = new Set(data.tasks.filter(task => task.listId === 'daily').map(task => task.id));
  for (const item of data.trash ?? []) {
    if (item.list) continue;
    for (const task of item.tasks) if (task.listId === 'daily') ids.add(task.id);
    for (const date of Object.keys(item.completions)) if (date < cutoff) delete item.completions[date];
  }
  for (const [date,day] of Object.entries(data.history)) {
    if (date >= cutoff) continue;
    for (const id of day.taskIds ?? []) ids.add(id);
    delete day.taskIds;
  }
  for (const [date, entries] of Object.entries(data.completions)) {
    if (date >= cutoff) continue;
    for (const id of Object.keys(entries)) if (ids.has(id)) delete entries[id];
    if (!Object.keys(entries).length) delete data.completions[date];
  }
}

export function overallStreak(history: OrbitData['history'], now: Date) {
  const today = localDay(now);
  const yesterday = shiftedDay(now,-1);
  let current = 0, max = 0, last = '';
  for (const key of Object.keys(history).sort()) {
    if (key > today || !complete(history[key])) continue;
    const [y,m,d] = key.split('-').map(Number);
    current = localDay(new Date(y,m-1,d-1)) === last ? current + 1 : 1;
    max = Math.max(max,current);
    last = key;
  }
  return {current: last === today || last === yesterday ? current : 0, max};
}

export function taskStreak(task: OrbitTask, data: OrbitData, now: Date) {
  const start = createdDay(task);
  let current = 0, max = 0;
  for(let offset = -9; offset <= 0; offset++) {
    const key = shiftedDay(now, offset);
    if (key < start) continue;
    const scheduled = data.history[key]?.taskIds?.includes(task.id) ?? isTaskScheduledForDate(task,key);
    if (!scheduled) continue;
    if (data.completions[key]?.[task.id]) {
      current++;
      max = Math.max(max,current);
    } else if (offset < 0) current = 0;
  }
  return {current,max};
}
