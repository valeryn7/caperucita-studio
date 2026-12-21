'use strict';
const $ = id => document.getElementById(id);
// Preserve the direction values used by existing .capclip files.
const directions={none:'',right:'right',left:'left',up:'back',down:'front',upLeft:'back_left',
 upRight:'back_right',downLeft:'front_left',downRight:'front_right'};
const groups={
 Movement:['Idle','Walk','Run','Sprint','Jump','Fall','Land'],
 Combat:['Attack','Shoot','Cast','Charge','Reload','Block','Dash','Dodge'],
 Reactions:['Hit','Hurt','Stun','Knockback','Death','Revive'],
 Interactions:['Spawn','Despawn','Interact','PickUp','Talk'],
 Special:['Capture','Captured','Escape','Transform','Custom']
};
const actions=Object.values(groups).flat().filter(a=>a!=='Custom');
const looping=new Set(['Idle','Walk','Run','Sprint','Fall','Charge','Block','Stun','Talk','Captured']);
for(const [label,options] of Object.entries(groups)){
 const group=document.createElement('optgroup');group.label=label;
 for(const name of options)group.append(new Option(name,name));
 $('action').append(group);
}
const aliases={quieto:'Idle',reposo:'Idle',caminar:'Walk',correr:'Run',disparo:'Shoot',
 disparar:'Shoot',ataque:'Attack',atacar:'Attack',cargar:'Charge',esquivar:'Dodge',
 saltar:'Jump',golpe:'Hit',captura:'Capture',muerte:'Death',ensayo_de_burbuja:'Shoot'};
const slug=s=>s.trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');

function inferName(data){
 const key=slug(data.name).replace(/_?\d+$/,'');
 for(const [id,dir] of Object.entries(directions).sort((a,b)=>b[1].length-a[1].length)){
  if(dir&&(key.startsWith(dir+'_')||key.endsWith('_'+dir))){
   if(data.fromImages)data.direction=id;
   const rest=key.startsWith(dir+'_')?key.slice(dir.length+1):key.slice(0,-dir.length-1);
   return actions.find(a=>a.toLowerCase()===rest)||aliases[rest]||data.name;
  }
 }
 return actions.find(a=>a.toLowerCase()===key)||aliases[key]||data.name;
}
function normalizeAction(data){
 if(!data.custom)data.name=inferName(data);
 if(data.fromImages&&actions.includes(data.name))data.loop=looping.has(data.name);
 delete data.fromImages;
}
function setupAction(data){
 normalizeAction(data);
 const custom=data.custom||!actions.includes(data.name);
 $('action').value=custom?'Custom':data.name;
 $('custom').hidden=!custom;
 $('name').value=custom?data.name:'';
}
function unityName(data){
 return [directions[data.direction],slug(data.name)||'animation',slug(data.ability||'')].filter(Boolean).join('_');
}
function updateName(){
 $('unityName').textContent=unityName(clip);
}
$('action').onchange=()=>{
 const custom=$('action').value==='Custom';
 $('custom').hidden=!custom;
 clip.name=custom?($('name').value.trim()||'Animation'):$('action').value;
 clip.custom=custom;
 if(custom)$('name').focus();
 else $('loop').checked=clip.loop=looping.has(clip.name);
 updateName();changed();
};
const canvas = $('canvas'), ctx = canvas.getContext('2d');
const tools = [
 ['nozzle','Origin','#62e8f0'],['impact','Impact','#ff7154'],
 ['hand','Grip','#f5d249'],['feet','Base','#96d490'],
 ['backpack','Attachment','#cc9bff'],['box','Collision','#ff9ac0']
];
// Keep existing .capclip identifiers stable across UI terminology changes.
const tips = {
 nozzle:'Mark where the ability starts, such as a monster’s mouth or the tip of a weapon.',
 impact:'Mark where the hit effect appears when the character takes damage.',
 hand:'Mark where a hand or claw holds an object.',
 feet:'Mark the anchor that keeps frames aligned. Unity uses it as the pivot.',
 backpack:'Mark where an accessory or effect attaches to the character.',
 box:'Drag between opposite corners to draw the collision box.'
};
$('tip').textContent=tips.nozzle;
let clip, images, index=0, tool='nozzle', scale=1, dirty=false, playing=false;
let anchor, bounds, timer, busy=false, bank=[], active=0;
const frame = () => clip.frames[index];
const statusText = text => $('status').textContent=text;
const changed = () => {demoActive=false;clip.done=false;projectChanged();refresh()};
window.onbeforeunload = e => { if(dirty){e.preventDefault();e.returnValue=''} };
const confirmReplace = () => !dirty || confirm('Replace all clips in this project? Save project first to keep unsaved changes.');
const decode = async src => {
 if(!/^data:image\/png;base64,iVBORw0KGgo/.test(src)) throw Error('Only PNG images are supported.');
 const img=new Image();img.src=src;await img.decode();
 if(img.width>8192||img.height>8192) throw Error('Each side must be 8192 px or less.');
 return img;
};
const read = file => new Promise((resolve,reject)=>{
 const r=new FileReader();r.onload=()=>resolve(r.result.replace(/^data:[^,]*,/, "data:image/png;base64,"));r.onerror=()=>reject(r.error);r.readAsDataURL(file);
});
const emptyFrame = (name,png) => ({name,png,points:[],events:[]});
function validate(data){
 if(data.version!==1 || typeof data.name!=='string' || !data.name.trim() ||
 !Array.from($('dir').options).some(o=>o.value===data.direction) ||
 (data.ability!=null&&typeof data.ability!=='string')||!Number.isInteger(data.fps)||data.fps<1||data.fps>60||typeof data.loop!=='boolean' ||
 !Array.isArray(data.frames)||!data.frames.length||data.frames.length>240) throw Error('Invalid sequence. Open a Studio file with 1 to 240 frames.');
 for(const f of data.frames){
  if(typeof f.name!=='string'||typeof f.png!=='string'||!Array.isArray(f.events)||
    !f.events.every(v=>typeof v==='string'&&!v.includes(','))||!Array.isArray(f.points)||
    new Set(f.points.map(p=>p.id)).size!==f.points.length) throw Error('Invalid frame data.');
  for(const p of f.points){
   if(!tools.some(t=>t[0]===p.id)||![p.x,p.y,p.w,p.h].every(v=>Number.isFinite(v)&&v>=0&&v<=1)||
    p.x+p.w>1.00001||p.y+p.h>1.00001||(p.id==='box'&&(!p.w||!p.h)))throw Error('Marker outside the image.');
  }
 }
}
async function load(data,decoded){
 validate(data);
 const next=decoded||[];
 if(!decoded)for(const f of data.frames)next.push(await decode(f.png));
 pause(); clip=data;images=next;scale=1;index=0;$('ability').value=clip.ability||'';
 setupAction(clip);updateName();$('dir').value=clip.direction;$('fps').value=clip.fps;$('loop').checked=clip.loop;
 $('mirror').checked=false; $('append').checked=false;
 rebuild();statusText('Sequence ready · Images stay in your browser.');
}
const profiles={
 Player:['Idle','Walk','Run','Shoot','Dash','Hit','Death'],
 Enemy:['Idle','Walk','Run','Attack','Hit','Captured','Death'],
 Boss:['Idle','Walk','Attack','Cast','Charge','Stun','Transform','Death'],
 NPC:['Idle','Walk','Talk','Interact'], Companion:['Idle','Walk','Run','Attack','Dodge'],
 Environment:['Idle','Interact','Transform'],Projectile:['Spawn','Idle','Despawn'],VFX:['Spawn','Idle','Despawn']
};
for(const id in profiles){
 $('profile').add(new Option(id,id));$('newProfile').add(new Option(id,id));
}
$('newCharacter').onclick=()=>{
 if(busy||!clip)return;
 pause();$('start').showModal();$('newName').focus();
};
$('cancelNew').onclick=()=>$('start').close();
$('firstClip').onclick=()=>{
 if(!$('newName').value.trim()){$('newName').focus();return}
 $('starter').click();
};
$('starter').onchange=e=>{
 if(!e.target.files.length)return;
 const info={name:$('newName').value.trim(),profile:$('newProfile').value};
 $('start').close();
 importFiles(e.target.files,false,'',info);
 e.target.value='';
};
let suggestion='', demoActive=true;
const labelFor=c=>[c.name,c.direction==='none'?'':directions[c.direction].replace('_',' '),c.ability].filter(Boolean).join(' · ');
function refresh(){
 $('current').replaceChildren(...bank.map((c,i)=>new Option(labelFor(c),i)));
 $('current').value=active;
 $('library').textContent='Animations ('+bank.length+')';
}
function projectChanged(){
 dirty=true;statusText('Unsaved changes · Save project to keep all animations.');
}
$('character').oninput=projectChanged;
$('profile').onchange=projectChanged;
$('ability').oninput=()=>{
 clip.ability=$('ability').value.trim();updateName();refresh();changed();
};
async function switchClip(next,decoded){
 if(busy||!bank[next]){$('current').value=active;return}
 busy=true;
 try{await load(bank[next],decoded);active=next}
 catch(e){statusText(e.message)}
 finally{refresh();busy=false}
}
$('current').onchange=()=>switchClip(+$('current').value);
function button(text,fn){
 const el=document.createElement('button');el.textContent=text;el.onclick=fn;return el;
}
function showLibrary(){
 pause();
 $('progress').textContent=bank.filter(c=>c.done).length+' / '+bank.length+' ready';
 $('list').replaceChildren();
 bank.forEach((c,i)=>{
  const row=document.createElement('div');row.className='clipRow'+(i===active?' active':'');
  const thumb=new Image();thumb.src=c.frames[0].png;
  const done=document.createElement('input');done.type='checkbox';done.checked=!!c.done;
  done.onchange=()=>{demoActive=false;c.done=done.checked;projectChanged();showLibrary()};
  const label=document.createElement('label');label.append(done,'Ready');
  const remove=button('Remove',async()=>{
   if(!confirm('Remove '+labelFor(c)+' from this project?'))return;
   if(i===active){
    await switchClip(i===0?1:0);
    if(active===i)return;
   }
   bank.splice(i,1);if(i<active)active--;
   projectChanged();refresh();showLibrary();
  });
  remove.disabled=bank.length===1;
  row.append(thumb,button(labelFor(c)+' · '+c.frames.length+' frames',async()=>{
   $('collection').close();await switchClip(i);
  }),label,remove);$('list').append(row);
 });
 const profile=$('profile').value;
 $('suggestionTitle').textContent=profile+' suggestions';
 $('suggestions').replaceChildren();
 for(const action of profiles[profile]){
  const present=bank.some(c=>c.name===action);
  const b=button((present?'✓ ':'＋ ')+action,()=>pickAdd(action));
  b.disabled=present;$('suggestions').append(b);
 }
 if(!$('collection').open)$('collection').showModal();
}
$('library').onclick=showLibrary;
$('closeLibrary').onclick=()=>$('collection').close();
$('duplicate').onclick=async()=>{
 const copy=structuredClone(clip);copy.done=false;
 copy.name+=' Copy';copy.custom=true;
 $('collection').close();demoActive=false;bank.push(copy);await switchClip(bank.length-1);projectChanged();
};
function pickAdd(action=''){
 $('collection').close();suggestion=action;
 $('addFiles').accept=action?'image/png,.meta':'image/png,.meta,.capclip,.json';
 $('addFiles').click();
}
$('add').onclick=$('addLibrary').onclick=()=>pickAdd();
$('addFiles').oncancel=()=>{suggestion=''};
function setProject(items,at=0){
 bank=items;active=at;refresh();
}
function packingSettings(){
 return {reuse:$('reuse').checked,limit:$('limit').value,pad:$('pad').value,trim:$('trim').checked,bleed:$('bleed').checked,format:$('format').value};
}
function restoreSettings(settings={}){
 $('reuse').checked=true;
 for(const id of ['limit','pad','trim','bleed','format','reuse']){
  const el=$(id),value=settings[id];
  if(typeof value==='boolean'&&el.type==='checkbox')el.checked=value;
  if(el.options&&Array.from(el.options).some(o=>o.value===value))el.value=value;
 }
}
function projectInfo(){
 return {version:1,name:$('character').value.trim()||'My character',profile:$('profile').value};
}
function exportFile(data,ext){
 const blob=new Blob([JSON.stringify(data)],{type:'application/octet-stream'});
 if(blob.size>100*1024*1024)throw Error('Over 100 MB. Split this project into smaller files.');
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);
 a.download=(slug(data.name)||'character')+ext;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
$('saveProject').onclick=()=>{
 pause();
 try{
  exportFile({...projectInfo(),settings:packingSettings(),active,clips:bank},'.capstudio');
  dirty=false;statusText('Project saved · Reopen the .capstudio file to keep editing.');
 }catch(e){statusText(e.message)}
};
async function openProject(file){
 const data=JSON.parse(await file.text());
 if(data.pages){
  if(!Array.isArray(data.pages)||!Array.isArray(data.clips)||!data.pages.length)throw Error('Missing atlas pages.');
  const pages=[];
  for(const png of data.pages)pages.push(await decode(png));
  const clips=[];
  for(const c of data.clips){
   if(c.version!==2)throw Error('Invalid character clip.');
   clips.push(await unpack(c,pages));
  }
  data.clips=clips;data.active=0;data.settings={format:data.format};
 }
 if(data.version!==1||!Array.isArray(data.clips)||!data.clips.length||!Object.hasOwn(profiles,data.profile)||
    typeof data.name!=='string'||!Number.isInteger(data.active)||!data.clips[data.active])throw Error('Invalid project.');
 data.clips.forEach(validate);
 await load(data.clips[data.active]);
 $('character').value=data.name;$('profile').value=data.profile;
 restoreSettings(data.settings);setProject(data.clips,data.active);
 dirty=false;demoActive=false;
 statusText(data.name+' · '+bank.length+' animations loaded.'+(data.pages?' Save project to keep an editable copy.':''));
}
function importError(err){
 const text='Could not open file. '+err.message;
 statusText(text);
 $('importNotice').hidden=$('practice').open;
 $('importNotice').textContent=text;
 if($('practice').open)$('pgEvent').textContent=text;
}
async function openFolder(list){
 if(!list.length)return;
 const projects=Array.from(list).filter(f=>/\.(capstudio|capcharacter)$/i.test(f.name));
 if(projects.length){
  const sources=projects.filter(f=>/\.capstudio$/i.test(f.name));
  if(sources.length===1&&projects.every(f=>f.name.split('.')[0]===sources[0].name.split('.')[0]))projects.splice(0,projects.length,sources[0]);
  if(projects.length!==1)return importError(Error('Multiple characters found. Use Open file and select one character, optionally with its .capmap.'));
  return openSelection([...projects,...Array.from(list).filter(f=>/\.capmap$/i.test(f.name))]);
 }
 const images=Array.from(list).filter(f=>/\.png(?:\.meta)?$/i.test(f.name)&&!f.name.startsWith('.'));
 const dirs=new Set(images.map(f=>f.webkitRelativePath.split('/').slice(0,-1).join('/')));
 if(dirs.size!==1)return importError(Error('Select a single character folder containing PNGs, such as Caperucita or Monster Dark Blue.'));
 const name=Array.from(dirs)[0].split('/').pop();
 const profile=/monster|enemy/i.test(name)?'Enemy':/cat|companion/i.test(name)?'Companion':/piglet|npc/i.test(name)?'NPC':'Player';
 await importFiles(images,false,'',{name,profile});
}
async function importFiles(list,add=false,action='',newProject=null){
 if(busy||!list.length)return;
 busy=true;pause();$('importNotice').hidden=true;
 try{
  let files=Array.from(list).sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
  await ready;
  if(files.reduce((sum,f)=>sum+f.size,0)>100*1024*1024)throw Error('Import up to 100 MB at a time.');
  if(files.some(f=>/\.prefab$/i.test(f.name)))throw Error('A prefab references separate artwork. Choose the matching .capcharacter or the original PNG folder.');
  files=files.filter(f=>!(/\.(capcharacter|capstudio|capclip|capmap)\.meta$/i.test(f.name)&&files.some(a=>a.name+'.meta'===f.name)));
  const projects=files.filter(f=>/\.(capstudio|capcharacter)$/i.test(f.name));
  if(projects.length){
   if(files.length!==1)throw Error('Choose one character at a time. You can include one .capmap alongside it.');
   if(!confirmReplace())return false;
   await openProject(projects[0]);return true;
  }
  if(files.some(f=>!(/\.(png|png\.meta|capclip|json)$/i.test(f.name))))throw Error('Choose a .capstudio, .capcharacter, .capclip or PNG with its Unity .png.meta.');
  const source=files.every(f=>/\.(capclip|json)$/i.test(f.name));
  if(!source&&files.some(f=>/\.(capclip|json)$/i.test(f.name)))throw Error('Open clips separately from PNG images.');
  const append=!newProject&&!source&&!add&&$('append').checked&&!files.some(f=>/\.meta$/i.test(f.name));
  if(!newProject&&!source&&!append&&bank.length>1)add=true;
  if(!append&&!add&&(!demoActive||newProject)&&!confirmReplace())return;
  let incoming;
  if(source){
   incoming=await Promise.all(files.map(async file=>unpack(JSON.parse(await file.text()))));
  }else if(files.some(f=>/\.meta$/i.test(f.name))){
   const pngs=files.filter(f=>/\.png$/i.test(f.name));
   if(!pngs.length||files.length!==pngs.length*2)throw Error('Select every PNG with its matching .png.meta or use Open folder.');
   incoming=[];
   for(const png of pngs){
    const meta=files.find(f=>f.name===png.name+'.meta');
    if(!meta)throw Error('Missing '+png.name+'.meta');
    const sheet=await openSheet([png,meta]);
    if(sheet)incoming.push(sheet);
   }
   if(!incoming.length){
    const frames=[];
    for(const png of pngs)frames.push(emptyFrame(png.name,await read(png)));
    incoming.push({version:1,fromImages:true,name:pngs[0].name.slice(0,-4),fps:10,direction:'none',loop:true,frames});
   }else if(incoming.length!==pngs.length)throw Error('Select sliced sheets separately from individual PNG frames.');
  }else{
   const data=append?{...clip,frames:[...clip.frames]}:{version:1,fromImages:true,name:files[0].name.replace(/\.png$/i,''),fps:10,direction:$('dir').value,loop:true,frames:[]};
   for(const file of files)data.frames.push(emptyFrame(file.name,await read(file)));
   delete data.sheetW;delete data.sheetH;
   incoming=[data];
  }
  incoming.forEach(validate);
  if(action){incoming[0].name=action;incoming[0].direction=$('dir').value}
  if(newProject)for(const c of incoming)if(c.fromImages)c.direction=['VFX','Environment','Projectile'].includes(newProject.profile)?'none':'down';
  incoming.forEach(normalizeAction);
  await load(incoming[0]);
  if(append){clip.done=false;bank[active]=clip;refresh()}
  else if(add&&!demoActive)setProject(bank.concat(incoming),bank.length);
  else setProject(incoming);
  demoActive=false;
  if(newProject){
   $('character').value=newProject.name;$('profile').value=newProject.profile;
   $('newName').value='';
  }
  if(newProject||add||append||!source||bank.length>1)projectChanged();else dirty=false;
  statusText(bank.length+' animations · '+bank.reduce((n,c)=>n+c.frames.length,0)+' frames loaded.');
  return true;
 }catch(err){importError(err);return false}
 finally{busy=false}
}
function save(){
 pause();
 const blob=new Blob([JSON.stringify({...clip,unityName:unityName(clip)})],{type:'application/octet-stream'});
 if(blob.size>100*1024*1024){statusText('File exceeds 100 MB. Split the sequence before exporting.');return}
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);
 a.download=unityName(clip)+'.capclip';
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 statusText('Clip exported · Save project to keep the entire library.');
}
function rebuild(){
 $('strip').replaceChildren();
 clip.frames.forEach((f,i)=>{
  const button=document.createElement('button'),img=images[i].cloneNode(),label=document.createElement('span');
  button.title=f.name;button.onclick=()=>{pause();select(i)};
  button.append(img,label);$('strip').append(button);
 });
 select(index);
}
function select(i){
 index=(i+images.length)%images.length;
 $('events').value=frame().events.join(', ');
 $('counter').textContent=(index+1)+' / '+images.length;
 $('title').textContent=frame().name;
 $('dim').textContent=images[index].width+' × '+images[index].height+' px';
 $('remove').disabled=images.length===1;
 for(const [j,button] of Array.from($('strip').children).entries()){
  button.classList.toggle('active',index===j);
  button.lastChild.textContent=(j+1)+(clip.frames[j].events.length?' ◆':'');
  if(j===index){
   const strip=$('strip');
   const diff=button.getBoundingClientRect().left-strip.getBoundingClientRect().left;
   if(diff<0||diff+button.offsetWidth>strip.clientWidth)strip.scrollLeft+=diff-strip.clientWidth/2+34;
  }
 }
 draw();
}
function draw(){
 if(!images)return;
 const W=canvas.clientWidth,H=canvas.clientHeight,dpr=window.devicePixelRatio||1;
 canvas.width=W*dpr;canvas.height=H*dpr;ctx.scale(dpr,dpr);
 const img=images[index],ratio=Math.min(W/img.width,H/img.height)*.84*scale;
 const w=img.width*ratio,h=img.height*ratio,x=(W-w)/2,y=(H-h)/2;
 bounds={x,y,w,h};$('zoom').textContent=Math.round(scale*100)+'%';
 const mirror=$('mirror').checked;
 if(mirror){ctx.translate(W,0);ctx.scale(-1,1)}
 ctx.strokeStyle='#ffffff45';ctx.strokeRect(x,y,w,h);
 if($('onion').checked&&index>0){
  const prev=images[index-1];ctx.globalAlpha=.25;
  ctx.drawImage(prev,(W-prev.width*ratio)/2,(H-prev.height*ratio)/2,prev.width*ratio,prev.height*ratio);ctx.globalAlpha=1;
 }
 ctx.drawImage(img,x,y,w,h);
 for(const [id,,color] of tools){
  const p=frame().points.find(p=>p.id===id);
  const button=$('tools').querySelector('[data-tool='+id+']');
  button.classList.toggle('active',id===tool);
  button.lastChild.textContent=p?Math.round(p.x*img.width)+', '+Math.round(p.y*img.height):'—';
  if(!p)continue;
  const px=x+p.x*w,py=y+(1-p.y)*h;
  if(playing&&id==='nozzle'&&frame().events.includes('fire')){
   const glow=ctx.createRadialGradient(px,py,0,px,py,38);
   glow.addColorStop(0,'#ffffff');glow.addColorStop(1,'#74ffff00');ctx.fillStyle=glow;ctx.fillRect(px-38,py-38,76,76);
  }
  if(!$('visible').checked)continue;
  ctx.lineWidth=2;ctx.strokeStyle=color;
  if(id==='box'){
   ctx.fillStyle=color+'24';ctx.fillRect(px,py,p.w*w,-p.h*h);ctx.strokeRect(px,py,p.w*w,-p.h*h);
  }else{
   ctx.beginPath();ctx.arc(px,py,6,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#211f20';ctx.stroke();
   if(id===tool){ctx.beginPath();ctx.arc(px,py,10,0,Math.PI*2);ctx.strokeStyle='white';ctx.stroke()}
  }
 }
 $('flash').textContent=frame().events.join(' · ');
}
function position(e){
 const r=canvas.getBoundingClientRect(),b=bounds;
 const x=(e.clientX-r.left-b.x)/b.w;
 return {x:$('mirror').checked?1-x:x,y:1-(e.clientY-r.top-b.y)/b.h};
}
const clamp=v=>Math.max(0,Math.min(1,v));
function place(e){
 if(!anchor)return;
 const pos=position(e), x=clamp(pos.x),y=clamp(pos.y);
 const p={id:tool,x,y,w:0,h:0};
 if(tool==='box'){
  p.x=Math.min(anchor.x,x);p.y=Math.min(anchor.y,y);p.w=Math.abs(anchor.x-x);p.h=Math.abs(anchor.y-y);
  if(!p.w||!p.h)return;
 }
 frame().points=frame().points.filter(v=>v.id!==tool).concat(p);changed();draw();
}
canvas.onpointerdown=e=>{
 if(e.button!==0||!bounds)return;
 pause();const p=position(e);if(p.x<0||p.x>1||p.y<0||p.y>1)return;
 anchor=p;canvas.setPointerCapture(e.pointerId);$('visible').checked=true;place(e);
};
canvas.onpointermove=place;
canvas.onlostpointercapture=()=>anchor=null;
for(const [id,label,color] of tools){
 const b=document.createElement('button');b.dataset.tool=id;
 b.innerHTML='<i style="background:'+color+'"></i>'+label+'<small></small>';
 b.title=tips[id];
 b.onclick=()=>{pause();tool=id;$('tip').textContent=tips[id];draw()};
 $('tools').append(b);
}
function pause(){playing=false;clearTimeout(timer);$('play').textContent='▶ Play';draw()}
function tick(){
 timer=setTimeout(()=>{
  if(!clip.loop&&index===images.length-1)return pause();
  select(index+1);tick();
 },1000/clip.fps);
}
$('play').onclick=()=>{
 if(playing)return pause();
 if(!clip.loop&&index===images.length-1)select(0);
 playing=true;$('play').textContent='Ⅱ Pause';draw();tick();
};
$('prev').onclick=()=>{pause();select(index-1)};
$('next').onclick=()=>{pause();select(index+1)};
$('clear').onclick=()=>{pause();frame().points=frame().points.filter(p=>p.id!==tool);changed();draw()};
$('copy').onclick=()=>{
 pause();if(index===0)return statusText('This is the first frame.');
 frame().points=structuredClone(clip.frames[index-1].points);changed();draw();
};
$('events').onfocus=pause;
$('events').oninput=()=>{
 frame().events=[...new Set($('events').value.split(',').map(s=>s.trim()).filter(Boolean))];
 $('strip').children[index].lastChild.textContent=(index+1)+(frame().events.length?' ◆':'');changed();draw();
};
$('fire').onclick=()=>{pause();if(!frame().events.includes('fire'))frame().events.push('fire');changed();select(index)};
$('remove').onclick=()=>{
 pause();if(images.length<2||!confirm('Remove this frame?'))return;
 images.splice(index,1);clip.frames.splice(index,1);index=Math.min(index,images.length-1);changed();rebuild();
};
$('dir').onchange=()=>{clip.direction=$('dir').value;updateName();changed()};
$('loop').onchange=()=>{clip.loop=$('loop').checked;changed()};
$('fps').onchange=()=>{clip.fps=Math.max(1,Math.min(60,Math.round(+$('fps').value)));$('fps').value=clip.fps;changed()};
$('name').oninput=()=>{clip.name=$('name').value.trim()||'Animation';updateName();changed()};
$('zoom').onclick=()=>{scale=1;draw()};
$('zoomIn').onclick=()=>{scale=Math.min(4,scale*1.25);draw()};
$('zoomOut').onclick=()=>{scale=Math.max(.25,scale/1.25);draw()};
for(const id of ['visible','onion','mirror'])$(id).onchange=draw;
$('import').onclick=()=>$('png').click();$('open').onclick=()=>$('file').click();
$('folderOpen').onclick=()=>$('folderFiles').click();
$('folderFiles').onchange=e=>{openFolder(e.target.files);e.target.value=''};
for(const id of ['png','file','addFiles'])$(id).onchange=e=>{
 const add=id==='addFiles';
 if(id==='file')openSelection(e.target.files);else importFiles(e.target.files,add,add?suggestion:'');
 suggestion='';e.target.value='';
};
$('save').onclick=save;
window.ondragover=e=>e.preventDefault();
window.ondrop=e=>{
 e.preventDefault();
 if(!document.querySelector('dialog[open]')||$('practice').open)openSelection(e.dataTransfer.files);
};
window.onkeydown=e=>{
 if(document.querySelector('dialog[open]')||!clip||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;
 const id={Space:'play',ArrowLeft:'prev',ArrowRight:'next'}[e.code];
 if(id){e.preventDefault();if(!e.repeat)$(id).click()}
};
new ResizeObserver(draw).observe(canvas);

// Small original test sequence. No production artwork ships with the site.
function example(){
 const data={version:1,name:'Shoot',direction:'right',loop:true,fps:6,frames:[]};
 for(let i=0;i<8;i++){
  const c=document.createElement('canvas');c.width=420;c.height=370;
  const g=c.getContext('2d'),bob=[0,3,6,9,4,-2,-4,-2][i],kick=[0,2,4,6,25,14,6,2][i];
  g.strokeStyle='#241b26';g.lineWidth=5;g.lineJoin='round';g.lineCap='round';
  function path(d,fill){const p=new Path2D(d);g.fillStyle=fill;g.fill(p);g.stroke(p)}
  function oval(x,y,a,b,color,stroke=true){g.beginPath();g.ellipse(x,y,a,b,0,0,Math.PI*2);g.fillStyle=color;g.fill();if(stroke)g.stroke()}
  oval(184,329,103,11,'#14111b77',false);
  for(const x of [150,202]){
   g.fillStyle='#4d3840';g.fillRect(x,262,22,57);oval(x+15,317,24,11,'#533c35');
  }
  g.translate(0,bob);
  path('M175 150 L235 272 Q155 299 101 265 Z','#f1be79');
  path('M125 151 Q105 213 57 265 Q145 289 212 209 L216 153Z','#a32636');
  path('M78 163 Q57 167 72 237 L116 238 L123 167Z','#6b99a0');
  oval(92,165,22,9,'#f2ba6d');
  path('M150 23 Q257 58 253 156 Q247 202 174 196 Q80 192 91 130 Q94 88 150 23Z','#d64742');
  path('M105 155 Q157 138 185 68 Q246 91 241 145 Q235 179 179 180 Q124 176 105 155Z','#ffdbad');
  oval(189,130,6,13,'#251c29',false);oval(226,129,5,12,'#251c29',false);
  oval(169,150,12,6,'#ec8a76',false);
  path('M198 149 Q206 159 214 148Z','#843341');
  path('M104 176 Q189 202 234 176 L220 205 Q132 217 104 176Z','#f25a43');
  g.translate(-kick,0);
  path('M190 219 L314 195 L317 228 L201 250Z','#66929a');
  oval(311,211,13,25,'#ffbd57');oval(316,211,7,16,'#304450');
  oval(201,238,18,16,'#ffdbad');
  if(i>=4){
   const x=338+kick+(i-4)*10,y=205-(i-4)*17,r=10+(i-4)*6;
   oval(x,y,r,r,'#8eeafa88');oval(x-r*.3,y-r*.4,r*.24,r*.16,'white',false);
  }
  const f=emptyFrame('right_shoot_0'+(i+1)+'.png',c.toDataURL());
  f.points=[['nozzle',318-kick,211+bob],['hand',201-kick,238+bob],['feet',190,328],['backpack',91,201+bob],['impact',180,166+bob]]
   .map(([id,x,y])=>({id,x:x/420,y:1-y/370,w:0,h:0}));
  f.points.push({id:'box',x:.26,y:.11,w:.32,h:.68});
  if(i===4)f.events.push('fire');data.frames.push(f);
 }
 return load(data).then(()=>{setProject([data]);$('profile').value='Player';$('character').value='My character';dirty=false;demoActive=true});
}
$('demo').onclick=()=>{if(confirmReplace())example()};
document.querySelector('main').inert=true;
const ready = example().finally(()=>document.querySelector('main').inert=false);

// Atlas coordinates use the top-left corner. Marks remain in original, bottom-left space.
function surface(w,h){
 const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d',{willReadFrequently:true});return c;
}
async function openSheet(files){
 const png=files.find(f=>/\.png$/i.test(f.name));
 const meta=files.find(f=>f.name===png?.name+'.meta');
 if(!meta||files.length!==2)throw Error('Select a PNG and its matching Unity .png.meta file together.');
 const metadata=await meta.text();
 if(/spriteMode: [01]\b/.test(metadata))return null;
 const img=await decode(await read(png));
 const text=metadata.split('spriteSheet:')[1]||'';
 const re=/name: ([^\r\n]+)\s+rect:\s+(?:serializedVersion: \d+\s+)?x: (\d+)\s+y: (\d+)\s+width: (\d+)\s+height: (\d+)/g;
 const frames=[];
 for(const [,name,sx,sy,sw,sh] of text.matchAll(re)){
  const x=+sx,y=+sy,w=+sw,h=+sh;
  if(!w||!h||x+w>img.width||y+h>img.height||frames.length>=240)throw Error('Check the sprite rectangles in the .meta file.');
  const c=surface(w,h);
  c.getContext('2d').drawImage(img,x,img.height-y-h,w,h,0,0,w,h);
  frames.push(emptyFrame(name+'.png',c.toDataURL()));
 }
 if(!frames.length)throw Error('The .meta file must contain multiple sprite rectangles.');
 frames.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
 return {version:1,fromImages:true,name:png.name.slice(0,-4),sheetW:img.width,sheetH:img.height,fps:10,direction:$('dir').value,loop:true,frames};
}
async function unpack(data,pages){
 if(data.version!==2)return data;
 if(!Array.isArray(data.frames)||data.frames.length>240)throw Error('Invalid atlas.');
 const atlas=pages?null:await decode(data.atlas);
 const frames=data.frames.map(f=>{
  const img=pages?pages[f.rect?.page]:atlas;
  if(!img||!f.rect||(pages&&!Number.isInteger(f.rect.page)))throw Error('Invalid atlas page.');
  const {x,y,w,h,left,top,sourceW,sourceH}=f.rect;
  if(![x,y,w,h,left,top,sourceW,sourceH].every(v=>Number.isInteger(v)&&v>=0&&v<=8192)||
     !w||!h||x+w>img.width||y+h>img.height||left+w>sourceW||top+h>sourceH)throw Error('Invalid frame rectangle.');
  const c=surface(sourceW,sourceH);
  c.getContext('2d').drawImage(img,x,y,w,h,left,top,w,h);
  const png=c.toDataURL();c.width=0;
  return {name:f.name,events:f.events,points:f.points,png};
 });
 return {version:1,name:data.name,custom:data.custom,ability:data.ability,fps:data.fps,loop:data.loop,direction:data.direction,frames};
}
function crop(img,i,sourceFrame=clip.frames[i]){
 const sourceW=img.width,sourceH=img.height;
 let left=0,top=0,right=sourceW,bottom=sourceH;
 if($('trim').checked){
  const c=surface(sourceW,sourceH),g=c.getContext('2d');
  g.drawImage(img,0,0);
  const rgba=g.getImageData(0,0,sourceW,sourceH).data;
  const base=sourceFrame.points.find(p=>p.id==='feet')||{x:.5,y:.5};
  left=Math.min(sourceW-1,Math.floor(base.x*sourceW));
  top=Math.min(sourceH-1,Math.floor((1-base.y)*sourceH));
  right=left+1;bottom=top+1;
  for(let y=0,k=3;y<sourceH;y++)for(let x=0;x<sourceW;x++,k+=4){
   if(!rgba[k])continue;
   if(x<left)left=x;if(x>=right)right=x+1;
   if(y<top)top=y;if(y>=bottom)bottom=y+1;
  }
  c.width=0;
 }
 return {sourceW,sourceH,left,top,w:right-left,h:bottom-top,i};
}
const align=n=>Math.ceil(n/4)*4;
// Try several bin widths and different orderings. Split all intersecting free rectangles.
function pack(rects,pad,limit){
 const items=rects.map(r=>({i:r.i,w:align(r.w+2*pad),h:align(r.h+2*pad)}));
 const min=Math.max(...items.map(a=>a.w)),area=items.reduce((s,a)=>s+a.w*a.h,0);
 let best=null;
 if(area>limit*limit||min>limit||items.some(a=>a.h>limit))return null;
 const widths=new Set([limit,min,align(Math.sqrt(area)),...items.slice(0,10).map(a=>a.w*2)]);
 const samples=items.length<=24?96:items.length<=80?24:8;
 for(let j=1;j<samples;j++)widths.add(align(min+(limit-min)*j/samples));
 const orders=[r=>r.w*r.h,r=>r.h,r=>r.w];
 if(items.length<=24){
  orders.push(r=>-r.i,r=>-r.h);
  for(const order of orders){
   let sum=0;
   for(const item of [...items].sort((a,b)=>order(b)-order(a)))widths.add(sum+=item.w);
  }
 }
 for(const score of orders){
  items.sort((a,b)=>score(b)-score(a));
  for(const width of widths){
   if(width>limit||width*limit<area)continue;
   let free=[{x:0,y:0,r:width,b:limit}],w=0,h=0;
   const result=[];
   for(const item of items){
    let choice=null,cost=Infinity;
    for(const f of free){
     const dx=f.r-f.x-item.w,dy=f.b-f.y-item.h;
     if(dx<0||dy<0)continue;
     const value=Math.min(dx,dy)*10000+Math.max(dx,dy);
     if(value<cost){choice=f;cost=value}
    }
    if(!choice)break;
    const {x,y}=choice,r=x+item.w,b=y+item.h;
    result[item.i]={...rects[item.i],x:x+pad,y:y+pad};
    w=Math.max(w,r);h=Math.max(h,b);
    free=splitSpace(free,x,y,r,b);
   }
   if(result.filter(Boolean).length===items.length&&(!best||w*h<best.w*best.h))best={w,h,result};
  }
 }
 return best;
}
// Canonicalize decoded pixels using the same canvas and encoder as the export.
// Source filenames, PNG metadata, marker positions and event lists are not keys.
function pixelKey(img,left,top,w,h){
 const c=surface(w,h);
 c.getContext('2d').drawImage(img,left,top,w,h,0,0,w,h);
 const key=c.toDataURL('image/png');
 c.width=0;
 if(key==='data:,')throw Error('Unable to compare image pixels.');
 return key;
}
function frameIndex(){
 const keys=new Map(),unique=[];
 function add(img,source,target,clipKey,position){
  const rect=crop(img,0,source);
  const use=$('reuse').checked;
  const key=use?pixelKey(img,0,0,img.width,img.height):null;
  let item=use&&keys.get(key);
  if(!item){
   item={source,rect,refs:[]};
   unique.push(item);
   if(use)keys.set(key,item);
  }else{
   // Include every pivot in the shared crop, even when it lies in empty space.
   const a=item.rect;
   const right=Math.max(a.left+a.w,rect.left+rect.w);
   const bottom=Math.max(a.top+a.h,rect.top+rect.h);
   a.left=Math.min(a.left,rect.left);a.top=Math.min(a.top,rect.top);
   a.w=right-a.left;a.h=bottom-a.top;
  }
  item.refs.push({target,clipKey,position});
 }
 return {add,unique};
}
function setPlacement(item,x,y,page){
 for(const {target,position} of item.refs)target.rect={...item.rect,x,y,i:position,page};
}
function splitSpace(free,x,y,r,b){
 const next=[];
 for(const f of free){
  if(f.x>=r||f.r<=x||f.y>=b||f.b<=y){next.push(f);continue}
  if(f.x<x)next.push({...f,r:x});
  if(f.r>r)next.push({...f,x:r});
  if(f.y<y)next.push({...f,b:y});
  if(f.b>b)next.push({...f,y:b});
 }
 return next.filter((a,k)=>!next.some((q,j)=>j!==k&&q.x<=a.x&&q.y<=a.y&&q.r>=a.r&&q.b>=a.b&&
   (j<k||q.x<a.x||q.y<a.y||q.r>a.r||q.b>a.b)));
}
// Try all open pages before allocating another. Minimize page count, then GPU area.
function planPages(items,pad,limit){
 const cells=items.map(item=>({item,w:align(item.rect.w+2*pad),h:align(item.rect.h+2*pad)}));
 for(const cell of cells)if(Math.max(cell.w,cell.h)>limit)
  throw Error(cell.item.source.name+' exceeds the page limit. Increase Maximum side.');
 let best=null;
 for(const score of [c=>c.w*c.h,c=>c.h,c=>c.w,c=>Math.max(c.w,c.h)]){
  const pages=[];
  for(const cell of [...cells].sort((a,b)=>score(b)-score(a))){
   let cost=Infinity,page,x=0,y=0;
   for(const candidate of pages)for(const f of candidate.free){
    const dx=f.r-f.x-cell.w,dy=f.b-f.y-cell.h;
    if(dx<0||dy<0)continue;
    const value=Math.min(dx,dy)*10000+Math.max(dx,dy);
    if(value<cost){page=candidate;cost=value;x=f.x;y=f.y}
   }
   if(!page){
    page={free:[{x:0,y:0,r:limit,b:limit}],w:0,h:0,placed:[]};
    pages.push(page);
   }
   const r=x+cell.w,b=y+cell.h;
   page.free=splitSpace(page.free,x,y,r,b);
   page.w=Math.max(page.w,r);page.h=Math.max(page.h,b);
   page.placed.push({item:cell.item,x:x+pad,y:y+pad});
  }
  const area=pages.reduce((sum,p)=>sum+p.w*p.h,0);
  if(!best||pages.length<best.pages.length||(pages.length===best.pages.length&&area<best.area))
   best={pages,area};
 }
 for(const p of best.pages){
  if(p.placed.length>96)continue; // Bound extra optimization work, never split a valid page.
  const compact=pack(p.placed.map(({item},i)=>({...item.rect,i})),pad,limit);
  if(compact&&compact.w*compact.h<p.w*p.h){
   p.w=compact.w;p.h=compact.h;
   p.placed.forEach((entry,i)=>{entry.x=compact.result[i].x;entry.y=compact.result[i].y});
  }
 }
 return best.pages;
}
function blit(g,img,{left,top,x,y,w,h}){
 g.drawImage(img,left,top,w,h,x,y,w,h);
 if(!$('bleed').checked)return;
 for(const dx of [-1,0,1])for(const dy of [-1,0,1]){
  if(!dx&&!dy)continue;
  const a=dx?1:w,b=dy?1:h;
  g.drawImage(img,left+(dx>0?w-1:0),top+(dy>0?h-1:0),a,b,
   x+(dx>0?w:dx),y+(dy>0?h:dy),a,b);
 }
}
let packed=null;
const mb=n=>(n/1048576).toFixed(2)+' MiB';
function renderAtlas(){
 packed=null;
 const sheet=$('sheet');
 sheet.classList.remove('full');sheet.width=1;sheet.height=1;
 $('atlasSave').disabled=$('sheetSave').disabled=true;
 try{
  const pool=frameIndex();
  const frames=clip.frames.map(({name,events,points})=>({name,events,points}));
  images.forEach((img,i)=>pool.add(img,clip.frames[i],frames[i],unityName(clip),i));
  const rects=pool.unique.map(({rect},i)=>({...rect,i}));
  const layout=pack(rects,+$('pad').value,+$('limit').value);
  if(!layout)throw Error('The frames do not fit. Increase the maximum side or split the sequence. Resolution is unchanged.');
  const {w,h,result}=layout;
  sheet.width=w;sheet.height=h;
  const g=sheet.getContext('2d',{willReadFrequently:true});
  result.forEach((r,i)=>{
   const item=pool.unique[i];
   setPlacement(item,r.x,r.y,0);
   blit(g,images[item.refs[0].position],r);
  });
  const atlas=sheet.toDataURL();
  if(atlas==='data:,')throw Error('The browser could not generate the texture.');
  const pixels=w*h,source=images.reduce((sum,img)=>sum+img.width*img.height,0);
  const prior=clip.sheetW*clip.sheetH;
  const delta=((pixels/(prior||source)-1)*100).toFixed(1);
  const format=$('format').value;
  packed={...clip,version:2,unityName:unityName(clip),name:clip.name.trim()||'animation',format,atlas,
   frames};
  $('stats').textContent=[w+' × '+h+' px · '+frames.length+' frames',
   result.length+' packed · '+(frames.length-result.length)+' reused',
   (delta>0?'+':'')+delta+' % area vs. '+(prior?'original sheet':'separate PNGs'),
   'PNG on disk · '+mb(atob(atlas.split(',')[1]).length),
   'GPU RGBA32 · '+mb(pixels*4),'GPU BC3 · '+mb(pixels)].join('\n');
  $('atlasSave').disabled=$('sheetSave').disabled=false;
 }catch(e){$('stats').textContent=e.message}
}
$('atlasOpen').onclick=async()=>{await ready;if(busy)return;pause();$('atlas').showModal();renderAtlas()};
$('back').onclick=()=>$('atlas').close();
$('sheet').onclick=()=>$('sheet').classList.toggle('full');
for(const id of ['trim','limit','pad','bleed','format','reuse'])$(id).onchange=renderAtlas;
function downloadAtlas(png){
 if(!packed)return;
 const blob=png?null:new Blob([JSON.stringify(packed)],{type:'application/octet-stream'});
 if(blob&&blob.size>100*1024*1024){$('stats').textContent='File exceeds 100 MB. Split the sequence.';return}
 const a=document.createElement('a');
 a.href=png?packed.atlas:URL.createObjectURL(blob);
 a.download=unityName(packed)+'_atlas.'+(png?'png':'capclip');
 a.click();if(blob)setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
$('atlasSave').onclick=()=>downloadAtlas(false);
$('sheetSave').onclick=()=>downloadAtlas(true);

// The character preview and download always use the same generated textures.
let prepared=null;
function clearPreview(){
 prepared=null;
 $('pages').replaceChildren();$('report').textContent='';
 $('duplicates').hidden=true;$('duplicates').open=false;
 $('duplicates').querySelector('ul').replaceChildren();
}

const packingControls=['limit','pad','bleed','trim','format','reuse'];
for(const id of packingControls){
 const label=$(id).closest('label').cloneNode(true);
 const field=label.querySelector('input,select');
 field.id='bundle_'+id;
 field.onchange=()=>{
  if(field.type==='checkbox')$(id).checked=field.checked;else $(id).value=field.value;
  projectChanged();clearPreview();
 };
 $('packing').append(label);
}
$('exportProject').onclick=()=>{
 if(busy||!clip)return;
 pause();
 for(const id of packingControls){
  const target=$('bundle_'+id);
  if(target.type==='checkbox')target.checked=$(id).checked;else target.value=$(id).value;
 }
 clearPreview();
 $('summary').textContent=projectInfo().name+' · '+$('profile').value+' · '+bank.length+' clips · '+
 bank.filter(c=>c.done).length+' ready. All clips, including drafts, will be exported.';
 $('bundle').showModal();
};
$('closeBundle').onclick=()=>$('bundle').close();
$('bundle').oncancel=e=>{if(busy)e.preventDefault()};
$('bundle').onclose=clearPreview;
function pagePreview(sheet,n,placed){
 const figure=document.createElement('figure'),img=new Image(),caption=document.createElement('figcaption');
 const labels=new Set(placed.flatMap(({item})=>item.refs.map(ref=>ref.clipKey)));
 img.src=sheet.toDataURL();
 if(img.src==='data:,')throw Error('Unable to encode atlas.');
 img.alt='Atlas page '+(n+1);
 caption.textContent='Page '+(n+1)+' · '+sheet.width+' × '+sheet.height+' · '+placed.length+' packed';
 const list=document.createElement('small');list.textContent=[...labels].join(' · ');
 const link=document.createElement('a');link.href=img.src;
 link.download=(slug(projectInfo().name)||'character')+'_atlas_'+(n+1)+'.png';
 link.textContent='Download PNG ↓';
 figure.append(img,caption,list,link);$('pages').append(figure);
 return img.src;
}
function showDuplicates(unique){
 const rows=unique.filter(u=>u.refs.length>1);
 if(!rows.length)return;
 const details=$('duplicates');details.hidden=false;
 details.querySelector('summary').textContent='Shared drawings ('+rows.length+')';
 const list=details.querySelector('ul');
 for(const {refs} of rows){
  const row=document.createElement('li');
  row.textContent=refs.map(r=>r.clipKey+' #'+(r.position+1)).join(' · ');
  list.append(row);
 }
}
async function buildCharacter(){
 const keys=new Set(),format=$('format').value;
 const output={...projectInfo(),format,pages:[],clips:[]};
 const pool=frameIndex();
 let count=0,pixels=0;
 for(const c of bank){
  validate(c);
  const key=unityName(c);
  if(keys.has(key))throw Error('Duplicate clip “'+key+'”. Change its direction, animation or ability ID.');
  keys.add(key);
  const frames=[];
  for(const source of c.frames){
   const target={name:source.name,points:source.points,events:source.events};
   const img=await decode(source.png);
   pool.add(img,source,target,key,frames.length);
   frames.push(target);
   if(++count%16===0){
    $('report').textContent='Checking frames… '+count;
    await new Promise(resolve=>setTimeout(resolve,0));
   }
  }
  output.clips.push({version:2,name:c.name,custom:c.custom,direction:c.direction,unityName:key,ability:c.ability||'',fps:c.fps,loop:c.loop,frames});
 }
 const pages=planPages(pool.unique,+$('pad').value,+$('limit').value);
 for(const {placed,w,h} of pages){
  const sheet=surface(w,h),g=sheet.getContext('2d');
  const page=output.pages.length;
  $('report').textContent='Rendering atlas '+(page+1)+' of '+pages.length+'…';
  for(const {item,x,y} of placed){
   setPlacement(item,x,y,page);
   blit(g,await decode(item.source.png),{...item.rect,x,y});
  }
  output.pages.push(pagePreview(sheet,page,placed));pixels+=w*h;sheet.width=0;
 }
 showDuplicates(pool.unique);
 $('report').textContent=count+' frames · '+pool.unique.length+' packed · '+(count-pool.unique.length)+
  ' reused · '+pages.length+' atlas page'+(pages.length===1?'':'s')+' · '+mb(pixels*(format==='bc3'?1:4))+' estimated GPU memory.';
 return output;
}
async function prepareCharacter(download){
 if(busy)return;
 busy=true;
 $('bundle').querySelectorAll('button,select,input').forEach(el=>el.disabled=true);
 try{
  if(!prepared){
   clearPreview();$('report').textContent='Packing frames…';
   prepared=await buildCharacter();
  }
  if(download)exportFile(prepared,'.capcharacter');
 }catch(e){clearPreview();$('report').textContent=e.message}
 finally{busy=false;$('bundle').querySelectorAll('button,select,input').forEach(el=>el.disabled=false)}
}
$('previewPages').onclick=()=>prepareCharacter(false);
$('build').onclick=()=>prepareCharacter(true);

// The playground reads the current bank, keeping its simulation separate from editor playback.
;(()=>{
 const dialog=$('practice'), arena=$('arena'), g=arena.getContext('2d');
 const dirs=['right','upRight','up','upLeft','left','downLeft','down','downRight'];
 const keys=new Set(), clamp=(n,l,h)=>Math.min(h,Math.max(l,n));
 const unit=(x,y)=>{const d=Math.hypot(x,y)||1;return {x:x/d,y:y/d}};
 const hero={x:0,y:0},target={x:0,y:0};
 let art,zoom,pose,aim,mouse,drag,paused,attack,shots,fx,hits,taken,clock,reply,previous,request,padDown;
 const current=()=>pose.c.frames[pose.i];
 const choice=() => bank[+$('pgClip').value];
 const info=text=>{$('pgEvent').textContent=text};
 function resolve(name,ability='',facing=aim){
  const sector=(Math.round(Math.atan2(-facing.y,facing.x)*4/Math.PI)+8)%8;
  const cost=i=>Math.min(Math.abs(i-sector),8-Math.abs(i-sector))*3;
  let best=null,score=Infinity;
  for(const c of bank){
   if(c.name!==name||(c.ability||'')!==ability)continue;
   const d=dirs.indexOf(c.direction),mirror=d>=0&&cost((12-d)%8)+1<cost(d);
   const value=d<0?1:mirror?cost((12-d)%8)+1:cost(d);
   if(value<score){best={c,mirror};score=value}
  }
  return best;
 }
 function movePose(speed,facing=aim){
  const name=speed>200?'Run':speed?'Walk':'Idle';
  const next=resolve(name,'',facing)||(speed&&resolve(name==='Run'?'Walk':'Run','',facing))||resolve('Idle','',facing);
  const fallback=next||resolve(clip.name,clip.ability||'');
  if(!pose||pose.c!==fallback.c||attack){
   pose={...fallback,i:0,t:0};
  }else pose.mirror=fallback.mirror;
  pose.still=!next;
  attack=null;
 }
 function geometry(){
  const f=current(),img=art.get(pose.c)[pose.i],w=img.width*zoom,h=img.height*zoom;
  const marks=Object.fromEntries(f.points.map(p=>[p.id,p]));
  const base=marks.feet||{x:.5,y:0},sign=pose.mirror?-1:1;
  function point(p){return {x:hero.x+sign*(p.x-base.x)*w,y:hero.y-(p.y-base.y)*h}}
  const b=marks.box;
  const box=b&&{...point({x:b.x+(pose.mirror?b.w:0),y:b.y+b.h}),w:b.w*w,h:b.h*h};
  return {img,w,h,sign,base,marks,point,box};
 }
 function burst(p,color,r=32){fx.push({...p,color,r,t:0})}
 function hit(){
  hits++;burst(target,'#fff2a9',62);
 }
 function release(){
  const {point,marks}=geometry();
  const start=marks.nozzle?point(marks.nozzle):{x:hero.x,y:hero.y-55};
  const dir=attack.to?unit(attack.to.x-start.x,attack.to.y-start.y):attack.dir;
  burst(start,'#b2fcff');
  if(attack.effect==='shot')shots.push({...start,vx:dir.x*475,vy:dir.y*475});
  else{
   fx.push({...start,color:'#ffdf8e',r:116,t:0,angle:Math.atan2(dir.y,dir.x)});
   const x=target.x-start.x,y=target.y-start.y,d=Math.hypot(x,y);
   if(d<=148&&(d<34||x*dir.x+y*dir.y>=.5*d))hit();
  }
  const trigger=attack.trigger;
  info((trigger<0?'Immediate · Trigger missing':attack.key+' · Frame '+(trigger+1))+
   (marks.nozzle?' · Origin marked':' · No Origin, using center'));
 }
 function perform(){
  if(attack||!dialog.open)return;
  const c=choice(),key=$('pgTrigger').value.trim()||'fire';
  const selected=resolve(c.name,c.ability||'');
  pose={...selected,i:0,t:0};
  attack={dir:aim,to:mouse,key,effect:$('pgEffect').value,trigger:pose.c.frames.findIndex(f=>f.events.includes(key))};
  if(attack.trigger<=0)release();
  else info('Waiting for '+key+' · Frame '+(attack.trigger+1));
 }
 function animate(dt){
  if(pose.still)return;
  pose.t+=dt*pose.c.fps;
  while(pose.t>=1-1e-8){
   pose.t=Math.max(0,pose.t-1);
   if(++pose.i===pose.c.frames.length){
    if(attack){movePose(0);return}
    if(!pose.c.loop){pose.i--;pose.still=true;return}
    pose.i=0;
   }
   if(attack&&pose.i===attack.trigger)release();
  }
 }
 function reset(){
  forest=$('pgMap').value==='forest';
  if(forest)ground??=terrain();else range??=clearing();
  Object.assign(hero,forest?{x:900,y:722}:{x:260,y:335});
  Object.assign(target,{x:hero.x+435,y:hero.y-57});
  follow();
  aim={x:1,y:0};mouse=drag=attack=pose=null;hits=taken=clock=0;reply=1;
  shots=[];fx=[];keys.clear();padDown=false;movePose(0);freeze(false);
  info(forest?'Follow the trail east to the giant tree. Reset returns to the cottage.':'Drag the target to line up a shot. Changes here stay in the preview.');
 }
 function freeze(value){
  paused=value;$('pgPause').textContent=paused?'Resume':'Pause';
  keys.clear();previous=performance.now();
 }
 function update(dt,step=false){
  clock+=dt;
  if(!step){
   const pad=controller;
   const axis=i=>Math.abs(pad?.axes[i])>.18?pad.axes[i]:0;
   const key=(a,b)=>Number(keys.has(a)||keys.has(b));
   let x=key('KeyD','ArrowRight')-key('KeyA','ArrowLeft')+axis(0);
   let y=key('KeyS','ArrowDown')-key('KeyW','ArrowUp')+axis(1);
   const run=keys.has('ShiftLeft')||keys.has('ShiftRight')||pad?.buttons[4]?.pressed;
   const speed=(x||y)?(run?265:150):0,dir=unit(x,y);
   const nx=clamp(hero.x+dir.x*speed*dt,forest?164:65,forest?world.w-150:895);
   const ny=clamp(hero.y+dir.y*speed*dt,forest?258:155,forest?world.h-155:501);
   if(!blocked(nx,hero.y,17))hero.x=nx;
   if(!blocked(hero.x,ny,17))hero.y=ny;
   follow();
   if(axis(2)||axis(3)){aim=unit(axis(2),axis(3));mouse=null}
   else if(mouse)aim=unit(mouse.x-hero.x,mouse.y-hero.y+55);
   else if(speed)aim=dir;
   const fire=!!pad?.buttons[7]?.pressed;
   if(fire&&!padDown)perform();
   padDown=fire;
   if(!attack)movePose(speed,speed?dir:aim);
  }
  animate(dt);
  const {box,marks,point}=geometry();
  if($('pgReturn').checked&&(reply-=dt)<=0){
   const d=unit(hero.x-target.x,hero.y-55-target.y);
   shots.push({...target,vx:d.x*300,vy:d.y*300,incoming:true});reply=1.6;
  }
  shots=shots.filter(s=>{
   s.x+=s.vx*dt;s.y+=s.vy*dt;
   if(blocked(s.x,s.y+55,6)){burst(s,"#e3c078");return false}
   if(!s.incoming&&Math.hypot(s.x-target.x,s.y-target.y)<44){hit();return false}
   if(s.incoming&&box&&Math.hypot(s.x-clamp(s.x,box.x,box.x+box.w),s.y-clamp(s.y,box.y,box.y+box.h))<=9){
    taken++;burst(marks.impact?point(marks.impact):s,'#ff8b76',55);return false;
   }
   return (s.vx||s.vy)&&s.x>-20&&s.y>-20&&s.x<(forest?world.w:960)+20&&s.y<(forest?world.h:540)+20;
  });
  fx=fx.filter(f=>(f.t+=dt)<.34);
 }
 function oval(c,x,y,w,h,fill){
  c.fillStyle=fill;c.beginPath();c.ellipse(x,y,w,h,0,0,Math.PI*2);c.fill();
 }
 function clearing(){
  const scene=surface(960,540),c=scene.getContext('2d');
  let seed=52;
  const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647};
  const wash=c.createRadialGradient(480,300,40,480,300,550);
  wash.addColorStop(0,'#859d68');wash.addColorStop(.68,'#527c59');wash.addColorStop(1,'#244b42');
  c.fillStyle=wash;c.fillRect(0,0,960,540);
  c.save();c.translate(480,300);c.scale(1,.55);c.rotate(Math.PI/4);
  c.strokeStyle='#faffbc20';c.lineWidth=1.4;
  for(let i=-800;i<=800;i+=80){
   c.beginPath();c.moveTo(-800,i);c.lineTo(800,i);c.moveTo(i,-800);c.lineTo(i,800);c.stroke();
  }
  c.restore();
  for(let i=0;i<300;i++){
   const x=rand()*960,y=rand()*540;
   oval(c,x,y,rand()*9+1,2,rand()>.5?'#163d3026':'#eefaa52a');
   if(i%6===0){
    c.strokeStyle='#436742';c.lineWidth=2;c.beginPath();c.moveTo(x-5,y-5);c.lineTo(x,y);c.lineTo(x+3,y-8);c.stroke();
    if(i%12===0)oval(c,x+3,y-8,3,2,'#ffde87');
   }
  }
  for(let i=0;i<30;i++){
   const x=i*36-20,y=48+rand()*48;
   oval(c,x+10,y,48,12,'#143c353d');
   c.fillStyle='#433e32';c.fillRect(x-9,y-95,18,96);
   for(let j=0;j<3;j++){
    const w=47-j*8,b=y-18-j*30;
    c.fillStyle=['#163b37','#205046','#31644f'][j];
    c.beginPath();c.moveTo(x-w,b);c.quadraticCurveTo(x,b+17,x+w,b);c.lineTo(x,b-83);c.fill();
   }
  }
  for(let i=0;i<85;i++){
   const x=rand()*960,y=544+rand()*18;
   oval(c,x,y,rand()*44+13,12+rand()*23,rand()<.5?'#254e3d':'#1b4238');
   oval(c,x-6,y-21,5,2,'#659361');
  }
  return scene;
 }
 // Project the forest's X/Z coordinates onto the ground plane. All sprites use a bottom anchor.
 const view={x:0,y:0},world={w:2592,h:1260},props=[];
 let forest=false,skin=null,ground,range;
 function add(kind,x,z,height,radius=0){
  const item={kind,x:900+x*54,y:600-z*32,h:height*54,rx:radius*54,ry:radius*32};
  if(kind==='house')item.ry=22;
  props.push(item);
 }
 add('house',0,.8,4.65,2.4);
 add('giant',22,1.5,7.6,2.35);
 for(const [x,z] of [[-10,11],[8,10],[12,1],[-8,-11],[18,-9],[-5,2.8],[5,3.8],[-6.8,-1.2],[10,-6],[16,7],[27,3],[21,-10],[-11,-3],[3,-12]])
  add('tree',x,z,3.7,.46);
 for(const [x,z] of [[-9,5.5],[9,6],[-8.5,-7.5],[9,-9],[13,-1.5]])add('totem',x,z,1.4,.27);
 for(const [x,z] of [[-9.5,6.5],[9.8,6.8],[14.8,4.2],[-10,-7],[18,-7.5],[4.3,-.4],[-4.8,-5.8]])
  add('stone',x,z,.55,.42);
 for(const [x,z] of [[-14,3.6],[12.8,-11.5],[.4,-10.7],[7,1.4]])add('log',x,z,.76);
 for(const [x,z] of [[-5.8,-.6],[5.9,1.9],[2.35,-4.15],[-2.6,.3],[2.4,-8.1],[18,-2],[24,0]])add('caps',x,z,.55);
 let seed=543;
 const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647};
 for(const [x,z] of [[-5.5,-6.8],[6.4,-6.1],[-7.5,5.8],[7.5,7.1],[-7,-6],[7.5,-7],[14,5],[-3.8,-9.2],[4.5,-9.4],[18.2,2.3],[25,-2],[-3,1.7],[3,1.6],[17,-6],[-12,-10],[-9,7],[10,9],[26,8],[15,-12]]){
  add('bush',x,z,1.05);add('fern',x-.63,z-.28,.75);add('leaf',x+.6,z-.37,.7);
 }
 for(let i=0;i<45;i++){
  const x=i*1.06-16;
  add('tree',x,12+rand()*3,3+rand()*2);
  add('tree',x,-17-rand()*3,3+rand()*2);
 }
 for(let i=0;i<23;i++)for(const x of [-15,30])add('tree',x+rand(),i*1.45-18,3+rand()*2);
 props.sort((a,b)=>a.y-b.y);
 const solids=props.filter(p=>p.rx);
 function blocked(x,y,pad=0){
  return forest&&solids.some(p=>{
   const dx=(x-p.x)/(p.rx+pad),dy=(y-p.y+p.ry)/(p.ry+pad*.6);
   return p.kind==='house'?Math.abs(dx)<1&&Math.abs(dy)<1:dx*dx+dy*dy<1;
  });
 }
 function follow(){
  // Leave more room ahead on the south trail without hiding the cottage at spawn.
  const anchor=clamp(428-(hero.y-722)*.7,315,428);
  const x=forest?clamp(hero.x-385,0,world.w-960):0,y=forest?clamp(hero.y-anchor,0,world.h-540):0;
  if(mouse)mouse={x:mouse.x+x-view.x,y:mouse.y+y-view.y};
  view.x=x;view.y=y;
 }
 function terrain(){
  const scene=surface(world.w,world.h),c=scene.getContext('2d');
  c.fillStyle='#73955b';c.fillRect(0,0,world.w,world.h);
  for(let i=0;i<220;i++){
   const x=rand()*world.w,y=rand()*world.h,r=90+rand()*285;
   const wash=c.createRadialGradient(x,y,0,x,y,r);
   wash.addColorStop(0,i%2?'#124b4780':'#e0d7716b');wash.addColorStop(1,'#78945400');
   c.fillStyle=wash;c.fillRect(x-r,y-r,r*2,r*2);
  }
  const doorway=skin?'M985 554 Q967 656 1000 712':'M898 554 Q870 655 1000 712';
  const path=new Path2D(doorway+' C1230 790 1380 613 1630 716 S1930 643 2100 667 S2380 750 2600 560 M997 710 C710 714 500 568 310 717 T-80 830 M955 699 C1080 861 709 948 898 1300 M1590 705 Q1370 515 1580 338 T1800 0');
  c.lineCap='round';
  for(const [width,color] of [[96,'#75784544'],[82,'#c6ab6d99'],[65,'#d1b478'],[43,'#e0c08799']]){
   c.strokeStyle=color;c.lineWidth=width;c.stroke(path);
  }
  for(let i=0;i<10800;i++){
   const x=rand()*world.w,y=rand()*world.h;
   const road=c.isPointInStroke(path,x,y);
   oval(c,x,y,1+rand()*7,1+rand()*1.8,i%2?'#ffe6913d':'#233f3929');
   if(road||i%5)continue;
   c.strokeStyle='#315f3d88';c.lineWidth=1.6;c.beginPath();c.moveTo(x-4,y-6);c.lineTo(x,y);c.lineTo(x+2,y-8);c.stroke();
   if(i%15===0)oval(c,x+2,y-8,2.5,2,['#ffdb80','#fff6d5','#e9956c'][i%7%3]);
  }
  for(const p of props){
   const w=p.kind==='house'?158:p.kind==='giant'?188:p.h*.36;
   oval(c,p.x+6,p.y,w,w*.22,'#183e3645');
   oval(c,p.x+3,p.y,w*.64,w*.15,'#17352c54');
  }
  return scene;
 }
 function illustration(kind){
  const c=surface(400,320),b=c.getContext('2d');
  b.translate(200,318);b.lineJoin='round';b.lineCap='round';
  function path(d,col,stroke='#382d2c',width=5){
   const shape=new Path2D(d);b.fillStyle=col;b.fill(shape);
   if(stroke){b.lineWidth=width;b.strokeStyle=stroke;b.stroke(shape)}
  }
  function bar(x,y,w,h,col){b.fillStyle=col;b.fillRect(x,y,w,h)}
  function line(x,y,X,Y,col,w){
   b.beginPath();b.moveTo(x,y);b.lineTo(X,Y);b.lineWidth=w;b.strokeStyle=col;b.stroke();
  }
  function circle(x,y,r,col){oval(b,x,y,r,r,col)}
  if(kind==='house'){
   path('M-143 -14L-149 -162L-15 -243L138 -171L148 -17Q6 8 -143 -14Z','#ebc586');
   path('M-143 -15L-148 -163L135 -171L143 -129L-12 -144L-97 -102L-98 -7Z','#af6b4c',null);
   path('M-139 -12L-139 -42L145 -43L148 -17Q0 5 -139 -12Z','#896452');
   for(let i=-130;i<135;i+=30)line(i,-39,i-3,-15,'#583f37',3);
   path('M73 -194L80 -286L111 -283L108 -193Z','#b96145');
   path('M72 -279L70 -295L119 -292L118 -274Z','#df8551');
   path('M-184 -143Q-141 -173 -93 -268L75 -259Q111 -191 180 -142Q88 -117 -184 -143Z','#863d38');
   for(let i=0;i<5;i++){
    const y=-259+i*23;
    path('M'+(-88-i*17)+' '+y+' q84 -9 '+(164+i*33)+' 2 l21 23 q-120 16 '+(-201-i*33)+' -1Z',i%2?'#ae4b37':'#c55c3c','#723431',3);
    for(let j=0;j<6;j++)line(-74-i*15+j*(27+5*i),y+3,-78-i*15+j*(28+5*i),y+17,'#8e4136',3);
   }
   path('M-107 -13L-108 -164L-26 -288L60 -161L63 -9Z','#ffdb98');
   path('M-152 -142Q-97 -193 -31 -309Q34 -199 104 -145L72 -136L-30 -256L-120 -133Z','#70382d');
   path('M-157 -155Q-111 -195 -32 -313Q31 -215 105 -156L89 -147Q16 -200 -31 -282Q-100 -177 -144 -142Z','#dd7144');
   for(const x of [-102,54])line(x,-148,x+3,-12,'#69412d',12);
   line(-102,-140,54,-140,'#714632',10);
   circle(-25,-188,31,'#664330');circle(-25,-188,23,'#ffb54b');
   for(const [x,y] of [[-25,-188],[99,-85],[-123,-87]]){
    if(x!==-25){bar(x-22,y-29,44,57,'#58382b');bar(x-17,y-23,34,45,'#ffbe56')}
    line(x-20,y,x+20,y,'#78412e',5);line(x,y-23,x,y+22,'#78412e',5);
   }
   path('M-68 -5L-68 -78C-68 -139 20 -138 20 -78L20 -5Z','#81503a');
   for(let i=-55;i<18;i+=14)line(i,-93,i,-9,'#543931',3);
   circle(3,-53,6,'#ffcf5e');
   path('M-84 -10L31 -11L45 -2L-95 -2Z','#baa486');
   for(const x of [-137,126]){
    circle(x,-26,24,'#36543b');circle(x-13,-30,16,'#67924a');circle(x+3,-45,12,'#91a747');
    circle(x,-37,5,'#ef7145');circle(x+12,-20,5,'#f9ba62');
   }
  }else if(kind==='tree'||kind==='giant'){
   if(kind==='tree')b.scale(.69,1);
   path('M-83 -4Q-23 -16 -32 -143L-104 -205L-87 -216L-9 -156L22 -236L47 -239L19 -123L97 -175L110 -155L35 -94Q33 -23 91 -6L27 -12L4 -2L-28 -18Z','#674637');
   path('M-59 -8Q-13 -19 -16 -145Q22 -98 4 -64L1 -12L-17 -35Z','#a26842',null);
   oval(b,14,-78,12,22,'#412f2a');
   for(let i=0;i<3;i++){
    const y=-173-i*52,r=68-i*5;
    for(let j=-2+i;j<=2-i;j++){
     const x=j*(55-i*8),yy=y+Math.sin(j*7)*9;
     circle(x,yy,r,'#203e32');circle(x,yy-5,r-3,['#235344','#326843','#538343'][i]);
     circle(x-16,yy-19,r*.62,['#366b44','#508346','#759946'][i]);
     for(let k=0;k<7;k++)oval(b,x-40+k*11,yy-31+Math.sin(k*9+j)*17,6,3,'#c8d86069');
    }
   }
  }else if(kind==='totem'){
   path('M-64 -8L-71 -298L-6 -250L74 -297L54 -8Z','#684336');
   path('M-65 -233L3 -195L69 -233L40 -145L-41 -144Z','#d9995e');
   for(const x of [-32,32]){circle(x,-192,22,'#45312b');circle(x,-190,10,'#fcd567')}
   path('M-22 -168L23 -168L0 -124Z','#ec8140');
   for(let y=-99;y<-20;y+=31)line(-53,y,49,y+7,'#cf7251',14);
  }else if(kind==='caps'){
   for(const [x,y,s] of [[-80,-96,.75],[52,-191,1],[115,-52,.48]]){
    bar(x-30*s,y,60*s,-y,'#ffebbd');oval(b,x,y,106*s,85*s,'#bd4435');
    circle(x-45*s,y-26*s,19*s,'#fff5ce');circle(x+32*s,y+20*s,13*s,'#fff5ce');
   }
  }else if(kind==='stone'){
   path('M-188 -32L-146 -221L-16 -288L152 -208L193 -33L61 -5Z','#586663','#334947',12);
   path('M-146 -221L-16 -288L152 -208L16 -142Z','#a4b097',null);
  }else if(kind==='log'){
   bar(-190,-260,350,241,'#774830');oval(b,150,-140,48,121,'#d99856');
   for(let i=0;i<4;i++)line(-172,-230+i*54,90,-224+i*54,'#51372b',13);
  }else{
   for(let i=0;i<9;i++){
    const x=160*Math.sin(i*3.5),y=-267+Math.abs(x)*.8;
    path('M0 -4Q'+(x-72)+' -86 '+x+' '+y+'Q'+(x+85)+' -146 0 -4Z',i%2?'#3f7043':'#80a54b','#254c39',7);
   }
   if(kind==='bush')for(let i=0;i<9;i++)circle(115*Math.sin(i*1.8),-90+i%4*13,12,'#db6542');
  }
  return c;
 }
 const illustrated={};
 function scenery(front){
  if(!forest)return;
  for(const p of props){
   if((p.y>hero.y)!==front||p.x<view.x-300||p.x>view.x+1260||p.y<view.y||p.y-p.h>view.y+540)continue;
   const sprite=skin?.[p.kind]||(illustrated[p.kind]??=illustration(p.kind));
   const w=p.h*sprite.width/sprite.height*(p.kind==='log'&&!skin?2.6:1);
   const covers=who=>Math.abs(who.x-p.x)<w*.48&&who.y<p.y&&who.y>p.y-p.h-60;
   g.globalAlpha=((front&&covers(hero))||covers(target)) ? .35 : 1;
   g.drawImage(sprite,p.x-w/2,p.y-p.h,w,p.h);
   g.globalAlpha=1;
  }
 }
 async function readMap(file){
  if(file.size>24*1024*1024)throw Error('Map art must fit in 24 MB.');
  const data=JSON.parse(await file.text());
  if(data.version!==1||!Array.isArray(data.sheets)||data.sheets.length>12)throw Error('Invalid map art.');
  const sheets=[],next={};
  for(const png of data.sheets)sheets.push(await decode(png));
  for(const key of new Set(props.map(p=>p.kind))){
   const rect=data.props?.[key];
   if(!Array.isArray(rect)||rect.length!==5||!rect.every(Number.isInteger))throw Error('Missing map sprite: '+key);
   const [n,x,y,w,h]=rect,img=sheets[n];
   if(!img||x<0||y<0||w<1||h<1||x+w>img.width||y+h>img.height)throw Error('Invalid map sprite: '+key);
   const sprite=surface(w,h);
   sprite.getContext('2d').drawImage(img,x,img.height-y-h,w,h,0,0,w,h);
   next[key]=sprite;
  }
  return next;
 }
 function applyMap(next){
  skin=next;ground=null;
  $('pgMap').value='forest';
  $('pgMap').options[0].textContent='Grandma’s forest · Local art';
  if(dialog.open){reset();info('Local art loaded. Walk east to reach the giant tree.')}
 }
 $('pgCharacter').onclick=()=>$('file').click();
 window.openSelection=async list=>{
  const files=Array.from(list);
  if(!files.length||busy)return;
  const maps=files.filter(f=>/\.capmap$/i.test(f.name));
  const characters=files.filter(f=>!maps.includes(f));
  const playingHere=dialog.open;
  $('importNotice').hidden=true;
  if(playingHere)freeze(true);
  try{
   if(maps.length>1)throw Error('Choose one .capmap file.');
   const next=maps.length?await readMap(maps[0]):null;
   if(characters.length){
    if(!await importFiles(characters,false,'',playingHere&&!characters.some(f=>/\.(capstudio|capcharacter)$/i.test(f.name))?
     {name:characters[0].name.replace(/\.[^.]+$/,''),profile:$('profile').value}:null))return;
   }
   if(next)applyMap(next);
   if(playingHere||next)await startPractice();
  }catch(err){importError(err)}
 };
 $('pgLoad').onclick=()=>$('pgFile').click();
 $('pgFile').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  e.target.value='';$('pgLoad').disabled=true;
  try{applyMap(await readMap(file))}catch(err){info(err.message)}
  finally{$('pgLoad').disabled=false;arena.focus()}
 };
 $('pgMap').onchange=()=>{reset();arena.focus()};

 function drawArena(){
  g.save();g.translate(-view.x,-view.y);
  g.drawImage(forest?ground:range,view.x,view.y,960,540,view.x,view.y,960,540);
  scenery(false);
  for(let i=0;i<24;i++)oval(g,view.x+(i*157+clock*5)%960,view.y+110+i*83%390+Math.sin(clock+i)*9,2,2,'#fffeb880');
  const {img,sign,base,w,h,point,box,marks}=geometry();
  const start=marks.nozzle?point(marks.nozzle):{x:hero.x,y:hero.y-55};
  const cursor=attack?attack.to:mouse;
  const dir=cursor?unit(cursor.x-start.x,cursor.y-start.y):attack?.dir||aim;
  g.save();g.setLineDash([6,8]);g.lineWidth=2;g.strokeStyle='#fffdcef0';
  let reach=1050;
  if(forest)for(let d=0;d<1050;d+=7){
   if(blocked(start.x+dir.x*d,start.y+dir.y*d+55,6)){reach=d;break}
  }
  g.beginPath();g.moveTo(start.x,start.y);g.lineTo(start.x+dir.x*reach,start.y+dir.y*reach);g.stroke();g.restore();
  const {x,y}=target;
  oval(g,x,y+58,42,11,'#17301e60');
  g.fillStyle='#523628';g.fillRect(x-8,y,16,59);g.fillStyle='#b58249';g.fillRect(x-5,y,6,56);
  for(const [r,col] of [[38,'#4c392d'],[34,'#ffefc8'],[26,'#b63c39'],[18,'#ffefc8'],[10,'#bc3937']])oval(g,x,y,r,r,col);
  oval(g,hero.x,hero.y,43,11,'#1634255e');
  g.save();g.translate(hero.x,hero.y);g.scale(sign,1);
  g.drawImage(img,-base.x*w,-(1-base.y)*h,w,h);g.restore();
  scenery(true);
  if($('pgBoxes').checked){
   g.strokeStyle='#ff9ac0';g.lineWidth=2;
   if(box){g.fillStyle='#ff9ac01f';g.fillRect(box.x,box.y,box.w,box.h);g.strokeRect(box.x,box.y,box.w,box.h)}
   g.beginPath();g.arc(x,y,35,0,Math.PI*2);g.stroke();
  }
  if($('pgMarks').checked)for(const [id,,color] of tools){
   if(id==='box'||!marks[id])continue;
   const p=point(marks[id]);oval(g,p.x,p.y,6,6,'#1c302e');oval(g,p.x,p.y,4,4,color);
  }
  for(const s of shots){
   oval(g,s.x,s.y,11,11,s.incoming?'#ff6b43':'#8ffaffc9');
   g.strokeStyle='#fffcdb';g.stroke();oval(g,s.x-3,s.y-4,3,3,'#fff');
  }
  for(const f of fx){
   const t=f.t/.34;
   g.save();g.globalAlpha=1-t;g.strokeStyle=f.color;g.lineWidth=5;
   g.beginPath();g.arc(f.x,f.y,f.r*Math.sqrt(t),f.angle==null?0:f.angle-Math.PI/3,f.angle==null?Math.PI*2:f.angle+Math.PI/3);
   g.stroke();g.restore();
  }
  g.restore();
  if(forest){
   g.save();g.translate(780,17);
   g.fillStyle='#142e29df';g.beginPath();g.roundRect(0,0,162,81,10);g.fill();
   g.drawImage(ground,6,5,150,71);
   const dot=(x,y,r,col)=>oval(g,6+150*x/world.w,5+71*y/world.h,r,r,col);
   dot(900,575,5,'#a83626');dot(2088,552,7,'#24402f');
   dot(target.x,target.y+55,3,'#ffdb5a');dot(hero.x,hero.y,4,'#fff');
   g.strokeStyle='#ffffff99';g.lineWidth=1;
   g.strokeRect(6+150*view.x/world.w,5+71*view.y/world.h,150*960/world.w,71*540/world.h);
   g.restore();
  }
  g.fillStyle='#142e29df';g.beginPath();g.roundRect(16,16,290,40,12);g.fill();
  g.fillStyle='#fff6db';g.font='600 17px system-ui';g.fillText('Hits   '+hits+'     /     Taken   '+taken,34,42);
  if(paused)g.fillText('Paused',220,42);
  const score='Hits '+hits+' · Taken '+taken;
  if(arena.textContent!==score)arena.textContent=score;
  const line=[unityName(pose.c),pose.mirror?'Mirrored':'','Frame '+(pose.i+1)+' / '+pose.c.frames.length,
   ...current().events,!box?'No collision box':'',!marks.feet?'No Base':'',pose.still?'Still preview':''].filter(Boolean).join(' · ');
  if($('pgFrame').textContent!==line)$('pgFrame').textContent=line;
 }
 let controller;
 function tick(now){
  if(!dialog.open)return;
  if(!paused){
   try{controller=Array.from(navigator.getGamepads?.()||[]).find(p=>p&&p.mapping==='standard')}
   catch{controller=null}
   advance(Math.min(.1,(now-previous)/1000));
  }
  previous=now;drawArena();request=requestAnimationFrame(tick);
 }
 function advance(dt,step=false){
  // Bound projectile travel per collision test, including single-step at low FPS.
  const count=Math.ceil(dt*120);
  for(let i=0;i<count;i++)update(dt/count,step);
 }
 function pick(){
  $('pgEffect').value=['Attack','Charge','Bite','Slash'].includes(choice().name)?'swing':'shot';
 }
 $('pgClip').onchange=pick;
 $('tryGame').onclick=startPractice;
 async function startPractice(){
  await ready;if(busy)return;
  cancelAnimationFrame(request);
  busy=true;pause();$('tryGame').textContent='Loading…';
  try{
   art=new Map([[clip,images]]);
   const options=$('pgClip');options.replaceChildren();
   const variants=new Set();
   for(const [n,c] of bank.entries()){
    if(!art.has(c)){
     const frames=[];
     for(const f of c.frames)frames.push(await decode(f.png));
     art.set(c,frames);
    }
    const id=JSON.stringify([c.name,c.ability||'']);
    if(!variants.has(id)){
     options.add(new Option([c.name,c.ability].filter(Boolean).join(' · '),n));variants.add(id);
    }
   }
   const preferred=['Shoot','Attack','Cast','Charge'];
   const action=preferred.includes(clip.name)?clip:preferred.map(name=>bank.find(c=>c.name===name)).find(Boolean)||clip;
   options.value=bank.findIndex(c=>c.name===action.name&&(c.ability||'')===(action.ability||''));
   pick();
   const reference=bank.find(c=>c.name==='Idle'&&c.direction==='down')||bank.find(c=>c.name==='Idle')||bank[0];
   zoom=136/Math.max(...art.get(reference).map(img=>img.height));
   $('pgName').textContent=$('character').value+' · '+$('profile').value;
   reset();if(!dialog.open)dialog.showModal();arena.focus();tick(performance.now());
  }catch(e){info(e.message);statusText(e.message);dialog.close();art=null}
  finally{busy=false;$('tryGame').textContent='▶ Playground'}
 };
 $('pgPause').onclick=()=>freeze(!paused);
 $('pgStep').onclick=()=>{freeze(true);advance((1-pose.t)/pose.c.fps,true);drawArena()};
 $('pgAttack').onclick=()=>{perform();arena.focus()};
 $('pgReset').onclick=reset;
 $('pgClose').onclick=()=>dialog.close();
 $('pgEdit').onclick=async()=>{
  const {i,c}=pose;dialog.close();
  if(c!==clip)await switchClip(bank.indexOf(c),art.get(c));
  if(c===clip)select(i);
 };
 dialog.onclose=()=>{cancelAnimationFrame(request);keys.clear();art=pose=attack=drag=null};
 dialog.onkeydown=e=>{
  if(/INPUT|SELECT/.test(e.target.tagName)||e.altKey||e.metaKey||e.ctrlKey)return;
  if(!['KeyW','KeyA','KeyS','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space','ShiftLeft','ShiftRight'].includes(e.code))return;
  e.preventDefault();keys.add(e.code);
  if(e.code==='Space'&&!e.repeat)perform();
 };
 window.addEventListener('keyup',e=>keys.delete(e.code));
 window.addEventListener('blur',()=>{if(dialog.open)freeze(true)});
 function pointer(e){
  const r=arena.getBoundingClientRect();
  return {x:view.x+(e.clientX-r.left)*960/r.width,y:view.y+(e.clientY-r.top)*540/r.height};
 }
 arena.onpointermove=e=>{
  const p=pointer(e);
  if(drag===e.pointerId){
   const x=clamp(p.x,view.x+42,view.x+918),y=clamp(p.y,view.y+85,view.y+451);
   if(!blocked(x,y+55,18))Object.assign(target,{x,y});
   return;
  }
  mouse=p;aim=unit(p.x-hero.x,p.y-hero.y+55);
 };
 arena.onpointerdown=e=>{
  if(e.button!==0)return;
  arena.focus();
  const p=pointer(e);
  if(Math.hypot(p.x-target.x,p.y-target.y)<42){
   drag=e.pointerId;arena.setPointerCapture(drag);
  }else{arena.onpointermove(e);perform()}
 };
 arena.onlostpointercapture=()=>{drag=null};
})();
