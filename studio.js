'use strict';
const $ = id => document.getElementById(id);
// Preserve the direction values used by existing .capclip files.
const directions={right:'right',left:'left',up:'back',down:'front',upLeft:'back_left',
 upRight:'back_right',downLeft:'front_left',downRight:'front_right'};
const actions=['Idle','Walk','Run','Shoot','Attack','Cast','Charge','Dash','Dodge','Jump','Hit','Stun','Capture','Death','Spawn'];
const aliases={quieto:'Idle',reposo:'Idle',caminar:'Walk',correr:'Run',disparo:'Shoot',
 disparar:'Shoot',ataque:'Attack',atacar:'Attack',cargar:'Charge',esquivar:'Dodge',
 saltar:'Jump',golpe:'Hit',captura:'Capture',muerte:'Death',ensayo_de_burbuja:'Shoot'};
const slug=s=>s.trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
for(const name of actions.concat('Custom'))$('action').add(new Option(name,name));
function inferName(data){
 const key=slug(data.name).replace(/_?\d+$/,'');
 for(const [id,dir] of Object.entries(directions).sort((a,b)=>b[1].length-a[1].length)){
  if(key.startsWith(dir+'_')||key.endsWith('_'+dir)){
   if(data.fromImages)data.direction=id;
   const rest=key.startsWith(dir+'_')?key.slice(dir.length+1):key.slice(0,-dir.length-1);
   return actions.find(a=>a.toLowerCase()===rest)||aliases[rest]||data.name;
  }
 }
 return actions.find(a=>a.toLowerCase()===key)||aliases[key]||data.name;
}
function setupAction(data){
 data.name=inferName(data);
 delete data.fromImages;
 const custom=!actions.includes(data.name);
 $('action').value=custom?'Custom':data.name;
 $('custom').hidden=!custom;
 $('name').value=custom?data.name:'';
}
function unityName(data){
 return directions[data.direction]+'_'+(slug(data.name)||'animation');
}
function updateName(){
 $('unityName').textContent=unityName(clip);
}
$('action').onchange=()=>{
 const custom=$('action').value==='Custom';
 $('custom').hidden=!custom;
 clip.name=custom?($('name').value.trim()||'Animation'):$('action').value;
 if(custom)$('name').focus();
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
const changed = () => {dirty=true;statusText('Unsaved changes · Save the source to continue editing later.')};
window.onbeforeunload = e => { if(dirty){e.preventDefault();e.returnValue=''} };
const confirmReplace = () => !dirty || confirm('Replace this sequence and discard unsaved changes?');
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
 !Number.isInteger(data.fps)||data.fps<1||data.fps>60||typeof data.loop!=='boolean' ||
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
 pause(); clip=data;images=next;scale=1;dirty=false;index=0;
 setupAction(clip);updateName();$('dir').value=clip.direction;$('fps').value=clip.fps;$('loop').checked=clip.loop;
 $('mirror').checked=false; $('append').checked=false;
 rebuild();statusText('Sequence ready · Images stay in your browser.');
}
function setBank(items){
 bank=items;active=0;
 $('bank').hidden=items.length<2;
 $('clips').replaceChildren(...items.map((data,i)=>{
  const label=Array.from($('dir').options).find(o=>o.value===data.direction).text;
  return new Option(label+' · '+data.name,i);
 }));
}
$('clips').onchange=async()=>{
 const next=+$('clips').value;
 if(busy||!confirmReplace()){$('clips').value=active;return}
 busy=true;
 try{await load(structuredClone(bank[next]));active=next}
 catch(e){$('clips').value=active;statusText(e.message)}
 finally{busy=false}
};
async function importFiles(list){
 if(busy||!list.length)return;
 busy=true;pause();
 try{
  const files=Array.from(list).sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
  await ready;
  if(files.reduce((sum,f)=>sum+f.size,0)>100*1024*1024) throw Error('Import up to 100 MB at a time.');
  if(files.every(f=>/\.(capclip|json)$/i.test(f.name))){
   if(!confirmReplace())return;
   const clips=await Promise.all(files.map(async file=>unpack(JSON.parse(await file.text()))));
   clips.forEach(validate);
   await load(structuredClone(clips[0]));setBank(clips);
  }else if(files.some(f=>/\.meta$/i.test(f.name))){
   if(!confirmReplace())return;
   await openSheet(files);setBank([]);changed();
  }else{
   const append=$('append').checked;
   if(!append&&!confirmReplace())return;
   const data=append?{...clip,frames:[...clip.frames]}:{version:1,fromImages:true,name:files[0].name.replace(/\.png$/i,''),fps:10,direction:$('dir').value,loop:true,frames:[]};
   for(const file of files)data.frames.push(emptyFrame(file.name,await read(file)));
   delete data.sheetW;delete data.sheetH;
   await load(data);setBank([]);changed();
  }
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
 if(bank.length)bank[active]=structuredClone(clip);
 dirty=false;statusText('Source exported · Reopen the .capclip in Studio or import it into Unity.');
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
for(const id of ['png','file'])$(id).onchange=e=>{importFiles(e.target.files);e.target.value=''};
$('save').onclick=save;
window.ondragover=e=>e.preventDefault();
window.ondrop=e=>{e.preventDefault();importFiles(e.dataTransfer.files)};
window.onkeydown=e=>{
 if($('atlas').open||!clip||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;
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
 setBank([]);return load(data);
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
 await load({version:1,fromImages:true,name:png.name.slice(0,-4),sheetW:img.width,sheetH:img.height,fps:10,direction:$('dir').value,loop:true,frames});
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
 return {version:1,name:data.name,fps:data.fps,loop:data.loop,direction:data.direction,frames};
}
function crop(img,i){
 const sourceW=img.width,sourceH=img.height;
 let left=0,top=0,right=sourceW,bottom=sourceH;
 if($('trim').checked){
  const c=surface(sourceW,sourceH),g=c.getContext('2d');
  g.drawImage(img,0,0);
  const rgba=g.getImageData(0,0,sourceW,sourceH).data;
  const base=clip.frames[i].points.find(p=>p.id==='feet')||{x:.5,y:.5};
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
    const next=[];
    for(const f of free){
     if(f.x>=r||f.r<=x||f.y>=b||f.b<=y){next.push(f);continue}
     if(f.x<x)next.push({...f,r:x});
     if(f.r>r)next.push({...f,x:r});
     if(f.y<y)next.push({...f,b:y});
     if(f.b>b)next.push({...f,y:b});
    }
    free=next.filter((a,k)=>!next.some((q,j)=>j!==k&&q.x<=a.x&&q.y<=a.y&&q.r>=a.r&&q.b>=a.b&&
      (j<k||q.x<a.x||q.y<a.y||q.r>a.r||q.b>a.b)));
   }
   if(result.filter(Boolean).length===items.length&&(!best||w*h<best.w*best.h))best={w,h,result};
  }
 }
 return best;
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
  const rects=images.map(crop);
  const layout=pack(rects,+$('pad').value,+$('limit').value);
  if(!layout)throw Error('The frames do not fit. Increase the maximum side or split the sequence. Resolution is unchanged.');
  const {w,h,result}=layout;
  sheet.width=w;sheet.height=h;
  const g=sheet.getContext('2d',{willReadFrequently:true});
  result.forEach((r,i)=>blit(g,images[i],r));
  const atlas=sheet.toDataURL();
  if(atlas==='data:,')throw Error('The browser could not generate the texture.');
  const pixels=w*h,source=images.reduce((sum,img)=>sum+img.width*img.height,0);
  const prior=clip.sheetW*clip.sheetH;
  const delta=((pixels/(prior||source)-1)*100).toFixed(1);
  const format=$('format').value;
  packed={...clip,version:2,unityName:unityName(clip),name:clip.name.trim()||'animation',format,atlas,
   frames:clip.frames.map(({name,events,points},i)=>({name,events,points,rect:result[i]}))};
  $('stats').textContent=[w+' × '+h+' px · '+result.length+' frames',
   (delta>0?'+':'')+delta+' % area vs. '+(prior?'original sheet':'separate PNGs'),
   'PNG on disk · '+mb(atob(atlas.split(',')[1]).length),
   'GPU RGBA32 · '+mb(pixels*4),'GPU BC3 · '+mb(pixels)].join('\n');
  $('atlasSave').disabled=$('sheetSave').disabled=false;
 }catch(e){$('stats').textContent=e.message}
}
$('atlasOpen').onclick=async()=>{await ready;if(busy)return;pause();$('atlas').showModal();renderAtlas()};
$('back').onclick=()=>$('atlas').close();
$('sheet').onclick=()=>$('sheet').classList.toggle('full');
for(const id of ['trim','limit','pad','bleed','format'])$(id).onchange=renderAtlas;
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
