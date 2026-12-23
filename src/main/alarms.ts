import {isTaskScheduledForDate} from '../renderer/src/taskInput';

export type DueAlarm = AlarmNotice & { id:string; slot:string };

export function dueAlarms(data:OrbitData, date:string, clock:string):DueAlarm[] {
  const slot = date+'T'+clock;
  return data.tasks.filter(task => task.alarm && (task.startTime || task.time || task.endTime) === clock &&
    task.lastAlarm !== slot && !data.completions[date]?.[task.id] && isTaskScheduledForDate(task,date)
  ).map(task=>({id:task.id,slot,key:task.id+'@'+slot,title:task.title}));
}

export function stillValid(data:OrbitData, alarm:DueAlarm) {
  const [day,time]=alarm.slot.split('T');
  const task=data.tasks.find(t=>t.id===alarm.id);
  return !!task && task.alarm && (task.startTime || task.time || task.endTime)===time &&
    !data.completions[day]?.[task.id] && isTaskScheduledForDate(task,day);
}
