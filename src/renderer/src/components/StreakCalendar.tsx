import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { complete, localDay, overallStreak } from '../streaks';

export function StreakCalendar({data, close}: {data: OrbitData; close?: () => void}) {
  const now = new Date();
  const [offset, setOffset] = useState(0);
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
  return <section className="streak-calendar" aria-label="Daily calendar" role="region">
    <header>
      <button aria-label="Previous month" onClick={() => setOffset(i => i-1)}><ChevronLeft size={16}/></button>
      <strong aria-live="polite">{first.toLocaleDateString('en',{month:'long',year:'numeric'})}</strong>
      <button aria-label="Next month" disabled={offset===0} onClick={() => setOffset(i => i+1)}><ChevronRight size={16}/></button>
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
        return <span key={key} aria-label={label} title={label} aria-current={key===today ? 'date' : undefined}
          className={done ? 'met' : key>today ? 'future' : ''}
          style={i===0 ? {gridColumnStart:(first.getDay()+6)%7+1} : undefined}>{i+1}</span>;
      })}
    </div>
    <footer><span>● All tasks done</span><span>Current {streak.current}d · Best {streak.max}d</span></footer>
  </section>;
}
