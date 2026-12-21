const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(app.getPath('temp'),'orbit-startup-'));
app.setPath('userData',dir);
const name='OrbitTest-'+process.pid;
const launcher=path.join(dir,'Folder with spaces','Orbit.exe');
process.env.PORTABLE_EXECUTABLE_FILE=launcher;
fs.writeFileSync(path.join(dir,'orbit-data.json'),JSON.stringify({
  tasks:[],lists:[{id:'daily',name:'Daily'}],
  settings:{startWithWindows:true,desktopOnly:false,alwaysOnTop:true}
}));
Object.defineProperty(app,'isPackaged',{value:true});
// Redirect all writes to a disposable value, never the user's startup entry.
const write=app.setLoginItemSettings.bind(app);
app.setLoginItemSettings=options=>{
  assert.equal(options.name,'electron.app.Orbit');
  write({...options,name});
};
function check(expected){
  const output=execFileSync('reg.exe',['query','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'],{windowsHide:true}).toString();
  const value=output.split(/\r?\n/).find(line=>line.includes(name));
  if(expected) assert.equal(value?.split('REG_SZ').pop().trim(),'"'+expected+'"');
  else assert.equal(value,undefined);
}
app.on('will-quit',()=>write({name,openAtLogin:false}));
require('../out/main/index.js');
app.whenReady().then(async()=>{
  const web=BrowserWindow.getAllWindows()[0].webContents;
  const run=code=>web.executeJavaScript(code);
  check(launcher);
  await run('window.orbit.updateSettings({startWithWindows:false})');
  check(null);
  await run('window.orbit.updateSettings({startWithWindows:true})');
  check(launcher);
  await run('window.orbit.resetSettings()');
  check(null);
  console.log('PASS portable path with spaces, startup sync, OFF, ON and reset');
}).then(()=>app.quit()).catch(error=>{
  console.error(error);
  write({name,openAtLogin:false});
  app.exit(1);
});
