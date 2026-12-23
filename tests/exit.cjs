const {app,BrowserWindow,Menu,globalShortcut}=require('electron');
const assert=require('node:assert/strict');
const path=require('node:path');
const profile=process.argv[2];
assert.ok(path.basename(profile).startsWith('orbit-check-'));
app.setPath('userData',profile);
require('../out/main/index.js');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
setTimeout(()=>app.exit(2),30000).unref();
app.whenReady().then(async()=>{
  const widget=BrowserWindow.getAllWindows()[0];
  const run=code=>widget.webContents.executeJavaScript(code);
  if(widget.webContents.isLoading()) await new Promise(resolve=>widget.webContents.once('did-finish-load',resolve));
  if(process.argv[3]==='restart'){
    assert.ok(await run("window.orbit.getData().then(d=>d.tasks.some(t=>t.title==='Keep me'))"));
    console.log('PASS relaunch with saved task');
  }else{
    await run("window.orbit.addTask({title:'Keep me',listId:'daily',daily:true})");
  }
  await run('window.orbit.openDashboard()');
  await wait(800);
  assert.equal(BrowserWindow.getAllWindows().length,2);
  let menu;
  Menu.prototype.popup=function(){menu=this};
  await run("document.querySelector('.orb').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}))");
  await wait(300);
  assert.deepEqual(menu.items.slice(-2).map(item=>item.label),['Hide','Exit']);
  app.once('quit',()=>{
    assert.equal(BrowserWindow.getAllWindows().length,0);
    assert.ok(!globalShortcut.isRegistered('Control+Shift+C'));
    console.log('PASS Exit closed both windows and released shortcuts');
  });
  menu.items.at(-1).click();
}).catch(error=>{console.error(error);app.exit(1)});
