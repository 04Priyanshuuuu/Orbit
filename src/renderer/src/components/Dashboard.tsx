import { itemColor, themes } from '../themes';
import { useUndoDelete } from '../useUndoDelete';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { TimerPanel } from './TimerPanel';
import { StreakCalendar } from './StreakCalendar';
import { CalendarDays, Clock3, Keyboard, LayoutList, Plus, Settings2, Target, Trash2 } from 'lucide-react';
import { calculateListDayProgress, calculateProductivityAnalytics } from '../analytics';
import {formatRecurrence,isTaskScheduledForDate,parseTaskInput} from '../taskInput';
import {ScheduleFields,emptySchedule,fromTask,toFields,taskLabel,type Schedule} from './Schedule';
import {AlarmSettings} from './Alarm';

import {Bell} from 'lucide-react';
type Tab = 'alarms' | 'today' | 'lists' | 'focus' | 'analytics' | 'shortcuts' | 'settings';
const dateKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export function Dashboard() {
  const [data, setData] = useState<OrbitData | null>(null);
  const [timer, setTimer] = useState<OrbitTimer | null>(null);
  const [tab, setTab] = useState<Tab>(location.hash === '#settings' ? 'settings' : 'today');
  const [rename, setRename] = useState<{id: string; name: string} | null>(null);
  const [listId, setListId] = useState('daily');
  const [creatingList, setCreatingList] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [title, setTitle] = useState('');
  const [schedule,setSchedule]=useState(emptySchedule);

  const [error, setError] = useState('');
  useUndoDelete(id => {
    setListId(id);
    if (id !== 'daily' || tab !== 'today') setTab('lists');
  }, setError);


  const refresh = () => window.orbit.getData().then(next => {
    setData(next);
    setTimer(next.timer);
    setListId(current => next.lists.some(list => list.id === current) ? current : 'daily');
  }).catch(reason => setError(reason instanceof Error ? reason.message : 'Unable to load Orbit data.'));

  useEffect(() => {
    void refresh();
    const offSettings = window.orbit.onShowSettings(() => { setTab('settings'); window.scrollTo(0,0); });
    const unsubscribeData = window.orbit.onDataChanged(() => { void refresh(); });
    const unsubscribeTimer = window.orbit.onTimerData(setTimer);
    return () => {
      offSettings();
      unsubscribeData();
      unsubscribeTimer();
    };
  }, []);

  const now = new Date();
  const today = dateKey();
  const tasksToday = useMemo(
    () => data?.tasks.filter(task =>
      task.listId === 'daily' && isTaskScheduledForDate(task, today)
    ) ?? [],
    [data, today]
  );
  const done = (id: string) => !!data?.completions[today]?.[id];

  async function addTask(event: FormEvent) {
    event.preventDefault();
    if (!data || !title.trim()) return;
    const parsed = parseTaskInput(title);
    if (!parsed.title) return;
    setError('');
    try {
      await window.orbit.addTask({
        title: parsed.title,
        ...toFields({...schedule,start:schedule.start || parsed.time},dateKey()),
        listId: tab === 'today' ? 'daily' : listId
      });
      setTitle('');
      setSchedule(emptySchedule());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to add this task.');
    }
  }

  async function submitNewList(event: FormEvent) {
    event.preventDefault();
    const clean = newListName.trim();
    if (!clean) {
      setError('A list name is required.');
      return;
    }
    setError('');
    try {
      const list = await window.orbit.addList(clean);
      setListId(list.id);
      setNewListName('');
      setCreatingList(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to create this list.');
    }
  }

  async function deleteSelectedList() {
    if (listId === 'daily' || !data) return;
    setError('');
    try {
      await window.orbit.removeList(listId);
      setListId('daily');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to delete this list.');
    }
  }

  async function updateSettings(patch: Partial<OrbitSettings>) {
    if (!data) return;
    setError('');
    try {
      const settings = await window.orbit.updateSettings(patch);
      setData(current => current ? { ...current, settings } : current);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save settings.');
    }
  }

  async function runAction(action: Promise<unknown>) {
    setError('');
    try {
      await action;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to complete that action.');
    }
  }

  async function resetSettings() {
    if (!window.confirm('Reset widget and timer settings to their defaults? Your tasks and lists will be kept.')) return;
    try {
      const settings = await window.orbit.resetSettings();
      setData(current => current ? { ...current, settings } : current);
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to reset settings.');
    }
  }

  if (!data) return <div className="loading">{error || 'Loading Orbit…'}</div>;

  const myDay = calculateProductivityAnalytics(data, now);
  const overallAnalytics = calculateProductivityAnalytics(data, now, null);
  const selectedListToday = calculateListDayProgress(data, now, listId);
  const overallTodayCompleted = overallAnalytics.daily.completed;
  const overallTodayTotal = overallAnalytics.daily.total;
  const overallTodayPercent = overallAnalytics.daily.percent;

  const listTasks = data.tasks.filter(task => task.listId === listId);
  const visibleTasks = tab === 'lists' ? listTasks : tasksToday;
  const monthPrefix = today.slice(0, 7);
  const monthDays = Array.from({ length: new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate() }, (_, i) => i + 1);
  const activeDays = monthDays.filter(day => {
    const key = `${monthPrefix}-${String(day).padStart(2, '0')}`;
    const dayCompletions = data.completions[key] ?? {};
    return !!data.history[key]?.completedTasks || data.tasks.some(task => task.listId !== 'daily' && dayCompletions[task.id] === true);
  }).length;
  const monthDone = overallAnalytics.monthly.completed;
  const monthPercent = overallAnalytics.monthly.percent;

  const navigation = [
    { id: 'today' as const, label: 'Today', icon: CalendarDays },
    { id: 'lists' as const, label: 'My Lists', icon: LayoutList },
    { id: 'focus' as const, label: 'Focus timer', icon: Clock3 },
    { id: 'analytics' as const, label: 'Analytics', icon: Target },
    { id: 'alarms' as const, label:'Alarms', icon:Bell },
    { id: 'shortcuts' as const, label: 'Shortcuts', icon: Keyboard },
    { id: 'settings' as const, label: 'Settings', icon: Settings2 }
  ];
  const titles: Record<Tab, string> = {
    today: 'Today',
    lists: 'My Lists',
    focus: 'Focus timer',
    analytics: 'Analytics',
    alarms:'Alarms',
    shortcuts: 'Shortcuts',
    settings: 'Settings'
  };

  return <div className="dashboard" data-theme={data.settings.theme}>
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon">O</div><div><b>ORBIT</b><small>OFFLINE PRODUCTIVITY</small></div></div>
      <nav>{navigation.map(item => <button key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}><item.icon size={17} />{item.label}</button>)}</nav>
      <div className="sidebar-foot">LOCAL MODE<span>Your data stays on this device.</span>
        <button className="author-link" title="Open Zero on GitHub" onClick={() => void window.orbit.openAuthor()}>Made by Zero ↗</button>
      </div>
    </aside>
    <main className="main">
      <header className="page-header">
        <div>
          <div className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase()}</div>
          <h1>{titles[tab]}</h1>
        </div>
        <span className="offline">● Offline</span>
      </header>
      {error && <div className="inline-error" role="alert">{error}</div>}
      {tab === 'today' && <>
        <div className="summary-grid">
          <article className="surface"><label>OVERALL COMPLETION (ALL LISTS)</label><strong className="big-number">{overallTodayPercent}%</strong><p>{overallTodayCompleted} completed out of {overallTodayTotal} tasks across all lists</p><div className="progress-track"><i style={{ width: `${overallTodayPercent}%` }} /></div></article>
          <article className="surface"><label>REMAINING TASKS (ALL LISTS)</label><strong className="big-number">{Math.max(0, overallTodayTotal - overallTodayCompleted)}</strong><p>One step at a time. Keep going.</p></article>
        </div>
        <section className="section">
          <div className="section-title"><h2>Today's schedule (Daily)</h2><span>{tasksToday.length} tasks</span></div>
          <TaskForm {...{ title, setTitle, schedule, setSchedule, addTask }} />
          <TaskRows  tasks={visibleTasks} done={done} toggle={id => { void runAction(window.orbit.toggleTask(id)); }} remove={id => { void runAction(window.orbit.removeTask(id)); }} />
        </section>
      </>}
      {tab === 'lists' && <section className="surface list-surface">
        <div className="section-title">
          <h2>Your lists · {selectedListToday.percent}% today ({selectedListToday.completed}/{selectedListToday.total})</h2>
          <div className="list-header-actions">
            {creatingList ? (
              <form className="dashboard-new-list-form" onSubmit={submitNewList}>
                <input
                  autoFocus
                  value={newListName}
                  onChange={event => setNewListName(event.target.value)}
                  placeholder="List name..."
                  maxLength={40}
                  onKeyDown={event => {
                    if (event.key === 'Escape') {
                      setCreatingList(false);
                      setNewListName('');
                    }
                  }}
                />
                <button type="submit" className="primary">Save</button>
                <button type="button" className="secondary" onClick={() => { setCreatingList(false); setNewListName(''); }}>Cancel</button>
              </form>
            ) : (
              <>
                <button className="secondary" onClick={() => { setError(''); setCreatingList(true); }}><Plus size={14} /> New list</button>
                {listId !== 'daily' && (
                  <button className="danger-button" onClick={() => { void deleteSelectedList(); }} title="Delete selected list">
                    <Trash2 size={14} /> Delete list
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        <div className="list-tabs">{data.lists.map(list => rename?.id === list.id
          ? <form key={list.id} onSubmit={event => {
            event.preventDefault();
            if (!rename.name.trim()) return;
            void window.orbit.renameList(list.id, rename.name.trim()).then(() => setRename(null))
              .catch(error => setError(error.message));
          }}>
            <input aria-label="Rename list" autoFocus maxLength={40} value={rename.name}
              onChange={event => setRename({ id: list.id, name: event.target.value })}
              onKeyDown={event => { if (event.key === 'Escape') setRename(null); }} />
            <button type="submit">Save</button><button type="button" onClick={() => setRename(null)}>Cancel</button>
          </form>
          : <button style={itemColor(list, true)} className={list.id === listId ? 'selected' : ''} key={list.id}
            onClick={() => { setListId(list.id); setRename(null); }}
            onDoubleClick={() => { if (list.id !== 'daily') setRename({id: list.id, name: list.name}); }}
            title={list.id === 'daily' ? list.name : list.name + ' (double-click to rename)'}
          >{list.name}</button>
        )}</div>
        <TaskForm {...{ title, setTitle, schedule, setSchedule, addTask }} />
        <TaskRows  tasks={visibleTasks} done={done} toggle={id => { void runAction(window.orbit.toggleTask(id)); }} remove={id => { void runAction(window.orbit.removeTask(id)); }} />
      </section>}
      {tab === 'lists' && !!data.trash?.length && <details className="surface deleted-items">
        <summary>Recently deleted ({data.trash.length})</summary>
        {data.trash.map(entry => <div className="setting-row" key={entry.id}>
          <strong>{entry.list ? entry.list.name + ' · ' + entry.tasks.length + ' task(s)' : entry.tasks[0]?.title}</strong>
          <button className="secondary" onClick={() => void runAction(window.orbit.restoreItem(entry.id))}>Restore</button>
        </div>)}
      </details>}
      {tab === 'focus' && timer && <section className="surface timer-card">
        <TimerPanel timer={timer} minutes={data.settings.defaultTimerMinutes} />
      </section>}
      {tab === 'analytics' && <>
        <MyDayProgress analytics={myDay} />
        <div className="streak-layout">
          <StreakCalendar data={data} />
          <section className="surface individual-streaks">
            <h2>Daily task streaks</h2>
            <p>Last 10 days · Only scheduled days count for each task.</p>
            <div className="streak-line"><span>Task</span><span>Current</span><span>Best</span></div>
            {myDay.activeStreaks.map(item => <div className="streak-line" key={item.taskId}>
              <strong>{item.title}</strong><span>{item.days}d</span><span>{item.maxDays}d</span>
            </div>)}
            {!myDay.activeStreaks.length && <p>Add a Daily task to start tracking.</p>}
          </section>
        </div>
        <div className="summary-grid three">
          <article className="surface"><label>OVERALL MONTHLY COMPLETION (ALL LISTS)</label><strong className="big-number">{monthPercent}%</strong></article>
          <article className="surface"><label>RECORDED COMPLETIONS (ALL LISTS)</label><strong className="big-number">{monthDone}</strong></article>
          <article className="surface"><label>ACTIVE DAYS</label><strong className="big-number">{activeDays}</strong></article>
        </div>
        <section className="surface analytics">
          <h2>{new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' })} · Overall activity</h2>
          <div className="heatmap">{monthDays.map(day => {
            const key = `${monthPrefix}-${String(day).padStart(2, '0')}`;
            const dayCompletions = data.completions[key] ?? {};
            const count = (data.history[key]?.completedTasks ?? 0) + data.tasks.filter(task => task.listId !== 'daily' && dayCompletions[task.id] === true).length;
            return <div key={day} title={`${key}: ${count} completed across all lists`} className={`heat ${count >= 4 ? 'high' : count ? 'low' : ''}`}>{day}</div>;
          })}</div>
          <p>Combined completion across Daily and all custom lists is stored locally.</p>
        </section>
      </>}
      {tab === 'alarms' && <div className="settings-page">
        <section className="surface settings-group">
          <h2>Alarm settings</h2>
          <AlarmSettings settings={data.settings} update={updateSettings}/>
        </section>
        <NewAlarm/>
        <section className="surface settings-group">
          <h2>Task alarms</h2>
          <p>Double-click a task to change its alarm. Deleting a task removes it from its list.</p>
          <TaskRows tasks={data.tasks.filter(t=>t.alarm)} done={done} toggle={id=>void runAction(window.orbit.toggleTask(id))} remove={id=>void runAction(window.orbit.removeTask(id))}/>
        </section>
      </div>}
      {tab === 'shortcuts' && <ShortcutsPage />}
      {tab === 'settings' && <SettingsPage
        settings={data.settings}
        updateSettings={updateSettings}
        onResetPosition={() => { void runAction(window.orbit.resetPosition()); }}
        onResetSettings={() => { void resetSettings(); }}
        onLaunchDashboard={() => window.orbit.openDashboard()}
      />}
    </main>
  </div>;
}

function TaskForm(props: {
  title:string; setTitle:(value:string)=>void;
  schedule:Schedule; setSchedule:(s:Schedule)=>void; addTask:(event:FormEvent)=>void;
}){
  const [open,setOpen]=useState(false);
  return <form className="task-form" onSubmit={props.addTask}>
    <input value={props.title} onChange={e=>props.setTitle(e.target.value)} placeholder="Add a task... Try 'Study DSA 7 pm'" maxLength={100} required />
    <button type="button" className="schedule-toggle" aria-expanded={open} onClick={()=>setOpen(!open)}><Clock3 size={15}/> Schedule</button>
    <button className="primary"><Plus size={15} /> Add task</button>
    {open && <ScheduleFields value={props.schedule} change={props.setSchedule}/>}
  </form>;
}

function NewAlarm(){
  const [title,setTitle]=useState('');
  const [value,setValue]=useState(()=>({...emptySchedule(),alarm:true}));
  const [message,setMessage]=useState('');
  return <section className="surface settings-group">
    <h2>New alarm</h2>
    <p>Adds a reminder to your Daily list. Keep Orbit running to receive alarms.</p>
    <form className="task-form" onSubmit={async e=>{
      e.preventDefault();
      try{
        await window.orbit.addTask({title,listId:'daily',...toFields({...value,alarm:true},dateKey())});
        setTitle('');setValue({...emptySchedule(),alarm:true});setMessage('Alarm added');
      }catch(err){setMessage((err as Error).message)}
    }}>
      <input required aria-label="Alarm name" placeholder="Alarm name" maxLength={100} value={title} onChange={e=>setTitle(e.target.value)}/>
      <button className="primary">Add alarm</button>
      <ScheduleFields value={value} change={setValue} alarmOnly/>
    </form>
    <small role="status">{message}</small>
  </section>;
}

function TaskRows({ tasks, done, toggle, remove }: {
  tasks: OrbitTask[];
  done: (id: string) => boolean;
  toggle: (id: string) => void;
  remove: (id: string) => void;
}) {
  const [draft, setDraft] = useState<{id:string;title:string;schedule:Schedule} | null>(null);
  const [message,setMessage]=useState('');
  if (!tasks.length) return <div className="empty">No tasks yet. Add your first task above.</div>;
  return <div className="task-rows">{tasks.map(task => <div className="task-row" style={itemColor(task)} key={task.id}>
    <input type="checkbox" disabled={task.showDate && !isTaskScheduledForDate(task,dateKey())} checked={done(task.id)} aria-label={`Complete ${task.title}`} onChange={() => toggle(task.id)} />
    {draft?.id === task.id ? <form className="task-rename" onSubmit={async event=>{
      event.preventDefault();
      try {
        await window.orbit.updateTask(task.id,{title:draft.title,...toFields(draft.schedule,dateKey())});
        setDraft(null);
      }catch(e){setMessage((e as Error).message)}
    }}>
      <input aria-label="Rename task" required maxLength={100} autoFocus value={draft.title}
        onChange={e=>setDraft({...draft,title:e.target.value})}
        onKeyDown={e=>{if(e.key==='Escape')setDraft(null)}}/>
      <button type="button" onClick={()=>setDraft(null)}>Cancel</button><button type="submit">Save</button>
      <ScheduleFields value={draft.schedule} change={schedule=>setDraft({...draft,schedule})}/>
      {message && <small role="alert">{message}</small>}
    </form> : <>
      <span title="Double-click to edit" onDoubleClick={()=>{setMessage('');setDraft({...task,schedule:fromTask(task,dateKey())})}}
        className={done(task.id)?'completed':''}>{task.title}</span>
      <small className="task-when">{[task.alarm?'Alarm':'',taskLabel(task),task.recurrence && task.recurrence.type!=='once'?formatRecurrence(task.recurrence):''].filter(Boolean).join(' · ')}</small>
    </>}
    <button title="Delete task" aria-label={`Delete ${task.title}`} onClick={() => remove(task.id)}>×</button>
  </div>)}</div>;
}

function ShortcutsPage() {
  const groups = [
    { title: 'Global shortcuts', rows: [
      ['Hide or show Orbit (orb only when pinned)', 'Ctrl + Alt + Space'],
      ['Increase orb size by 4 px', 'Ctrl + Shift + Z'],
      ['Decrease orb size by 4 px', 'Ctrl + Shift + X'],
      ['Switch between desktop and always on top', 'Ctrl + Shift + Space'],
      ['Switch between orb and Daily task strip', 'Ctrl + Shift + C']
    ] },
    { title: 'Widget and editing', rows: [
      ['Undo the last task or list deletion', 'Ctrl + Z'],
      ['Open or close the focused orb', 'Enter / Space'],
      ['Resize the panel with its handle focused', 'Arrow keys'],
      ['Save a rename', 'Enter'],
      ['Cancel editing or close the calendar', 'Esc']
    ] }
  ];
  return <div className="settings-page shortcuts-page">
    {groups.map(group => <section key={group.title} className="surface settings-group">
      <h2>{group.title}</h2>
      {group.rows.map(([label, keys]) => <div className="setting-row" key={label}>
        <strong>{label}</strong><kbd>{keys}</kbd>
      </div>)}
    </section>)}
  </div>;
}

function IntervalSetting({label, seconds, save}: {
  label: string; seconds: number; save: (seconds: number) => void;
}) {
  const [value, setValue] = useState(String(seconds));
  useEffect(() => setValue(String(seconds)), [seconds]);
  const valid = Number.isInteger(+value) && +value >= 1 && +value <= 3600;
  const commit = () => {
    if (valid && +value !== seconds) save(+value);
    else setValue(String(seconds));
  };
  return <div className="setting-row interval-setting">
    <div><strong>{label}</strong><small>{valid ? 'Choose a preset or enter 1–3,600 seconds.' : 'Enter a whole number from 1 to 3,600.'}</small></div>
    <div className="size-options">
      {[2,4,8,15].map(n => <button type="button" key={n} aria-pressed={seconds === n}
        className={seconds === n ? 'selected' : ''} onClick={() => { setValue(String(n)); save(n); }}>{n}s</button>)}
      <label><input aria-label={label} type="number" min={1} max={3600} step={1} value={value}
        aria-invalid={!valid} onChange={e => setValue(e.target.value)} onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setValue(String(seconds));
        }} /> sec</label>
    </div>
  </div>;
}

function SettingsPage({
  settings,
  updateSettings,
  onResetPosition,
  onResetSettings,
  onLaunchDashboard
}: {
  settings: OrbitSettings;
  updateSettings: (patch: Partial<OrbitSettings>) => Promise<void>;
  onResetPosition: () => void;
  onResetSettings: () => void;
  onLaunchDashboard: () => void;
}) {
  return <div className="settings-page">
    <section className="surface settings-group">
      <h2>Themes</h2>
      <div className="theme-options" role="group" aria-label="Themes">
        {themes.map(({id, name, detail}) => <button key={id} type="button" data-choice={id}
          aria-pressed={settings.theme === id} onClick={() => void updateSettings({theme:id})}>
          <span className="theme-preview" aria-hidden="true">
            <span className="preview-orb">72%</span>
            <span className="preview-rows"><i/><i/><i/></span>
          </span>
          <strong>{name}</strong><small>{detail}</small>
        </button>)}
      </div>
    </section>
    <section className="surface settings-group">
      <h2>Widget display</h2>
      <div className="setting-row"><div><strong>Shape</strong><small>Switch anytime with Ctrl + Shift + C.</small></div>
        <div className="size-options">{['Orb','Task strip'].map((label,i) =>
          <button key={label} className={!!settings.taskStrip === !!i ? 'selected' : ''}
            onClick={() => void updateSettings({taskStrip: !!i})}>{label}</button>)}</div>
      </div>
      <div className="setting-row"><div><strong>Transition</strong><small>Applies to both displays.</small></div>
        <div className="size-options">{(['slide','fade','none'] as const).map(effect =>
          <button key={effect} className={settings.slideEffect === effect ? 'selected' : ''}
            onClick={() => void updateSettings({slideEffect: effect})}>{effect}</button>)}</div>
      </div>
      <SettingToggle title="Pause on hover" description="Keep the current task or slide visible while the pointer is over it."
        checked={settings.pauseOnHover} onChange={pauseOnHover => void updateSettings({pauseOnHover})} />
    </section>
    <section className="surface settings-group">
      <h2>Daily task strip</h2>
      <IntervalSetting label="Time per task" seconds={settings.taskSeconds} save={taskSeconds => void updateSettings({taskSeconds})} />
      <div className="setting-row"><div><strong>Task text size</strong><small>Adjust the text inside the rectangle.</small></div>
        <label className="range-value"><input type="range" aria-label="Task text size" min={11} max={20}
          value={settings.stripFontSize} onChange={e => void updateSettings({stripFontSize: +e.target.value})}/>{settings.stripFontSize} px</label>
      </div>
    </section>
    <section className="surface settings-group">
      <h2>Circular orb</h2>
      <div className="setting-row"><div><strong>Orb content</strong><small>An active timer takes priority.</small></div>
        <div className="size-options">{(['both','percent','streak'] as const).map(mode =>
          <button key={mode} className={settings.orbDisplay === mode ? 'selected' : ''}
            onClick={() => void updateSettings({orbDisplay: mode})}>{mode === 'both' ? 'Slideshow' : mode === 'percent' ? 'Percentage' : 'Streak'}</button>)}</div>
      </div>
      <IntervalSetting label="Time per orb slide" seconds={settings.orbSeconds} save={orbSeconds => void updateSettings({orbSeconds})} />
      <div className="setting-row"><div><strong>Orb size</strong><small>Medium is the default compact size.</small></div>
        <div className="size-options">{(['small', 'medium', 'large'] as const).map(size => <button className={settings.widgetSize === size ? 'selected' : ''} key={size} onClick={() => { void updateSettings({ widgetSize: size }); }}>{size}</button>)}</div>
      </div>
      <div className="setting-row"><div><strong>Glass opacity</strong><small>Adjust the widget surface transparency.</small></div>
        <label className="range-value"><input type="range" min="35" max="100" value={settings.widgetOpacity} onChange={event => { void updateSettings({ widgetOpacity: Number(event.target.value) }); }} />{settings.widgetOpacity}%</label>
      </div>
      <SettingToggle title="Show progress ring" description="Display task completion around the circle." checked={settings.showProgressRing} onChange={checked => { void updateSettings({ showProgressRing: checked }); }} />
    </section>
    <section className="surface settings-group">
      <h2>Widget behaviour</h2>
      <SettingToggle title="Always on top" description="Keep Orbit above other application windows." checked={settings.alwaysOnTop} onChange={checked => { void updateSettings({ alwaysOnTop: checked }); }} />
      <SettingToggle title="Desktop-only mode" description="Pin Orbit to the Windows desktop so it stays visible when you press Win+D." checked={settings.desktopOnly} onChange={checked => { void updateSettings({ desktopOnly: checked }); }} />
      <SettingToggle title="Remember widget position" description="Restore the last desktop position after restarting Orbit." checked={settings.rememberPosition} onChange={checked => { void updateSettings({ rememberPosition: checked }); }} />
      {window.orbit.storeBuild ? (
        <div className="setting-row">
          <div><strong>Start widget automatically with Windows</strong><small>Turn Orbit on or off in Windows Startup Apps.</small></div>
          <button className="author-link" onClick={() => void window.orbit.openStartupSettings()}>Open Startup Apps ↗</button>
        </div>
      ) : (
        <SettingToggle title="Start widget automatically with Windows" description="Starts the floating widget after you sign in to Windows. The dashboard stays closed. Available in packaged builds." checked={settings.startWithWindows} onChange={checked => { void updateSettings({ startWithWindows: checked }); }} />
      )}
      <div className="setting-actions"><button className="secondary" onClick={onLaunchDashboard}>Launch dashboard</button><button className="secondary" onClick={onResetPosition}>Reset widget position</button></div>
    </section>
    <section className="surface settings-group">
      <h2>Timer</h2>
      <div className="setting-row"><div><strong>Default duration</strong><small>New and reset focus sessions use this duration.</small></div>
        <label className="default-duration"><input type="number" min="1" max="120" value={settings.defaultTimerMinutes} onChange={event => { const value = Number(event.target.value); if (value >= 1 && value <= 120) void updateSettings({ defaultTimerMinutes: value }); }} /> minutes</label>
      </div>

      <SettingToggle title="Sound notification" description="Play the system notification sound when a timer completes." checked={settings.timerSound} onChange={checked => { void updateSettings({ timerSound: checked }); }} />
    </section>
    <div className="settings-footer"><span>Resetting settings keeps your tasks, lists and completion history.</span><button className="danger-button" onClick={onResetSettings}>Reset settings to defaults</button></div>
  </div>;
}

function SettingToggle({ title, description, checked, onChange }: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return <label className="setting-row setting-toggle">
    <div><strong>{title}</strong><small>{description}</small></div>
    <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
  </label>;
}
function MyDayProgress({ analytics }: { analytics: ReturnType<typeof calculateProductivityAnalytics> }) {
  const cards = [
    { label: 'MONTHLY PROGRESS', progress: analytics.monthly },
    { label: 'WEEKLY PROGRESS', progress: analytics.weekly },
    { label: 'DAILY PROGRESS', progress: analytics.daily }
  ];

  const currentStreak = analytics.myDayCurrentStreak;
  const maxStreak = analytics.myDayMaxStreak;

  return <section className="myday-progress surface" aria-label="Productivity statistics">
    <div className="analytics-cards">
      {cards.map(({ label, progress }) => {
        const circumference = 2 * Math.PI * 20;
        return <article className="analytics-card" key={label}>
          <div className="analytics-ring" role="img" aria-label={`${label} progress: ${progress.percent}%`}>
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <circle className="analytics-ring-track" cx="24" cy="24" r="20" />
              <circle className="analytics-ring-progress" cx="24" cy="24" r="20" style={{
                strokeDasharray: circumference,
                strokeDashoffset: circumference * (1 - progress.percent / 100)
              }} />
            </svg>
            <span>{progress.percent}%</span>
          </div>
          <strong>{label}</strong>
        </article>;
      })}
    </div>
    <div className="myday-counts">
      <h2>Daily streak</h2>
      <strong>{currentStreak} {currentStreak === 1 ? 'day' : 'days'}</strong>
      <span>All-time best · {maxStreak} {maxStreak === 1 ? 'day' : 'days'}</span>
    </div>
  </section>;
}
