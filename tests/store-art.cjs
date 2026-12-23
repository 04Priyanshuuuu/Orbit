const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path');
const out=path.resolve('release/store-listing');
app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'orbit-store-art-')));
app.commandLine.appendSwitch('force-device-scale-factor','1');
require('../out/main/index.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const esc=s=>encodeURIComponent(s);
const mark=`<svg viewBox="0 0 256 256" width="100%" height="100%"><defs><radialGradient id="disc"><stop stop-color="#19191b"/><stop offset="1" stop-color="#09090b"/></radialGradient></defs><circle cx="128" cy="128" r="119" fill="url(#disc)" stroke="#494950" stroke-width="2"/><path d="M128 38.5 A89.5 89.5 0 1 1 41.55 104.84" stroke="white" stroke-width="12" fill="none"/><circle cx="41.55" cy="104.84" r="11" fill="white"/></svg>`;
const themes=[
['glass','Daily progress','Your day,<br>at a glance.','Check off tasks and see your<br>progress right on the desktop.','#9cc7ff','#1a426c'],
['colorful','Colorful','Find your<br>next task.','Give each task and list its own<br>color. Drag to change the order.','#ffb4dd','#502559'],
['minimalist','Minimalist','A lighter<br>touch.','Handwritten lists and a dashed<br>ring sit over your wallpaper.','#ffcc94','#563425'],
['blend','Desktop Blend','Just the<br>essentials.','Keep your tasks in view with<br>white text and transparent rows.','#98e6d4','#103838'],
['glass','Focus timer','Make time<br>for focus.','Start a focus session, set a<br>countdown or use the stopwatch.','#bdaaff','#35275c']
];
function sky(glow,ink){
 let dots=Array.from({length:105},(_,i)=>`<circle cx="${(i*777.33)%1920}" cy="${(i*i*12.563)%1080}" r="${i%4===0?1.7:.85}" opacity="${.16+i%5*.08}" fill="white"/>`).join('');
 return `<svg style="position:absolute;inset:0;width:100%;height:100%" preserveAspectRatio="xMidYMid slice" viewBox="0 0 1920 1080"><defs><radialGradient id="g" cx=".76" cy=".44" r=".68"><stop stop-color="${glow}"/><stop offset="1" stop-color="#080b14"/></radialGradient></defs><rect width="1920" height="1080" fill="url(#g)"/>${dots}<g fill="none" stroke="${ink}" stroke-opacity=".17" transform="rotate(-21 1020 540)">${[0,1,2,3].map(i=>`<ellipse cx="1140" cy="540" rx="${1140+i*68}" ry="${535+i*38}"/>`).join('')}</g></svg>`
}
app.whenReady().then(async()=>{
 const w=BrowserWindow.getAllWindows()[0], run=s=>w.webContents.executeJavaScript(s);
 await wait(900);
 await run("window.orbit.updateSettings({theme:'glass',desktopOnly:false,alwaysOnTop:true,customOrbSize:154,orbDisplay:'percent',panelWidth:456,panelHeight:485})");
 for(const title of ['Morning walk','Plan the day','Review project notes','Sketch a new layout','Read a chapter','Water the plants','Call home']){
 const t=await run("window.orbit.addTask({listId:'daily',daily:true,title:"+JSON.stringify(title)+"})");
 if(['Morning walk','Plan the day','Water the plants'].includes(title))await run("window.orbit.toggleTask('"+t.id+"')");
 }
 await run("window.orbit.addList('Work')");await run("window.orbit.addList('Books')");
 await run("document.querySelector('.orb').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
 await wait(550);
 const stage=new BrowserWindow({show:false,frame:false,transparent:true,enableLargerThanScreen:true,webPreferences:{offscreen:true,backgroundThrottling:false}});
 async function render(file,w,h,body){
 stage.setContentSize(w,h);
 const wc=stage.webContents;
 await wc.loadURL('data:text/html;charset=utf-8,'+esc(`<!doctype html><meta charset=utf-8><style>body{margin:0;color:white;font-family:Segoe UI,sans-serif;overflow:hidden}div{position:absolute}</style>`+body));
 await wc.executeJavaScript('Promise.all([...document.images].map(i=>i.decode())).then(()=>document.fonts.ready).then(()=>true)');
 await wait(220);
 const cap=await wc.capturePage();
 if(cap.getSize().width!==w||cap.getSize().height!==h)throw Error(JSON.stringify(cap.getSize()));
 fs.writeFileSync(path.join(out,file+'.png'),cap.toPNG());console.log(file,w,h);
 }
 for(const [i,[theme,label,title,desc,ink,glow]] of themes.entries()){
 await run("window.orbit.updateSettings({theme:'"+theme+"'})");
 if(i===4)await run("document.querySelector('.timer-header-button').click()");
 await wait(800);
 const url=(await w.webContents.capturePage()).toDataURL();
 await render('0'+(i+1)+'-'+label.replaceAll(' ','-'),1920,1080,sky(glow,ink)+`
 <div style="left:110px;top:110px;width:65px">${mark}</div><div style="left:195px;top:120px;font-size:30px;font-weight:600;letter-spacing:7px">ORBIT</div>
 <div style="left:116px;top:305px;color:${ink};font-size:24px;letter-spacing:4px;text-transform:uppercase;font-weight:600">${label}</div>
 <div style="left:109px;top:380px;font-size:96px;line-height:1.04;font-weight:650;letter-spacing:-4px">${title}</div>
 <div style="left:116px;top:645px;font-size:31px;line-height:1.48;color:#e2e6f0">${desc}</div>
 <img src="${url}" style="position:absolute;left:740px;top:80px;width:1100px;height:920px;object-fit:contain">`);
 }
 for(const n of [71,150,300])await render('Tile-'+n,n,n,mark);
 for(const [file,x,y] of [['Poster',1440,2160],['Box',2160,2160],['Hero',1920,1080]]){
 let size=y*.40;
 await render(file,x,y,sky('#344d89','#c1dbff')+`<div style="left:50%;top:${file==='Hero'?50:39}%;transform:translate(-50%,-50%);width:${size}px">${mark}</div>`+(file==='Hero'?'':'<div style="width:100%;text-align:center;top:61%;font-size:164px;font-weight:600;letter-spacing:26px">ORBIT</div>'));
 }
 app.quit();
}).catch(e=>{console.error(e);app.exit(1)});
