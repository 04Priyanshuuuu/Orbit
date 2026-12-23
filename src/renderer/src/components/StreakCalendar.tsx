import { useEffect, useState } from 'react';
import { Check, Circle, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {isTaskScheduledForDate} from '../taskInput';
import {taskLabel} from './Schedule';
import { createdDay, complete, localDay, overallStreak } from '../streaks';

export function StreakCalendar({data, close}: {data: OrbitData; close?: () => void}) {
  const now = new Date();
  const [offset, setOffset] = useState(0);
  const [hover,setHover]=useState('');
  const tasks=hover?data.tasks.filter(t=>isTaskScheduledForDate(t,hover) && (t.recurrence?.type==='once'||createdDay(t)<=hover)):[];
  const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const count = new Date(first.getFullYear(), first.getMonth()+1, 0).getDate();
  const today = localDay(now);
  const streak = overallStreak(data.history, now);
  useEffect(() => {
    if (!close) return;
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [close]);
  return <section className="streak-calendar" aria-label="Daily calendar" role="region" onMouseLeave={()=>setHover('')}>
    <header onMouseEnter={()=>setHover('')}>
      <button aria-label="Previous month" onClick={() => setOffset(i => i-1)}><ChevronLeft size={16}/></button>
      <strong aria-live="polite">{first.toLocaleDateString('en',{month:'long',year:'numeric'})}</strong>
      <button aria-label="Next month" onClick={() => setOffset(i => i+1)}><ChevronRight size={16}/></button>
      {close && <button aria-label="Close calendar" onClick={close}><X size={16}/></button>}
    </header>
    <div className="day-grid">
      {['Mo','Tu','We','Th','Fr','Sa','Su'].map(d => <b key={d}>{d}</b>)}
      {Array.from({length: count}, (_,i) => {
        const key = localDay(new Date(first.getFullYear(), first.getMonth(), i+1));
        const record = data.history[key];
        const done = key <= today && complete(record);
        const label = key + ' · ' + (key > today ? 'Upcoming' : record?.totalTasks
          ? record.completedTasks + '/' + record.totalTasks + ' complete' : 'No tasks recorded');
        return <span key={key} aria-label={label} tabIndex={0} onMouseEnter={()=>setHover(key)} onFocus={()=>setHover(key)} onBlur={()=>setHover('')} aria-current={key===today ? 'date' : undefined}
          className={done ? 'met' : key>today ? 'future' : ''}
          style={i===0 ? {gridColumnStart:(first.getDay()+6)%7+1} : undefined}>{i+1}</span>;
      })}
    </div>
    {hover && <div className="day-tasks" role="status">
      <strong>{hover} · {tasks.length} {tasks.length===1?'task':'tasks'}</strong>
      {tasks.map(t=>{
        const completed=!!data.completions[hover]?.[t.id];
        const Icon=completed?Check:Circle;
        return <div className="calendar-task" key={t.id}>
          <Icon size={15} aria-label={completed?'Completed':'Incomplete'} strokeWidth={completed?2:1.5}/>
          <span>{t.title}</span><small className="task-when">{taskLabel(t)}</small>
        </div>;
      })}
    </div>}
    <footer><span>Current {streak.current}d · Best {streak.max}d</span></footer>
  </section>;
}
