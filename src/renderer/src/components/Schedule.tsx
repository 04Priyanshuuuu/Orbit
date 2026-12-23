import {formatTaskTime,formatRecurrence,formatTimeRange} from '../taskInput';
import {useState,useEffect,useRef} from 'react';
import {localDay} from '../streaks';
import { Bell, ChevronDown, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';


type ClockDraft={hour:string;minute:string;period:string};
type Clock=string|ClockDraft;
export type Schedule = {start:Clock; end:Clock; date:string; endDate:string; repeat:string; days:number[]; alarm:boolean};
export const emptySchedule = ():Schedule=>({start:'',end:'',date:'',endDate:'',repeat:'today',days:[],alarm:false});
const weekdays=[1,2,3,4,5], weekends=[0,6];
const daysOfWeek=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export function fromTask(t:OrbitTask,today:string):Schedule{
  const rec=t.recurrence;
  const days=rec?.type==='weekly'?rec.days:[];
  const date=rec?.type==='once' && (t.showDate || rec.date!==today)?rec.date:'';
  return {start:t.startTime||t.time||'',end:t.endTime||'',alarm:!!t.alarm,date:displayDate(date),days,endDate:rec?.type==="once"?displayDate(rec.endDate||""): "",
    repeat:rec?.type==='weekly'?formatRecurrence(rec)==='Weekdays'?'weekdays':formatRecurrence(rec)==='Weekends'?'weekends':'custom':
      rec?.type==='daily'?'daily':date?'date':'today'};
}

function clockParts(value:Clock):ClockDraft {
  if(typeof value!=='string')return value;
  if(!value)return {hour:'',minute:'',period:'AM'};
  const [h,m]=value.split(':').map(Number);
  return {hour:pad(h%12||12),minute:pad(m),period:h>=12?'PM':'AM'};
}

function parseTime(value:Clock,name:string) {
  const {hour,minute,period}=clockParts(value);
  if(!hour && !minute)return undefined;
  if(!/^(0?[1-9]|1[0-2])$/.test(hour))throw new Error(name+' hour must be 1-12.');
  if(minute && !/^[0-5]?[0-9]$/.test(minute))throw new Error(name+' minutes must be 0-59.');
  return pad(Number(hour)%12+(period==='PM'?12:0))+':'+pad(Number(minute));
}

function dateValue(raw:string) {
  const text=raw.trim();
  const match=text.match(/^([0-9]{1,2})[-/.]([0-9]{1,2})[-/.]([0-9]{4})$/);
  const iso=match?match[3]+'-'+pad(+match[2])+'-'+pad(+match[1]):text;
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(iso) && localDay(new Date(iso+'T12:00:00'))===iso?iso:'';
}
const displayDate=(iso:string)=>iso.split('-').reverse().join('-');

export function toFields(s:Schedule,today:string){
  const startTime=parseTime(s.start,'Start'),endTime=parseTime(s.end,'End');
  if(endTime && startTime && endTime<=startTime) throw new Error('End must be later than start.');
  if(s.alarm && !startTime && !endTime) throw new Error('Choose a time for the alarm.');
  const endDate=dateValue(s.endDate);
  const startDate=s.date?dateValue(s.date):endDate?today:'';
  if(s.endDate && !endDate)throw new Error('Enter a valid end date (DD-MM-YYYY).');
  if(s.repeat==='date' && !startDate)throw new Error('Enter a valid start date (DD-MM-YYYY).');
  if(endDate && endDate<startDate) throw new Error('End date must be on or after '+displayDate(startDate)+'.');
  const days=s.repeat==='weekdays'?weekdays:s.repeat==='weekends'?weekends:s.days;
  const recurrence:TaskRecurrence=s.repeat==='daily'?{type:'daily'}:
    s.repeat==='date'||s.repeat==='today'?{type:'once',date:s.repeat==='date'?startDate:today,endDate:s.repeat==='date'?endDate||undefined:undefined}:{type:'weekly',days};
  if(recurrence.type==='weekly'&&!days.length)throw new Error('Choose at least one day.');
  return {recurrence,startTime,endTime,alarm:s.alarm,showDate:s.repeat==='date',daily:recurrence.type==='daily'};
}

export function taskLabel(task:OrbitTask){
  const start=task.startTime || task.time;
  const time=start && task.endTime?formatTimeRange(start,task.endTime):start?formatTaskTime(start):task.endTime?'Until '+formatTaskTime(task.endTime):'';
  const fmt=(day:string)=>new Date(day+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const rec=task.recurrence;
  let date='';
  if(task.showDate && rec?.type==='once'){
    const {date:first,endDate:last}=rec;
    date=fmt(first);
    if(last && first!==last){
      const from=first.slice(0,7)===last.slice(0,7)?String(Number(first.slice(-2))):
        first.slice(0,4)===last.slice(0,4)?date.slice(0,-5):date;
      date=from+' – '+fmt(last);
    }
  }
  return [time,date].filter(Boolean).join('\n');
}

const pad=(n:number)=>String(n).padStart(2,'0');
const hours=Array.from({length:12},(_,i)=>pad(i+1));
const minutes=Array.from({length:60},(_,i)=>pad(i));
function TimeField({name,value,change}:{name:string;value:Clock;change:(s:Clock)=>void}){
  const parts=clockParts(value);
  function update(patch:Partial<ClockDraft>){
    const next={...parts,...patch};
    change(!next.hour && !next.minute && next.period==='AM'?'':next);
  }
  function field(key:'hour'|'minute',choices:string[],placeholder:string){
    const label=name+' '+key;
    const raw=parts[key];
    return <div className="time-part">
      <input aria-label={label} inputMode="numeric" autoComplete="off" placeholder={placeholder}
        value={raw} onFocus={e=>e.target.select()}
        onChange={e=>update({[key]:e.target.value})}
        onBlur={()=>{if(/^[0-9]$/.test(raw))update({[key]:pad(+raw)})}}/>
      <ChevronDown size={12}/>
      <select aria-label={'Pick '+label} value={choices.includes(raw)?raw:''} onChange={e=>update({[key]:e.target.value})}>
        <option value="">{placeholder}</option>
        {choices.map(v=><option key={v}>{v}</option>)}
      </select>
    </div>;
  }
  return <div className="clock-field"><span>{name} time</span><div>
    {field('hour',hours,'Hr')}
    {field('minute',minutes,'Min')}
    <select aria-label={name+' AM/PM'} value={parts.period} onChange={e=>update({period:e.target.value})}>
      <option>AM</option><option>PM</option>
    </select>
  </div></div>;
}

export function ScheduleFields({value:s,change,alarmOnly}:{value:Schedule;alarmOnly?:boolean;change:(value:Schedule)=>void}){
  const [picker,setPicker]=useState<{key:'date'|'endDate';month:Date}|null>(null);
  const calendarRef=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(picker)calendarRef.current?.scrollIntoView({block:'nearest'});
  },[picker]);
  const patch=(p:Partial<Schedule>)=>change({...s,...p});
  function setDate(key:'date'|'endDate',text:string){
    const dates={date:s.date,endDate:s.endDate,[key]:text};
    patch({...dates,repeat:dates.date||dates.endDate?'date':'today'});
  }
  function dateField(key:'date'|'endDate',label:string){
    const open=picker?.key===key;
    return <div className="schedule-date"><span>{label}</span><div>
      <input aria-label={label} placeholder={key==='date' && s.endDate?'Today':'DD-MM-YYYY'}
        value={s[key]} autoComplete="off" onChange={e=>setDate(key,e.target.value)}
        onBlur={()=>{const iso=dateValue(s[key]);if(iso)setDate(key,displayDate(iso))}}/>
      <button type="button" aria-label={'Pick '+label} aria-expanded={open} onClick={()=>{
        const day=dateValue(s[key])||dateValue(s.date)||dateValue(s.endDate)||localDay(new Date());
        setPicker(open?null:{key,month:new Date(day.slice(0,7)+'-01T12:00:00')});
      }}><CalendarDays size={15}/></button>
    </div></div>;
  }
  function calendar(){
    if(!picker)return null;
    const {month,key}=picker,y=month.getFullYear(),m=month.getMonth();
    const shift=(n:number)=>setPicker({key,month:new Date(y,m+n,1)});
    return <section ref={calendarRef} className="schedule-calendar">
      <header><button type="button" aria-label="Previous month" onClick={()=>shift(-1)}><ChevronLeft size={15}/></button>
        <strong>{key==='date'?'Start':'End'} · {month.toLocaleDateString('en',{month:'long',year:'numeric'})}</strong>
        <button type="button" aria-label="Next month" onClick={()=>shift(1)}><ChevronRight size={15}/></button></header>
      {daysOfWeek.map(day=><small key={day}>{day}</small>)}
      {Array.from({length:new Date(y,m+1,0).getDate()},(_,i)=>{
        const iso=localDay(new Date(y,m,i+1));
        return <button type="button" key={iso} aria-label={iso} aria-pressed={iso===dateValue(s[key])}
          style={i===0?{gridColumnStart:month.getDay()+1}:undefined}
          disabled={key==='endDate' && iso<(dateValue(s.date)||localDay(new Date()))}
          onClick={()=>{setDate(key,displayDate(iso));setPicker(null)}}>{i+1}</button>
      })}
    </section>;
  }
  return <div className="schedule-fields">
    <TimeField name="Start" value={s.start} change={start=>patch({start})}/>
    <TimeField name="End" value={s.end} change={end=>patch({end})}/>
    {dateField('date','Start date')}
    {dateField('endDate','End date')}
    {calendar()}
    <div className="repeat-choice"><span>When</span><select aria-label="Task recurrence" value={s.repeat} onChange={e=>{setPicker(null);patch({repeat:e.target.value,date:e.target.value==='date'?s.date:'',endDate:e.target.value==='date'?s.endDate:''})}}>
      <option value="today">Only today</option><option value="date">Date / range</option>
      <option value="daily">Daily</option><option value="weekdays">Weekdays</option>
      <option value="weekends">Weekends</option><option value="custom">Custom days</option>
    </select></div>
    {s.repeat==='custom' && <div className="schedule-days">{daysOfWeek.map((day,i)=>
      <button key={day} type="button" aria-pressed={s.days.includes(i)} onClick={()=>patch({days:s.days.includes(i)?s.days.filter(d=>d!==i):[...s.days,i]})}>{day}</button>)}</div>}
    <label className="alarm-check"><Bell size={14}/> {!s.start && s.end?'Alarm at end':'Alarm at start'}
      <input type="checkbox" disabled={alarmOnly} checked={s.alarm} onChange={e=>patch({alarm:e.target.checked})}/>
    </label>
  </div>;
}
