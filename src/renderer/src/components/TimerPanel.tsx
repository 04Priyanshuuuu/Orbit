import { useEffect, useState } from 'react';
import { Pause, Play, RotateCcw, Square } from 'lucide-react';

type Mode = OrbitTimer['mode'];
const labels = { focus: 'Focus', countdown: 'Countdown', stopwatch: 'Stopwatch' };
const units = ['Hours', 'Minutes', 'Seconds'];
const parts = (seconds: number) => [Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60]
  .map(n => String(n).padStart(2, '0'));

export function TimerPanel({timer, minutes, close}: {timer: OrbitTimer; minutes: number; close?: () => void}) {
  const [mode,setMode] = useState<Mode>(timer.active ? timer.mode : 'focus');
  const [focus,setFocus] = useState(String(timer.mode === 'focus' ? timer.durationSeconds/60 : minutes));
  const [times,setTimes] = useState({
    countdown: parts(timer.mode === 'countdown' ? timer.durationSeconds : 300),
    stopwatch: parts(timer.mode === 'stopwatch' ? timer.durationSeconds : 0)
  });
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(() => {
    if (!close) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    document.addEventListener('keydown',escape);
    return () => document.removeEventListener('keydown',escape);
  },[close]);
  useEffect(() => {
    if (!timer.active) return;
    setMode(timer.mode);
    if (timer.mode === 'focus') setFocus(String(timer.durationSeconds/60));
    else setTimes(prev => ({...prev,[timer.mode]:parts(timer.durationSeconds)}));
  },[timer.active,timer.mode,timer.durationSeconds]);

  const duration = mode === 'focus' ? Number(focus)*60 :
    times[mode].reduce((sum,field) => sum*60 + Number(field),0);
  const active = timer.active && mode === timer.mode && duration === timer.durationSeconds;
  const running = active && timer.running;
  const paused = active && !running && (timer.pausedMs !== undefined ||
    (mode === 'stopwatch' ? timer.elapsedSeconds > 0 : timer.remainingSeconds < duration));
  const finished = !timer.active && mode !== 'stopwatch' && mode === timer.mode &&
    timer.remainingSeconds === 0 && duration === timer.durationSeconds;
  const value = finished ? 0 : mode === 'stopwatch' ? (active ? timer.elapsedSeconds : 0) : (active ? timer.remainingSeconds : duration);
  const display = parts(value);
  const progress = duration ? Math.min(1,(mode === 'stopwatch' ? value : duration-value)/duration) : 0;
  const valid = mode === 'focus' ? Number.isInteger(+focus) && +focus >= 1 && +focus <= 120 :
    times[mode].every((v,i) => /^\d{1,2}$/.test(v) && +v <= (i ? 59 : 23)) && (mode === 'stopwatch' || duration > 0);
  async function act(action: 'play'|'reset'|'stop') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'stop') await window.orbit.stopTimer();
      else if (action === 'reset') await window.orbit.resetTimer();
      else if (running) await window.orbit.pauseTimer();
      else {
        if (!valid) throw new Error(mode === 'focus' ? 'Choose 1–120 minutes.' : 'Enter a valid duration.');
        if (!active && !finished) await window.orbit.configureTimer({mode,durationSeconds:duration});
        await window.orbit.startTimer();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update timer.');
    } finally { setBusy(false); }
  }
  return <section className="timer-panel" aria-label="Timer controls">
    <div className="clock-modes">
      {(Object.keys(labels) as Mode[]).map(key => <button key={key} type="button" data-mode={key}
        aria-pressed={mode===key} onClick={() => {setMode(key);setError('');}}>{labels[key]}</button>)}
    </div>
    <div className="clock-body">
      <div className="clock-status">{running ? 'Running' : paused ? 'Paused' : finished ? 'Complete' :
        timer.active && !active ? 'Start to replace current timer' :
        mode==='stopwatch' && duration===0 ? 'Open stopwatch' : 'Ready'}</div>
      <output className="clock-value">{valid ? display.slice(value>=3600 || (mode!=='stopwatch' && duration>=3600) ? 0 : 1).join(':') : '--:--'}</output>
      <div className="timer-progress"><i style={{width:progress*100+'%'}} /></div>
      {mode==='focus' ? <div className="clock-focus">
        {[5,15,25,45,60].map(n=><button key={n} disabled={running} aria-pressed={+focus===n}
          onClick={()=>setFocus(String(n))}>{n}m</button>)}
        <input type="number" min="1" max="120" aria-label="Focus minutes" title="Custom minutes"
          disabled={running} value={focus} onChange={e=>setFocus(e.target.value)}/>
      </div> : <div className="clock-inputs">
        {mode==='stopwatch' && <span>Goal<br/>(optional)</span>}
        {times[mode].map((field,i)=><label key={units[i]}>{units[i]}
          <input aria-label={units[i]} inputMode="numeric" maxLength={2} disabled={running} value={field}
            onFocus={e=>e.target.select()} onChange={e=>{
              const fields=[...times[mode]];
              fields[i]=e.target.value.replace(/\D/g,'');
              setTimes({...times,[mode]:fields});
            }} onBlur={()=>{
              const fields=[...times[mode]];
              fields[i]=String(Math.min(i ? 59 : 23,+field)).padStart(2,'0');
              setTimes({...times,[mode]:fields});
            }}/>
        </label>)}
      </div>}
      <div className="clock-actions">
        <button disabled={busy || !timer.active} onClick={()=>void act('stop')}><Square size={12}/>Stop</button>
        <button className="clock-play" disabled={busy} onClick={()=>void act('play')}>
          {running ? <Pause size={14}/> : <Play size={14}/>}{running?'Pause':paused?'Resume':'Start'}
        </button>
        <button disabled={busy || (!active && !finished)} onClick={()=>void act('reset')}><RotateCcw size={13}/>Reset</button>
      </div>
      {error && <div role="alert">{error}</div>}
    </div>
  </section>;
}
