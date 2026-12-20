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
async function load(data){
 validate(data);
 const next=[];
 for(const f of data.frames) next.push(await decode(f.png));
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
async function switchClip(next){
 if(busy||!bank[next]){$('current').value=active;return}
 busy=true;
 try{await load(bank[next]);active=next}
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
 if(data.version!==1||!Array.isArray(data.clips)||!data.clips.length||!Object.hasOwn(profiles,data.profile)||
    typeof data.name!=='string'||!Number.isInteger(data.active)||!data.clips[data.active])throw Error('Invalid project.');
 data.clips.forEach(validate);
 await load(data.clips[data.active]);
 $('character').value=data.name;$('profile').value=data.profile;
 restoreSettings(data.settings);setProject(data.clips,data.active);
 dirty=false;demoActive=false;
}
async function importFiles(list,add=false,action='',newProject=null){
 if(busy||!list.length)return;
 busy=true;pause();
 try{
  const files=Array.from(list).sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
  await ready;
  if(files.reduce((sum,f)=>sum+f.size,0)>100*1024*1024)throw Error('Import up to 100 MB at a time.');
  if(files.length===1&&/\.capstudio$/i.test(files[0].name)){
   if(confirmReplace())await openProject(files[0]);return;
  }
  const source=files.every(f=>/\.(capclip|json)$/i.test(f.name));
  const append=!newProject&&!source&&!add&&$('append').checked&&!files.some(f=>/\.meta$/i.test(f.name));
  if(!newProject&&!source&&!append&&bank.length>1)add=true;
  if(!append&&!add&&(!demoActive||newProject)&&!confirmReplace())return;
  let incoming;
  if(source){
   incoming=await Promise.all(files.map(async file=>unpack(JSON.parse(await file.text()))));
  }else if(files.some(f=>/\.meta$/i.test(f.name))){
   incoming=[await openSheet(files)];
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
 }catch(err){statusText('Could not open file. '+err.message)}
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
for(const id of ['png','file','addFiles'])$(id).onchange=e=>{
 const add=id==='addFiles';
 importFiles(e.target.files,add,add?suggestion:'');
 suggestion='';e.target.value='';
};
$('save').onclick=save;
window.ondragover=e=>e.preventDefault();
window.ondrop=e=>{e.preventDefault();if(!document.querySelector('dialog[open]'))importFiles(e.dataTransfer.files,bank.length>1&&!$('append').checked)};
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
 const img=await decode(await read(png));
 const text=(await meta.text()).split('spriteSheet:')[1]||'';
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
async function unpack(data){
 if(data.version!==2)return data;
 if(!Array.isArray(data.frames)||data.frames.length>240)throw Error('Invalid atlas.');
 const img=await decode(data.atlas);
 const frames=data.frames.map(f=>{
  const {x,y,w,h,left,top,sourceW,sourceH}=f.rect;
  if(![x,y,w,h,left,top,sourceW,sourceH].every(v=>Number.isInteger(v)&&v>=0&&v<=8192)||
     !w||!h||x+w>img.width||y+h>img.height||left+w>sourceW||top+h>sourceH)throw Error('Invalid frame rectangle.');
  const c=surface(sourceW,sourceH);
  c.getContext('2d').drawImage(img,x,y,w,h,left,top,w,h);
  return {name:f.name,events:f.events,points:f.points,png:c.toDataURL()};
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
  output.clips.push({version:2,name:c.name,direction:c.direction,unityName:key,ability:c.ability||'',fps:c.fps,loop:c.loop,frames});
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
