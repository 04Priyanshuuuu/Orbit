const assert=require('node:assert/strict');
const code=require('esbuild').buildSync({entryPoints:['src/main/alarms.ts'],bundle:true,write:false,platform:'node'}).outputFiles[0].text;
const m={exports:{}};
new Function('module',code)(m);
const {dueAlarms,stillValid}=m.exports;
const tasks=[{type:'daily'},{type:'once',date:'2026-06-06'},...[ [1,2,3,4,5],[0,6],[2,4] ].map(days=>({type:'weekly',days}))].map((recurrence,id)=>({id:String(id),title:String(id),alarm:true,startTime:'09:00',recurrence}));
const data={tasks,completions:{}};
for(const [i,expected] of ['02','024','02','024','02','013','03','02'].entries()){
 const date='2026-06-0'+(i+1);
 assert.equal(dueAlarms(data,date,'09:00').map(t=>t.id).join(''),expected);
 assert.equal(dueAlarms(data,date,'08:59').length,0);
}
const date='2026-06-06',due=()=>dueAlarms(data,date,'09:00');
const [first,second]=due();
tasks[0].lastAlarm=first.slot;
assert.ok(stillValid(data,first));
data.completions[date]={'1':true};
assert.ok(!stillValid(data,second));
assert.deepEqual(due().map(t=>t.id),['3']);
tasks[3].alarm=false;
assert.equal(due().length,0);
console.log('PASS daily, dated, weekday, weekend, custom, duplicate suppression, completion and cancellation');

const range={tasks:[{id:'range',alarm:true,endTime:'20:30',recurrence:{type:'once',date:'2026-06-05',endDate:'2026-06-07'}}],completions:{}};
for(const day of [4,5,6,7,8])assert.equal(dueAlarms(range,'2026-06-0'+day,'20:30').length,Number(day>=5&&day<=7));
console.log('PASS inclusive range and end-only alarm');
