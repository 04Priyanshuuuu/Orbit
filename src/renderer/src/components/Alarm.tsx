import {useEffect,useRef,useState} from 'react';
import {Bell,Upload} from 'lucide-react';

const notes={Chime:[659,988,1318],Pulse:[740,740,740],Ripple:[523,659,784,1047]};
async function decode(ctx:AudioContext,bytes:Uint8Array){
  return ctx.decodeAudioData(new Uint8Array(bytes).buffer);
}

// Original synthesized tones. Closing the context also stops scheduled notes.
function play(sound:AlarmSound='Chime',repeat=false,volume=80) {
  const ctx=new AudioContext();
  const output=ctx.createGain();
  output.gain.value=volume/100;
  output.connect(ctx.destination);
  let loop:number|undefined;
  const ring=async()=>{
    await ctx.resume();
    if(sound==='Custom'){
      try {
        const buffer=await decode(ctx,await window.orbit.loadSound());
        const src=ctx.createBufferSource();
        src.buffer=buffer;
        src.loop=repeat;
        src.connect(output);
        src.start();
        if(!repeat)src.onended=stop;
        return;
      }catch{ /* A missing local file falls back to Chime. */ }
    }
    const strike=()=>{
      const tune=notes[sound==='Custom'?'Chime':sound];
      tune.forEach((hz,i)=>{
        const t=ctx.currentTime+i*.23,osc=ctx.createOscillator(),gain=ctx.createGain();
        osc.frequency.value=hz;
        gain.gain.setValueAtTime(0,t);
        gain.gain.linearRampToValueAtTime(.14,t+.018);
        gain.gain.exponentialRampToValueAtTime(.0001,t+.85);
        osc.connect(gain).connect(output);
        osc.start(t);osc.stop(t+.9);
      });
    };
    if(ctx.state==='closed')return;
    strike();
    loop=repeat?window.setInterval(strike,2700):window.setTimeout(stop,2100);
  };
  function stop(){
    clearInterval(loop);
    if(ctx.state!=='closed')void ctx.close();
  }
  void ring().catch(stop);
  return stop;
}

export function AlarmFace({title,sound,volume}:{title:string;sound?:AlarmSound;volume?:number}){
  useEffect(()=>play(sound,true,volume),[sound,volume]);
  return <span className="alarm-face" role="alert"><Bell size={15}/><b>{title}</b></span>;
}

export function AlarmSettings({settings,update}:{settings:OrbitSettings;update:(p:Partial<OrbitSettings>)=>Promise<void>}){
  const [status,setStatus]=useState('');
  const stop=useRef<()=>void>();
  useEffect(()=>()=>stop.current?.(),[]);
  async function upload(file:File){
    stop.current?.();
    setStatus('Checking audio…');
    try{
      if(file.size>10*1024*1024)throw new Error('Select a file under 10 MB.');
      const bytes=new Uint8Array(await file.arrayBuffer());
      const ctx=new AudioContext();
      try{await decode(ctx,bytes)}finally{await ctx.close()}
      await window.orbit.saveSound(bytes,file.name);
      setStatus('Saved on this device');
    }catch{setStatus('Choose a playable audio file up to 10 MB.')}
  }
  return <><div className="setting-row alarm-settings">
    <div><strong>Task alarm sound</strong><small>{status||settings.customSoundName||'Alarms sound while Orbit is running.'}</small></div>
    <div className="alarm-options">
      <select aria-label="Task alarm sound" value={settings.alarmSound||'Chime'} onChange={e=>{
        stop.current?.();setStatus('');void update({alarmSound:e.target.value as AlarmSound});
      }}>
        {Object.keys(notes).map(n=><option key={n}>{n}</option>)}
        {settings.customSoundName && <option>Custom</option>}
      </select>
      <button onClick={()=>{stop.current?.();const end=play(settings.alarmSound,false,settings.alarmVolume);stop.current=end;window.setTimeout(end,5000)}}>Preview</button>
      <label><Upload size={13}/> Import audio<input aria-label="Custom alarm sound" type="file" accept="audio/*" onChange={e=>{
        const file=e.target.files?.[0];if(file)void upload(file);e.target.value='';
      }}/></label>
    </div>
  </div>
  <div className="setting-row"><strong>Alarm volume</strong>
    <label className="range-value"><input aria-label="Alarm volume" type="range" min="0" max="100" value={settings.alarmVolume??80} onChange={e=>void update({alarmVolume:+e.target.value})}/>{settings.alarmVolume??80}%</label>
  </div>
  <div className="setting-row"><strong>Auto-dismiss after</strong>
    <label className="range-value"><input aria-label="Alarm duration" type="range" min="5" max="600" step="5" value={settings.alarmDuration??60} onChange={e=>void update({alarmDuration:+e.target.value})}/>{settings.alarmDuration??60}s</label>
  </div></>;
}
