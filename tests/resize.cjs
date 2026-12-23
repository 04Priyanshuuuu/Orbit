const {app,BrowserWindow,screen}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'orbit-resize-')));
const left=process.argv.includes('--left');
if(left) fs.writeFileSync(path.join(app.getPath('userData'),'orbit-data.json'),JSON.stringify({
 tasks:[], lists:[{id:'daily',name:'Daily'}], settings:{widgetX:9999,widgetY:120,customOrbSize:132,rememberPosition:true}
}));
const k=require('koffi'), user=k.load('user32.dll'), gdi=k.load('gdi32.dll');
const parent=user.func('uintptr_t GetParent(uintptr_t)');
const client=user.func('int GetClientRect(uintptr_t, void *)');
const region=user.func('int GetWindowRgn(uintptr_t, uintptr_t)');
const rect=gdi.func('uintptr_t CreateRectRgn(int,int,int,int)');
const inside=gdi.func('int PtInRegion(uintptr_t,int,int)');
const free=gdi.func('int DeleteObject(uintptr_t)');
require('../out/main/index.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
setTimeout(()=>app.exit(2),35000).unref();
app.whenReady().then(async()=>{
 const win=BrowserWindow.getAllWindows()[0], web=win.webContents;
 const hwnd=win.getNativeWindowHandle().readBigUInt64LE();
 const run=async code=>{try{return await web.executeJavaScript(code)}catch(e){console.log(code,await web.executeJavaScript("document.body.innerText.slice(0,200)"));throw e}};

 if(web.isLoading()) await new Promise(resolve=>web.once('did-finish-load',resolve));
 await wait(5800);
 assert.ok(!parent(hwnd),'widget must receive keyboard input independently of Explorer');
 await run('window.orbit.updateSettings({customOrbSize:132})');
 await run("document.querySelector('.orb').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
 await wait(500);
 console.log('expanded',await run("document.querySelector('.orb')?.getAttribute('aria-expanded')"));
 const scale=screen.getDisplayMatching(win.getBounds()).scaleFactor;
 async function inspect(){
  await wait(230);
  const layout=await run(`(()=>{const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return [r.x,r.y,r.width,r.height]};return [innerWidth,innerHeight,box('.orb'),box('.widget-panel'),box('.panel-edge')]})()`);
  const [w,h,orb,panel,edge]=layout;
  const bounds=new Int32Array(4);client(hwnd,bounds);
  console.log({scale,orb,panel,client:[...bounds]});
  assert.equal(panel[0]===0,left);
  assert.ok(Math.abs(w*scale-bounds[2])<2 && Math.abs(h*scale-bounds[3])<2);
  const r=rect(0,0,0,0);
  assert.ok(region(hwnd,r)>0);
  const hit=(x,y)=>!!inside(r,Math.round(x*scale),Math.round(y*scale));
  for(const [x,y,width,height] of [orb,panel]){
   assert.ok(x>=-1&&y>=-1&&x+width<=w+1&&y+height<=h+1,'content clipped');
   assert.ok(hit(x+2,y+height/2)&&hit(x+width-2,y+height/2)&&hit(x+width/2,y+2)&&hit(x+width/2,y+height-2),'region clips edge');
  }
  assert.ok(!hit(orb[0]+2,orb[1]+2)&&!hit(orb[0]+orb[2]/2,2)&&!hit(panel[0]+2,panel[1]+2),'black exterior');
  free(r);
  return {edge,panel};
 }
 await run('window.orbit.resizePanel(458,432,true)');
 let current=await inspect();
 for(const delta of [-114,86,-52,80]){
  const [x,y,w,h]=current.edge;
  const dir=current.panel[0]>0?1:-1;
  const from=win.getBounds();
  function mouse(type,dx){
   const sx=Math.round(from.x+x+w/2+dx*dir),sy=Math.round(from.y+y+h/2);
   const b=win.getBounds();
   web.sendInputEvent({type,button:'left',clickCount:1,x:sx-b.x,y:sy-b.y,globalX:sx,globalY:sy,modifiers:type==='mouseUp'?[]:['leftButtonDown']});
  }
  mouse('mouseDown',0);
  for(let n=1;n<=10;n++){mouse('mouseMove',delta*n/10);await wait(15)}
  mouse('mouseUp',delta);
  const next=await inspect();
  assert.equal(next.panel[2],current.panel[2]+delta);
  assert.equal(next.panel[3],432);
  current=next;
 }
 console.log('PASS desktop side resize and native clip');
 const nextWindow=user.func('uintptr_t GetWindow(uintptr_t,unsigned int)');
 const find=user.func('uintptr_t __stdcall FindWindowExW(uintptr_t,uintptr_t,const char16_t *,const char16_t *)');
 for(const theme of ['minimalist','blend']){
   await run("window.orbit.updateSettings({theme:'"+theme+"'})");
   for(let i=0;i<80&&parent(hwnd);i++) await wait(125);
   await wait(1000);
   assert.ok(!parent(hwnd) && win.isVisible() && !win.isAlwaysOnTop());
   const host=nextWindow(hwnd,2);
   assert.ok(host && find(host,0,'SHELLDLL_DefView',null),'above desktop icons');
   const image=await web.capturePage();
   const pixels=image.toBitmap();
   const count=pixels.reduce((n,v,i)=>n+Number(i%4===3 && v>0),0);
   assert.ok(count>100 && count*4/pixels.length<0.1);
   console.log('PASS transparent desktop',theme);
 }
 app.quit();
}).catch(e=>{console.error(e);app.exit(1)});
