const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'orbit-alarm-test-')));
Object.defineProperty(process,'windowsStore',{value:true});
Object.defineProperty(app,'isPackaged',{value:true});
app.setLoginItemSettings=()=>{};
const RealDate=Date, now=new RealDate();
now.setHours(8,0,0,0);
global.Date=class extends RealDate {constructor(...args){super(...(args.length?args:[+now]))}};
require('../out/main/index.js');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
setTimeout(()=>app.exit(2),60000).unref();
app.whenReady().then(async()=>{
 const widget=BrowserWindow.getAllWindows()[0],web=widget.webContents;
 web.setAudioMuted(true);
 const run=code=>web.executeJavaScript(code);
 await wait(1300);
 await run(`window.q=s=>document.querySelector(s);
 window.put=(s,v)=>{const e=q(s);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,v);e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}))};
 window.notes=0;
 for(const p of [OscillatorNode.prototype,AudioBufferSourceNode.prototype]){const fn=p.start;p.start=function(...args){window.notes++;return fn.apply(this,args)}}
 q('.orb').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);
 await wait(450);
 if(!process.env.SOUND_ONLY) {
 await run("orbit.addList('Switch')");
 await wait(250);
 for(const [i,theme] of ['glass','colorful','minimalist','blend'].entries()){
  await run(`orbit.updateSettings({theme:'${theme}',desktopOnly:true,alarmSound:'${['Chime','Pulse','Ripple','Chime'][i]}'})`);
  await wait(350);
  await run(`put('.widget-add input','${theme}');q('[aria-label="Choose task time"]').click()`);
  await wait(150);
  assert.ok(await run("q('.inline-schedule')?.clientHeight>0 && !q('.widget-tasks')"));
  for(const tab of ['.list-tab-name','.list-tab']){
    await run("q('"+tab+"').click()");
    await wait(120);
    assert.ok(await run("!!q('.widget-tasks') && !q('.inline-schedule')"));
    await run(`q('[aria-label="Choose task time"]').click()`);
    await wait(120);
  }
  await run(`put('[aria-label="Start hour"]','13')`);
  await run("q('.schedule-actions button:last-child').click()");
  assert.ok(await run("!!q('.inline-schedule') && !!q('.widget-error')"));
  assert.ok(await run(`Array.from(document.querySelectorAll('.time-part')).every(el=>{
    const sel=el.querySelector('select'),input=el.querySelector('input'),r=input.getBoundingClientRect();
    return sel.offsetWidth===input.offsetWidth && document.elementFromPoint(r.x+6,r.y+10)===input && document.elementFromPoint(r.right-6,r.y+10)===sel;
  })`));
  const typeTime=async (name,text)=>{
    await run(`q('[aria-label="Start ${name}"]').focus();document.activeElement.select()`);
    await wait(170);
    for(const keyCode of text)for(const type of ['keyDown','char','keyUp'])web.sendInputEvent({type,keyCode});
    await wait(90);
    assert.equal(await run("document.activeElement.value"),text);
  };
  await typeTime('hour','09');
  await run(`put('[aria-label="Start minute"]','60')`);
  await run("q('.schedule-actions button:last-child').click()");
  assert.ok(await run("!!q('.inline-schedule') && !!q('.widget-error')"));
  await typeTime('minute','0'+i);
  if(i%2){
    await run(`put('[aria-label="End hour"]','10')`);
    await run(`put('[aria-label="Pick End minute"]','15')`);
    await run(`put('[aria-label="End AM/PM"]','PM')`);
  }
  if(i<2)await run(`put('[aria-label="Start date"]',new Date().toLocaleDateString('sv-SE'))`);
  else await run(`put('[aria-label="Task recurrence"]','daily')`);
  if(i===1)await run(`put('[aria-label="End date"]','2035-12-31')`);
  await run("q('.alarm-check input').click()");
  await run("q('.schedule-actions button:last-child').click()");
  await wait(100);
  await run("q('.widget-add button').click()");
  await wait(350);
  const t=await run(`orbit.getData().then(d=>d.tasks.find(t=>t.title==='${theme}'))`);
  assert.equal(t?.startTime,'09:0'+i);
  assert.ok(t.alarm && t.showDate===(i<2));
  if(i%2)assert.equal(t.endTime,'22:15');
  const label=await run(`q('[data-reorder-id="${t.id}"] .task-when').innerText`);
  if(i===1)assert.match(label.trim(),/10:15 pm\n.*2035$/);
  assert.equal(label.includes(String(now.getFullYear())),i<2);
  if(i%2)await run('orbit.updateSettings({taskStrip:true})');
  await run('window.notes=0');
  now.setHours(9,i);
  await wait(1800);
  assert.equal(await run("q('.alarm-face b')?.innerText"),theme);
  assert.equal(await run("!!q('.daily-strip .alarm-face')"),!!(i%2));
  assert.equal(await run("getComputedStyle(q('.alarm-face b')).cursor"),'pointer');
  assert.ok(await run("!q('.alarm-face').innerText.includes('Dismiss') && !q('.orb').title"));
  assert.ok(widget.isAlwaysOnTop() && await run("window.notes>0"));
  const point=await run("(()=>{const r=q('.orb').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");
  for(const type of ['mouseDown','mouseUp'])web.sendInputEvent({type,...point,button:'left',clickCount:1});
  await wait(350);
  assert.ok(!await run("!!q('.alarm-face')")&&!widget.isAlwaysOnTop());
  console.log('PASS',theme,label,'ring and dismiss');
  if(i%2)await run('orbit.updateSettings({taskStrip:false})');
  await wait(300);
  if(!await run("!!q('.widget-add')"))await run("q('.orb').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
  await wait(300);
 }
 await run("q('.widget-task-title').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
 await wait(300);
 await run("put('[aria-label=\"Start hour\"]','')");
 await run(`put('[aria-label="Start minute"]','')`);
 await run("q('.widget-task-editor .alarm-check input').click()");
 await run("put('[aria-label=\"Start date\"]','2035-04-18')");
 await run("q('.widget-task-editor').requestSubmit()");
 await wait(400);
 assert.equal(await run("q('.widget-task .task-when').innerText.trim()"),'18 Apr 2035');
 console.log('PASS edit and future date only');
 const month=await run("new Date().toLocaleDateString('sv-SE').slice(0,8)");
 await run(`put('.widget-add input','Range check');q('[aria-label="Choose task time"]').click()`);
 await wait(150);
 await run(`put('[aria-label="Start date"]','${month}24')`);
 await run(`q('[aria-label="Pick End date"]').click()`);
 await wait(150);
 await run(`q('.schedule-calendar [aria-label="${month}26"]').click()`);
 await run("q('.schedule-actions button:last-child').click()");
 await run("q('.widget-add button').click()");
 await wait(350);
 const range=await run("orbit.getData().then(d=>d.tasks.find(t=>t.title==='Range check'))");
 assert.equal(range.recurrence.endDate,month+'26');
 await run(`q('[data-reorder-id="${range.id}"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await wait(300);
 assert.equal(await run(`q('[aria-label="End date"]').value`),(month+'26').split('-').reverse().join('-'));
 await run("q('.widget-task-editor .cancel-btn').click()");
 await run(`put('.widget-add input','End only');q('[aria-label="Choose task time"]').click()`);
 await wait(150);
 await run(`q('[aria-label="End date"]').focus()`);
 await wait(200);
 for(const keyCode of '31-12-2035')for(const type of ['keyDown','char','keyUp'])web.sendInputEvent({type,keyCode});
 await wait(150);
 await run("q('.schedule-actions button:last-child').click()");
 await run("q('.widget-add button').click()");
 await wait(350);
 const endOnly=await run("orbit.getData().then(d=>d.tasks.find(t=>t.title==='End only'))");
 assert.equal(endOnly.recurrence.endDate,'2035-12-31');
 assert.equal(endOnly.recurrence.date,await run("new Date().toLocaleDateString('sv-SE')"));
 console.log('PASS end picker, reopen and typed end-only date');
 await wait(250);
 await run(`q('[aria-label="Daily streak calendar"]').click()`);
 await wait(200);
 await run("q('.day-grid [aria-current]').dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))");
 await wait(200);
 assert.ok(await run("q('.day-tasks').innerText.includes('colorful')"));
 for(const day of [23,24,25,26,27]){
   await run(`q('.day-grid span[aria-label^="${month}${day}"]').dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))`);
   await wait(100);
   assert.equal(await run("q('.day-tasks').innerText.includes('Range check')"),day>=24&&day<=26);
 }
 assert.ok(await run("!q('.streak-calendar').innerText.includes('All tasks done')"));
 assert.match(await run("q('.calendar-task .task-when').innerText"),/10:15 pm\n.*2035$/);
 console.log('PASS calendar task hover, bounds 24-26, validation and tab switches');
 }
 await run('orbit.openDashboard()');
 const dash=BrowserWindow.getAllWindows().find(w=>w!==widget);
 const ui=code=>dash.webContents.executeJavaScript(code);
 dash.webContents.setAudioMuted(true);
 for(let i=0;i<80;i++){
   if(!dash.webContents.isLoading() && await ui("!!document.querySelector('.sidebar nav button')"))break;
   await wait(100);
 }
 await ui("Array.from(document.querySelectorAll('.sidebar nav button')).find(b=>b.innerText==='Alarms').click()");
 await wait(400);
 await ui(`(async()=>{
 const wav=new Uint8Array(844),view=new DataView(wav.buffer);
 for(const [offset,str] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])wav.set(new TextEncoder().encode(str),offset);
 for(const [offset,num] of [[4,836],[16,16],[20,1],[22,1],[24,8000],[28,8000],[32,1],[34,8],[40,800]])view.setUint16(offset,num,true);
 wav.fill(128,44);
 const transfer=new DataTransfer();
 transfer.items.add(new File([wav],'quiet.wav',{type:'audio/wav'}));
 const input=document.querySelector('.alarm-options input');
 input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}))
 })()`);
 await wait(1100);
 assert.equal(await run("orbit.getData().then(d=>d.settings.alarmSound)"),'Custom');
 await ui(`void (window.setField=(name,v)=>{const el=document.querySelector('[aria-label="'+name+'"]');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,v);el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))})`);
 for(const [name,v] of [['Alarm volume','45'],['Alarm duration','5'],['Alarm name','Custom test'],['End hour','09'],['End minute','04']]){
   await ui("setField('"+name+"','"+v+"')");
   await wait(120);
 }
 await ui("document.querySelector('.task-form').requestSubmit()");
 await wait(300);
 const d=await run('orbit.getData()');
 assert.equal(d.settings.alarmVolume,45);
 assert.equal(d.settings.alarmDuration,5);
 assert.ok(d.tasks.some(t=>t.title==='Custom test' && t.endTime==='09:04' && t.alarm && !t.startTime));
 await run('window.notes=0');
 now.setHours(9,4);
 await wait(1900);
 assert.equal(await run("q('.alarm-face b')?.innerText"),'Custom test');
 assert.equal(await run("window.notes"),1);
 await wait(4700);
 assert.ok(!await run("!!q('.alarm-face')"));
 console.log('PASS sidebar alarm creation, volume, auto-dismiss');
 console.log('PASS settings WAV import and custom audio source playback');
 app.quit();
}).catch(err=>{console.error(err);app.exit(1)});
