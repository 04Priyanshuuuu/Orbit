const {app, BrowserWindow, shell} = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'orbit-store-')));
Object.defineProperty(process,'windowsStore',{value:true});
Object.defineProperty(app,'isPackaged',{value:true});
let opened, writes=0;
app.setLoginItemSettings=()=>{writes++};
shell.openExternal=async url=>{opened=url};
require('../out/main/index.js');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
setTimeout(()=>app.exit(2),45000).unref();
app.whenReady().then(async()=>{
  const widget=BrowserWindow.getAllWindows()[0];
  const run=code=>widget.webContents.executeJavaScript(code);
  assert.equal(await run('window.orbit.storeBuild'),true);
  const web=widget.webContents;
  const click=async selector=>{
    const pt=await run(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
    for(const type of ['mouseDown','mouseUp']) web.sendInputEvent({type,...pt,button:'left',clickCount:1});
    await wait(350);
  };
  async function typeAndSave(text){
    await wait(800);
    assert.ok(widget.isFocused() && web.isFocused(),'native keyboard focus');
    assert.ok(await run('document.hasFocus() && document.activeElement.tagName==="INPUT"'));
    for(const keyCode of text) for(const type of ['keyDown','char','keyUp']) web.sendInputEvent({type,keyCode});
    await wait(150);
    assert.equal(await run('document.activeElement.value'),text);
    for(const type of ['keyDown','char','keyUp']) web.sendInputEvent({type,keyCode:'Enter'});
    await wait(350);
  }
  await wait(1100);
  await click('.orb');
  for(const theme of ['glass','colorful','minimalist','blend']){
    await run("window.orbit.updateSettings({desktopOnly:true,theme:'"+theme+"'})");
    await wait(350);
    await click('.add-list-button');
    await typeAndSave(theme);
    await click('.widget-add input');
    await typeAndSave('task');
    assert.ok(await run(`window.orbit.getData().then(d=>d.tasks.some(t=>t.title==='task' && t.listId===d.lists.find(l=>l.name==='${theme}')?.id))`));
    console.log('PASS desktop input and submit',theme);
  }
  await run('window.orbit.updateSettings({desktopOnly:false,alwaysOnTop:true})');
  await run('window.orbit.openDashboard()');
  const dashboard=BrowserWindow.getAllWindows().find(win=>win!==widget);
  const ui=code=>dashboard.webContents.executeJavaScript(code);
  for(let i=0;i<80 && !await ui("!!document.querySelector('.sidebar nav')");i++) await wait(100);
  await ui("document.querySelector('.sidebar nav button:last-child').click()");
  await wait(400);
  await ui("document.querySelector('.setting-row .author-link').click()");
  await wait(200);
  assert.equal(opened,'ms-settings:startupapps');
  assert.equal(writes,0);
  console.log('PASS simulated Store widget, dashboard and Startup Apps link without registry writes');
  app.quit();
}).catch(error=>{console.error(error);app.exit(1)});
