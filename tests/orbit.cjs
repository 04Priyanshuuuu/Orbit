const {app, BrowserWindow} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const profile = process.argv[2];
assert.ok(path.basename(profile).startsWith('orbit-check-'));
app.setPath('userData', profile);
const restart = process.argv[3] === 'restart';
const {globalShortcut} = require('electron');
const handlers = new Map();
const register = globalShortcut.register.bind(globalShortcut);
globalShortcut.register = (key, callback) => {
  handlers.set(key,callback);
  return register(key,callback);
};
require('../out/main/index.js');
const timeout = setTimeout(() => app.exit(2), 60000);
app.whenReady().then(async () => {
  const win = BrowserWindow.getAllWindows()[0];
  const web = win.webContents;
  const run = code => web.executeJavaScript('(async()=>{const api=window.orbit;'+code+'})()');
  for(let n=0;n<80;n++){
    await wait(100);
    if (!web.isLoading() && await run("return !!document.querySelector('.orb')")) break;
  }
  const data = () => run('return api.getData()');
  if(restart){
    assert.equal(await run('return api.undoDelete()'),null);
    const d=await data();
    assert.ok(Object.values(d.history).some(day=>day.totalTasks>0 && day.completedTasks===day.totalTasks));
    assert.equal(d.settings.taskStrip,true);
    assert.equal(await run("return document.querySelector('.daily-strip').textContent"),'All done');
    assert.equal(d.settings.panelWidth,450);
    assert.equal(d.settings.panelHeight,480);
    assert.deepEqual(d.lists.slice(1).map(l=>l.name),['Second','Renamed']);
    assert.deepEqual(d.tasks.filter(t=>t.listId===d.lists[2].id).map(t=>t.title),['Beta','Edited']);
    assert.equal(d.trash.length,1);
    assert.ok(d.tasks.some(t=>t.title==='Previous day'));
    await run('const d=await api.getData();await api.restoreItem(d.trash[0].id)');
    assert.ok((await data()).tasks.some(t=>t.title==='Recover me'));
    assert.ok((await data()).tasks.some(t=>t.title==='Form edited'));
    console.log('PASS restart, task/list order, names, panel dimensions, deleted item recovery');
    return;
  }
  if (!process.env.ORBIT_SKIP_HOTKEYS) for (const key of ['Control+Alt+Space','Control+Shift+Z','Control+Shift+X','Control+Shift+Space']) {
    assert.ok(require('electron').globalShortcut.isRegistered(key),key);
  }
  console.log(process.env.ORBIT_SKIP_HOTKEYS ? 'SKIP global shortcuts (other instance)' : 'PASS global shortcut registration');
  const initial = (await data()).settings.customOrbSize;
  for (const [key,delta] of [['Z',4],['Z',8],['X',4],['X',0]]) {
    const combo = 'Control+Shift+'+key;
    assert.ok(handlers.has(combo),combo);
    handlers.get(combo)();
    assert.equal((await data()).settings.customOrbSize,initial+delta);
  }
  for (const key of ['=', '-', 'numadd', 'numsub']) assert.ok(!handlers.has('Control+Shift+' + key));
  console.log('PASS Z/X size handlers and 4 px steps');
  const [a,b]=await run(`
    await api.updateSettings({desktopOnly:false,alwaysOnTop:true});
    const a=await api.addList('First'), b=await api.addList('Second');
    await api.renameList(a.id,'Renamed');
    const one=await api.addTask({listId:a.id,title:'Alpha',daily:true});
    await api.addTask({listId:a.id,title:'Beta',daily:true});
    await api.updateTask(one.id,{title:'Edited',recurrence:{type:'daily'}});
    return [a.id,b.id]`);
  await run("document.querySelector('.orb').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
  await wait(550);
  const point = (selector,index) => run(`const e=document.querySelectorAll('${selector}')[${index}];if(!e)throw Error('Missing ${selector}');const r=e.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}`);
  const mouse = (type,pt) => web.sendInputEvent({type,...pt,globalX:pt.x+win.getBounds().x,globalY:pt.y+win.getBounds().y,button:'left',clickCount:1,modifiers:type==='mouseUp'?[]:['leftButtonDown']});
  // Observe the whole gesture. Under load a 190 ms animation can finish
  // before the main process gets its final pointer-move response.
  await run(`const animate=Element.prototype.animate;
    Element.prototype.animate=function(...args){
      const animation=animate.apply(this,args);
      if(animation.id==='orbit-reorder') window.sawReorder=true;
      return animation;
    }`);
  async function gesture(selector,drag=false,reverse=false){
    if(drag) await run('window.sawReorder=false');
    const p=await point(selector,reverse?1:0), q=drag ? await point(selector,reverse?0:1):p;
    mouse('mouseDown',p);await wait(55);
    if(drag){
      for(let i=1;i<=6;i++){
        mouse('mouseMove',{x:Math.round(p.x+(q.x-p.x)*i/6),y:Math.round(p.y+(q.y-p.y)*i/6)});
        await wait(16);
      }
      for(let i=0;i<12 && !await run('return window.sawReorder');i++){
        mouse('mouseMove',q);
        await wait(50);
      }
      const state = await run("return [!!document.querySelector('.reorder-drag-ghost'),window.sawReorder]");
      mouse('mouseUp',q);
      assert.deepEqual(state,[true,true],selector+' animation');
    }else mouse('mouseUp',q);
    await wait(240);
  }
  await gesture('.list-tab-name');
  assert.equal(await run("return document.querySelector('.widget-task-title')?.textContent"),'Edited');
  console.log('PASS add, rename, single-click selection');
  await gesture('.widget-task-title',true);
  assert.equal((await data()).tasks.filter(t=>t.listId===a)[0].title,'Beta');
  await gesture('.list-tab-name',true);
  assert.equal((await data()).lists[1].id,b);
  for(const selector of ['.list-tab-name','.widget-task-title']){
    await gesture(selector,true,true);
    await gesture(selector,true);
  }
  assert.equal((await data()).lists[1].id,b);
  assert.equal((await data()).tasks.filter(t=>t.listId===a)[0].title,'Beta');
  console.log('PASS task and list drag, preview animations and committed order');
  const grip=await point('.panel-resize',0);
  mouse('mouseDown',grip);await wait(50);
  const end={x:grip.x+35,y:grip.y-40};
  mouse('mouseMove',end);await wait(120);mouse('mouseUp',end);await wait(200);

  assert.equal((await data()).settings.panelWidth,425);
  assert.equal((await data()).settings.panelHeight,520);
  console.log('PASS resize handle');
  for(const [w,h] of [[320,300],[520,600],[450,480]]){
    await run('api.resizePanel('+w+','+h+',true)');
    await wait(260);
    const layout=await run("const el=document.querySelector('.widget-panel');return [el.offsetWidth,el.offsetHeight,el.scrollWidth-el.clientWidth,document.querySelector('.widget-tasks').clientHeight]");
    console.log('layout',layout);
    assert.equal(layout[0],w);
    assert.equal(layout[1],h);
    assert.ok(layout[2]<=1 && layout[3]>30);
  }
  await run(`await api.addTask({listId:'daily',title:'Previous day',daily:false,recurrence:{type:'once',date:'2026-01-01'}})`);
  await wait(120);
  assert.equal(await run("return document.querySelector('.widget-list-tabs').innerText.includes('All dates')"),false);
  assert.ok((await data()).tasks.some(t=>t.title==='Previous day'));
  await run(`const id='${b}'; const t=await api.addTask({listId:id,title:'Recover me',daily:true});
    await api.removeList(id);
    const d=await api.getData();
    if(d.tasks.some(x=>x.id===t.id)||d.lists.some(l=>l.id===id))throw Error('delete list');
    await api.restoreItem(d.trash[0].id);
    if(!(await api.getData()).tasks.some(x=>x.id===t.id))throw Error('restore list');
    await api.removeTask(t.id);`);
  console.log('PASS resize, delete list, restore with tasks, delete task');
  await run("await api.updateSettings({desktopOnly:true})");
  await wait(3400);
  await gesture('.list-tab-name');
  assert.ok(await run("return document.querySelector('.list-tab-item.selected').textContent.includes('Second')"));
  console.log('PASS desktop mode list click');
  const typeInto = async (selector,text) => {
    await gesture(selector);
    await run("const el=document.querySelector('"+selector+"');el.focus();el.select();");
    await web.insertText(text);
    await wait(100);
    assert.equal(await run("return document.querySelector('"+selector+"').value"),text);
  };
  await typeInto('.widget-add input','From form');
  await gesture('.widget-add button[type=submit]');
  assert.ok((await data()).tasks.some(t=>t.title==='From form' && t.listId===b));
  await run("document.querySelector('.widget-task-title').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
  await wait(160);
  await typeInto('.task-editor-top input','Form edited');
  await run("document.querySelector('.widget-task-editor').requestSubmit()");
  await wait(200);
  assert.ok((await data()).tasks.some(t=>t.title==='Form edited' && t.listId===b));
  const undo = async target => {
    for(const type of ['keyDown','keyUp']) target.sendInputEvent({type,keyCode:'Z',modifiers:['control']});
    await wait(220);
  };
  await run("window.confirm=()=>{throw Error('Unexpected confirmation')}");
  await gesture('.delete-task');
  assert.ok(!(await data()).tasks.some(t=>t.title==='Form edited'));
  await run("document.querySelector('.widget-add input').focus()");
  await undo(web);
  assert.ok(!(await data()).tasks.some(t=>t.title==='Form edited'));
  await gesture('.list-tab-item.selected .delete-list-tab');
  assert.ok(!(await data()).lists.some(l=>l.id===b));
  await undo(web);
  assert.equal((await data()).lists[1].id,b);
  await undo(web);
  assert.ok((await data()).tasks.some(t=>t.title==='Form edited'));
  console.log('PASS immediate delete, text input protection and Ctrl+Z list then task');
  assert.equal(await run("return !!document.querySelector('.widget-analytics')"),false);
  await run("const t=await api.addTask({title:'Streak day',listId:'daily',daily:false});await api.toggleTask(t.id)");
  await gesture('[aria-label="Daily streak calendar"]');
  assert.ok(await run("return !!document.querySelector('.day-grid .met[aria-current]')"));
  assert.deepEqual(await run("const c=document.querySelector('.widget-panel > .streak-calendar'); return [getComputedStyle(c).position,getComputedStyle(c).backgroundColor,!!document.querySelector('.widget-tasks'),getComputedStyle(c.querySelector('.met')).backgroundColor,getComputedStyle(c.querySelector('span:not(.met)')).backgroundColor]"),['relative','rgba(0, 0, 0, 0)',false,'rgb(255, 255, 255)','rgba(0, 0, 0, 0)']);
  await gesture('[aria-label="Previous month"]');
  assert.ok(await run("return !document.querySelector('.day-grid [aria-current]')"));
  await gesture('[aria-label="Next month"]');
  await gesture('[aria-label="Close calendar"]');
  assert.ok(await run("return !!document.querySelector('.widget-tasks')"));
  const slides=new Set();
  for(let i=0;i<24;i++){
    slides.add(await run("return document.querySelector('.orb-slide')?.textContent"));
    await wait(210);
  }
  console.log('slides', [...slides]);
  assert.ok(slides.has('1') && [...slides].some(label=>label?.includes('%')));
  console.log('PASS Daily streak on other list, widget footer removed, calendar and month navigation');
  const {Menu}=require('electron');
  const popup=Menu.prototype.popup;
  let context;
  Menu.prototype.popup=function(){context=this};
  const settings=async()=>{
    await run("document.querySelector('.orb').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}))");
    await wait(150);
    for(const label of ['Always on top','Keep as widget','Settings'])assert.ok(context.items.some(i=>i.label===label));
    context.items.find(i=>i.label==='Settings').click();
  };
  await settings();
  await wait(1000);
  const dash=BrowserWindow.getAllWindows().find(w=>w!==win);
  const dashboard=code=>dash.webContents.executeJavaScript(code);
  assert.ok(await dashboard("!!document.querySelector('.settings-page')"));
  await dashboard("[...document.querySelectorAll('.sidebar nav button')].find(b=>b.textContent==='Shortcuts').click()");
  await wait(150);
  assert.deepEqual(await dashboard("[...document.querySelectorAll('.shortcuts-page kbd')].map(k=>k.textContent).slice(0,4)"),
    ['Ctrl + Alt + Space','Ctrl + Shift + Z','Ctrl + Shift + X','Ctrl + Shift + Space']);
  assert.ok(await dashboard("document.querySelector('.shortcuts-page').innerText.includes('Ctrl + Z')"));
  await dashboard("window.confirm=()=>{throw Error('Unexpected confirmation')};document.querySelectorAll('.sidebar nav button')[1].click()");
  await wait(200);
  await dashboard("document.querySelectorAll('.list-tabs button')[1].click()");
  await wait(150);
  await dashboard("document.querySelector('.danger-button').click()");
  await wait(180);
  assert.ok(!(await data()).lists.some(l=>l.id===b));
  await undo(dash.webContents);
  assert.equal((await data()).lists[1].id,b);
  assert.ok(await dashboard("document.querySelector('.task-rows').innerText.includes('Form edited')"));
  await dashboard("document.querySelector('.task-row button[title=\"Delete task\"]').click()");
  await wait(180);
  assert.ok(!(await data()).tasks.some(t=>t.title==='Form edited'));
  await undo(dash.webContents);
  assert.ok((await data()).tasks.some(t=>t.title==='Form edited'));
  console.log('PASS dashboard task/list delete, Ctrl+Z and Shortcuts page');
  await dashboard("document.querySelectorAll('.sidebar nav button')[3].click()");
  await wait(300);
  assert.ok(await dashboard("document.querySelectorAll('.analytics-ring').length===3 && document.querySelector('.individual-streaks').innerText.includes('Streak day') && !!document.querySelector('.day-grid .met')"));
  assert.equal(await dashboard("getComputedStyle(document.querySelector('.streak-calendar')).backgroundColor"),'rgb(8, 9, 11)');
  await settings();
  await wait(200);
  assert.ok(await dashboard("!!document.querySelector('.settings-page')"));
  assert.equal(context.items[0].label,'Switch to Daily task strip');
  context.items[0].click();
  await wait(300);
  const stripText=()=>run("return document.querySelector('.daily-strip')?.textContent");
  assert.equal(await stripText(),'All done');
  assert.ok(await run("return document.querySelector('.widget-panel').getBoundingClientRect().right<=innerWidth+1"));
  const ids=await run("return Promise.all(['Read','Walk'].map(title=>api.addTask({title,daily:true,listId:'daily'}))).then(tasks=>tasks.map(t=>t.id))");
  await wait(250);
  assert.equal(await stripText(),'Read');
  assert.equal(await run("return document.querySelector('.daily-strip').childElementCount"),1);
  await wait(4100);
  assert.equal(await stripText(),'Walk');
  await run("await api.toggleTask('"+ids[1]+"')");
  await wait(200);
  assert.equal(await stripText(),'Read');
  await run("await api.toggleTask('"+ids[0]+"')");
  await wait(200);
  assert.equal(await stripText(),'All done');
  await run("document.querySelector('.orb').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
  await wait(350);
  assert.deepEqual(await run("return [document.querySelector('.orb').offsetWidth,document.querySelector('.orb').offsetHeight]"),[264,48]);
  assert.ok(globalShortcut.isRegistered('Control+Shift+C'));
  handlers.get('Control+Shift+C')();
  await wait(300);
  assert.ok(await run("return !!document.querySelector('.orb-slide') && !document.querySelector('.daily-strip')"));
  handlers.get('Control+Shift+C')();
  await wait(300);
  assert.equal(await stripText(),'All done');
  console.log('PASS first context item, Daily queue, rotation, completion filtering, shape shortcut and collapsed size');
  Menu.prototype.popup=popup;
  console.log('PASS context menu settings on new and existing dashboard, progress and individual streaks');
  console.log('PASS shortcut reference, exit without will-quit save');
  app.exit(0);
}).then(()=>{clearTimeout(timeout);app.quit()}).catch(e=>{console.error(e);app.exit(1)});
