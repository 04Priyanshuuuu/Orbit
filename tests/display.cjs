const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const path=require('node:path');
const dir=process.argv[2];
assert.ok(path.basename(dir).startsWith('orbit-check-'));
app.setPath('userData',dir);
require('../out/main/index.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
setTimeout(()=>app.exit(2),35000).unref();
app.whenReady().then(async()=>{
 const win=BrowserWindow.getAllWindows()[0];
 const run=code=>win.webContents.executeJavaScript(code);
 for(let i=0;i<90;i++){await wait(120);if(!win.webContents.isLoading()&&await run("!!document.querySelector('.orb')"))break;}
 const settings=()=>run("window.orbit.getData().then(d=>d.settings)");
 if(process.argv[3]==='restart'){
   const s=await settings();
   assert.deepEqual([s.taskSeconds,s.orbSeconds,s.slideEffect,s.stripFontSize],[1,3,'fade',17]);
   assert.equal(s.theme,'minimalist');
   await run('window.orbit.resetSettings()');
   assert.equal((await settings()).theme,'glass');
   assert.equal((await settings()).orbSeconds,4);
   assert.equal((await settings()).taskSeconds,4);
   console.log('PASS restart and default reset');return;
 }
 await run("window.orbit.updateSettings({desktopOnly:false,alwaysOnTop:true})");
 const titles=process.env.ORBIT_THEME_PREVIEW ? ['Read a chapter','Morning walk'] : ['One','Two'];
 await run("Promise.all("+JSON.stringify(titles)+".map(title=>window.orbit.addTask({title,listId:'daily',daily:true})))");
 await run('window.orbit.openDashboard()');await wait(500);
 const dash=BrowserWindow.getAllWindows().find(w=>w!==win).webContents;
 const ui=code=>dash.executeJavaScript(code);
 for(let i=0;i<75;i++){await wait(100);if(!dash.isLoading()&&await ui("!!document.querySelector('.sidebar nav')"))break;}
 await ui("document.querySelector('.sidebar nav button:last-child').click()");await wait(200);
 const click=async text=>{
   await ui(`[...document.querySelectorAll('.size-options button')].find(e=>e.textContent==='${text}').click()`);await wait(150);
 };
 async function fill(label,value){
  await ui(`(()=>{const i=document.querySelector('[aria-label="${label}"]');i.focus();i.select()})()`);
  await dash.insertText(String(value));await wait(100);await ui("document.activeElement.blur()");await wait(200);
 }
 assert.equal((await settings()).theme,'glass');
 assert.equal(await ui("document.querySelectorAll('.theme-options button').length"),4);
 const setTheme=async id=>{
   await ui("document.querySelector('[data-choice="+id+"]').click()");
   await wait(450);
   assert.equal((await settings()).theme,id);
   assert.equal(await run("document.querySelector('.widget-root').dataset.theme"),id);
   assert.equal(await ui("document.querySelector('.dashboard').dataset.theme"),id);
 };
 await run("window.orbit.addList('Study')");
 await run("window.orbit.addList('Personal')");
 await run("document.querySelector('.orb').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
 await wait(500);
 const colors=()=>run("Array.from(document.querySelectorAll('.widget-task'),e=>getComputedStyle(e).color)");
 await setTheme('colorful');
 const before=await colors();
 assert.equal(new Set(before).size,2);
 assert.equal(await run("new Set(Array.from(document.querySelectorAll('.list-tab,.list-tab-item'),e=>getComputedStyle(e).background)).size"),3);
 const ids=await run("window.orbit.getData().then(d=>d.tasks.map(t=>t.id))");
 const reorder=async order=>{await run("window.orbit.reorderTasks("+JSON.stringify(order)+")");await wait(200)};
 await reorder([...ids].reverse());
 assert.deepEqual(await colors(),[...before].reverse());
 await reorder(ids);
 await setTheme('blend');
 assert.equal(await run("getComputedStyle(document.querySelector('.widget-panel')).backgroundColor"),'rgba(0, 0, 0, 0)');
 const pixels=(await win.webContents.capturePage()).toBitmap();
 let visible=0;
 for(let i=3;i<pixels.length;i+=4) if(pixels[i]) visible++;
 console.log('Blend visible pixel fraction',visible*4/pixels.length);
 assert.ok(visible>100 && visible*4/pixels.length<0.1);
 assert.ok(await run("['.widget-panel','.widget-task','.list-tab','.widget-add input'].every(q=>{const s=getComputedStyle(document.querySelector(q));return s.borderTopColor==='rgba(0, 0, 0, 0)'&&s.boxShadow==='none'&&s.backgroundImage==='none'})"));
 await setTheme('minimalist');
 const capture=await win.webContents.capturePage();
 const bitmap=capture.toBitmap();
 const {width,height}=capture.getSize();
 const gaps=await run(`['.orb','.widget-panel','.widget-task'].map(q=>{
   const r=document.querySelector(q).getBoundingClientRect();
   return [(r.x+r.width*(q==='.widget-task'?.7:.5))/innerWidth,
     (r.y+r.height*(q==='.orb'?.25:q==='.widget-panel'?.02:.5))/innerHeight];
 })`);
 for(const [x,y] of gaps){
   const offset=Math.floor(y*height)*width+Math.floor(x*width);
   assert.equal(bitmap[offset*4+3],0,'Minimalist background alpha');
 }
 console.log('PASS zero alpha inside Minimalist orb, panel and task');
 await setTheme('glass');
 assert.ok(await run("getComputedStyle(document.querySelector('.widget-panel')).backgroundImage.includes('gradient')"));
 if(process.env.ORBIT_THEME_PREVIEW){
   const fs=require('node:fs');
   await run("Promise.all(['Fill water','Review lecture notes','Plan tomorrow'].map(title=>window.orbit.addTask({title,listId:'daily',daily:true})))");
   await run("window.orbit.toggleTask('"+ids[0]+"')");
   await run("window.orbit.resizePanel(420,430,true)");
   await run("document.body.style.background='radial-gradient(ellipse at 20% 20%, #202434, #08090e 75%)'");
   for(const id of ['glass','colorful','blend','minimalist']){
     await setTheme(id);
     fs.writeFileSync(path.join(dir,id+'.png'),(await win.webContents.capturePage()).toPNG());
   }
   console.log('Theme previews',dir);
   return;
 }
 for(const width of [320,390,540]){
   await run('window.orbit.resizePanel('+width+',390,true)');
   for(const id of ['colorful','blend','minimalist','glass']){
     await setTheme(id);
     assert.ok(await run(`(()=>{
       const head=document.querySelector('.widget-head');
       const tabs=head.querySelector('nav').getBoundingClientRect();
       const icons=[...head.querySelectorAll(':scope > button')];
       return tabs.width>45 && icons.length===5 && icons.every(icon=>{
         const box=icon.getBoundingClientRect();
         return Math.abs(box.y+box.height/2-tabs.y-tabs.height/2)<1 &&
           box.left>=tabs.right && box.right<=head.getBoundingClientRect().right+1;
       });
     })()`),id+' header at '+width);
   }
 }
 console.log('PASS single-row headers in all themes at 320, 390 and 540');
 await run("document.querySelector('.orb').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
 await wait(250);
 console.log('PASS theme switching, distinct colors, reorder, transparency, glass restore');
 await fill('Time per task',1);await fill('Time per orb slide',3);
 await fill('Time per task',0);
 assert.equal((await settings()).taskSeconds,1);
 assert.equal((await settings()).orbSeconds,3);
 await click('fade');
 await run('window.orbit.updateSettings({stripFontSize:17})');
 await click('Task strip');
 const task=()=>run("document.querySelector('.strip-copy')?.textContent");
 assert.equal(await task(),'One');
 assert.equal(await run("getComputedStyle(document.querySelector('.strip-copy')).fontSize"),'17px');
 await wait(1050);
 assert.equal(await task(),'Two');
 await click('Orb');
 const slide=()=>run("document.querySelector('.orb-slide')?.textContent");
 assert.equal(await slide(),'0%');
 await wait(1450);assert.equal(await slide(),'0%');
 await wait(1650);assert.equal(await slide(),'0');
 await click('Percentage');assert.equal(await slide(),'0%');
 await click('Streak');assert.equal(await slide(),'0');
 await setTheme('minimalist');
 assert.ok(await run("document.fonts.check('700 18px \"Amatic SC\"') && getComputedStyle(document.querySelector('.orb-track')).strokeDasharray !== 'none'"));
 console.log('PASS custom timings 1s/3s, validation, shape, font size and display modes');
}).then(()=>app.quit()).catch(e=>{console.error(e);app.exit(1)});
