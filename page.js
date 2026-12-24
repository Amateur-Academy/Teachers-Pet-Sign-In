'use strict';
// Teacher's Pet, sign-in page. Proof with made-up data (PLAN-one-page.md, section 4).
// The access token lives in the variable `token` only: never stored, logged or handed to the program.
(()=>{
const CLIENT='1093915404015-agjo8gct7lthdf13viodgbto9ghbmjf5.apps.googleusercontent.com';
const SCOPE='https://www.googleapis.com/auth/drive.file';   // only files this page made
const API='https://www.googleapis.com/drive/v3/files',UP='https://www.googleapis.com/upload/drive/v3/files';
const FOLDER="Teacher's Pet Test (made-up data, can be deleted)";
const $=id=>document.getElementById(id),PROG=window.TP_PROGRAMS;
const clock=t=>new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const sec=ms=>(ms/1000).toFixed(1)+' s';
const mb=n=>(n/1048576).toFixed(1)+' MB';
const log=m=>{const li=document.createElement('li');li.textContent=clock(Date.now())+'  '+m;$('log').append(li);};
const device=/iPad/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1)?'iPad':/Windows/.test(navigator.userAgent)?'Windows PC':'another device';
$('pub').textContent=PROG.published;

// ---- Sign in
let token='',until=0,tc=null,waiting=null;
const signedIn=()=>!!token&&Date.now()<until;
class Say extends Error{}
function paint(){
  const on=signedIn();
  $('who').textContent=on?'Signed in until '+clock(until)+'.':until?'Google wants you to sign in again.':'Not signed in.';
  $('signin').hidden=on;$('signout').hidden=!on;$('signin').textContent=until?'Sign in again':'Sign in with Google';
  for(const id of['save','read','file'])$(id).disabled=!on;
}
function drop(){token='';paint();}
function loadGoogle(){return new Promise((ok,no)=>{
  // Google changes this file without notice and does not allow a fixed copy, so it has no integrity value; the CSP allows this one address.
  const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.onload=ok;s.onerror=()=>no(new Say("Google's sign-in did not load. No internet, or it is blocked here."));document.head.append(s);});}
function startGoogle(){
  return loadGoogle().then(()=>{
    tc=google.accounts.oauth2.initTokenClient({client_id:CLIENT,scope:SCOPE,
      callback:r=>{const w=waiting;waiting=null;
        if(r.error)return w&&w.no(new Say('Google said no: '+r.error+'.'));
        if(!google.accounts.oauth2.hasGrantedAllScopes(r,SCOPE))return w&&w.no(new Say('The box for Drive files was not ticked. Sign in again and tick it.'));
        token=r.access_token;until=Date.now()+(Number(r.expires_in)-60)*1000;setTimeout(paint,Number(r.expires_in)*1000-59000);w&&w.ok();},
      error_callback:e=>{const w=waiting;waiting=null;w&&w.no(new Say(e.type==='popup_failed_to_open'?"The sign-in window was blocked. Allow pop-ups for this page.":e.type==='popup_closed'?'The sign-in window was closed before it finished.':'Sign-in failed: '+e.type+'.'));}});
    $('signin').disabled=false;
  });
}
$('signin').onclick=async()=>{
  if(!tc)return;const t0=performance.now(),again=until>0;
  try{await new Promise((ok,no)=>{waiting={ok,no};tc.requestAccessToken({prompt:''});});
    paint();log((again?'Signed in again':'Signed in')+' after '+sec(performance.now()-t0)+', until '+clock(until)+'.');
    await look();await readNote();
  }catch(e){fail(e,'who');}
};
$('signout').onclick=()=>{token='';until=0;paint();say('notesay','Sign in first.');log('Signed out here.');};
const say=(id,m)=>{$(id).textContent=m;};
function fail(e,id){const m=e instanceof Say?e.message:navigator.onLine===false?'No internet.':'It did not work ('+(e&&e.name||'error')+').';say(id,m);log(m);}

// ---- Drive
async function api(url,o={}){
  if(!signedIn()){drop();throw new Say('Sign in first.');}
  const r=await fetch(url,{...o,headers:{...(o.headers||{}),authorization:'Bearer '+token}});
  if(r.status===401){drop();throw new Say('Google wants you to sign in again.');}
  if(!r.ok){let why='';try{why=(await r.json()).error.errors[0].reason;}catch{}throw new Say('Google Drive said no ('+r.status+(/^\w{1,40}$/.test(why)?', '+why:'')+').');}
  return r;
}
const META='id,name,headRevisionId,modifiedTime,size,appProperties';
async function find(kind){
  const q=`appProperties has { key='tp' and value='${kind}' } and trashed=false`;
  const r=await(await api(API+'?'+new URLSearchParams({q,orderBy:'createdTime',pageSize:'10',fields:`files(${META})`}))).json();
  return r.files[0]||null;
}
let folderId='';
async function folder(){
  if(folderId)return folderId;
  const f=await find('proof-folder');if(f)return folderId=f.id;
  const r=await(await api(API+'?fields=id',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:FOLDER,mimeType:'application/vnd.google-apps.folder',appProperties:{tp:'proof-folder'}})})).json();
  return folderId=r.id;
}
// Any size, new file or new contents of an old one. Returns Drive's word on what it stored.
async function put(old,kind,name,blob){
  const meta=old?{}:{name,parents:[await folder()],appProperties:{tp:kind}};
  const s=await api((old?UP+'/'+encodeURIComponent(old.id):UP)+'?uploadType=resumable&fields='+META,{method:old?'PATCH':'POST',headers:{'content-type':'application/json','x-upload-content-type':blob.type},body:JSON.stringify(meta)});
  const to=s.headers.get('location')||'';if(!to.startsWith(UP))throw new Say('Drive did not say where to send the file.');
  return await(await api(to,{method:'PUT',headers:{'content-type':blob.type},body:blob})).json();
}

// ---- The note: read before saving, never over something newer
let seen=null,rec=null,shown='';   // seen: the version in Drive this device has read ('' = there was none)
async function fetchNote(){
  for(let i=0;i<3;i++){
    const f=await find('proof-note');if(!f)return{f:null,d:null,v:''};
    const d=await(await api(API+'/'+encodeURIComponent(f.id)+'?alt=media')).json(),again=await find('proof-note');
    if(again&&again.id===f.id&&again.headRevisionId===f.headRevisionId)
      return{f,v:f.headRevisionId,d:{text:String(d.text||''),by:String(d.by||''),at:Number(d.at)||0}};
  }
  throw new Say('The note in Drive keeps changing. Try again.');
}
const from=d=>'saved '+clock(d.at)+' on '+d.by;
function offer(n){rec=n;$('newertext').textContent=n.d.text;$('newer').hidden=false;}
function take(n){seen=n.v;rec=n;shown=n.d?n.d.text:'';$('note').value=shown;$('newer').hidden=true;}
let busy=false;
async function once(f){if(busy)return;busy=true;$('save').disabled=$('read').disabled=true;try{await f();}catch(e){fail(e,'notesay');}finally{busy=false;$('save').disabled=$('read').disabled=!signedIn();}}
const readNote=()=>once(async()=>{
  const t0=performance.now(),n=await fetchNote();
  if(!n.f){if(seen===null)seen='';return say('notesay','No note in Drive yet.');}
  const typed=$('note').value!==shown;
  if(n.v===seen){$('newer').hidden=true;return say('notesay','This is the newest: '+from(n.d)+'.');}
  if(typed&&$('note').value!==n.d.text){offer(n);say('notesay','There is a newer note in Drive, '+from(n.d)+'. What you typed is still in the box, not saved.');log('Newer note found, nothing replaced.');return;}
  take(n);say('notesay','Read from Drive: '+from(n.d)+'.');log('Note read in '+sec(performance.now()-t0)+'.');
});
$('read').onclick=readNote;
$('save').onclick=()=>once(async()=>{
  const t0=performance.now(),n=await fetchNote();
  if(n.f?n.v!==seen:!!seen){
    if(n.f)offer(n);
    say('notesay',n.f?'Not saved: Drive has a newer note, '+from(n.d)+'. What you typed is still in the box.':'Not saved: the note is gone from Drive. Tap Read, then save again.');
    if(!n.f)seen=null;
    return log('Save refused: '+(n.f?'newer note in Drive.':'note gone from Drive.'));
  }
  const text=$('note').value,d={text,by:device,at:Date.now()};
  const f=await put(n.f,'proof-note','note.json',new Blob([JSON.stringify(d)],{type:'application/json'}));
  take({f,v:f.headRevisionId,d});
  say('notesay','Saved to Drive at '+clock(d.at)+'.');log('Note saved in '+sec(performance.now()-t0)+'.');
});
$('usenewer').onclick=()=>{if(rec&&rec.d){take(rec);say('notesay','This is the one in Drive, '+from(rec.d)+'.');}};
document.addEventListener('visibilitychange',()=>{if(!document.hidden){paint();if(signedIn()&&$('stage').hidden)readNote();}});

// ---- The program: from Drive or this device's copy, its SHA-256 checked every time, then unpacked for sw.js to serve
const KEEP='tp-program-copies',keyOf=p=>new URL('copy/'+p.id,location.href).href;
const sha=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
const inDrive={};
async function kept(p){try{const r=await caches.match(keyOf(p),{cacheName:KEEP});return r?await r.arrayBuffer():null;}catch{return null;}}
async function look(){for(const p of PROG.list)inDrive[p.id]=await find('program-'+p.id);await list();}
async function list(){
  const rows=[];
  for(const p of PROG.list){
    const li=document.createElement('li'),t=document.createElement('span'),s=document.createElement('small'),b=document.createElement('button');
    const k=!!(await kept(p)),d=inDrive[p.id];
    t.textContent=p.name;s.textContent=(d?'In Drive, '+mb(Number(d.size)):signedIn()?'Not in Drive yet':'Drive: sign in to see')+(k?'; copy on this device':'');
    t.append(s);b.textContent='Open';b.dataset.p=p.id;b.disabled=!(d||k);b.onclick=()=>open(p);li.append(t,b);rows.push(li);
  }
  $('programs').replaceChildren(...rows);
}
async function unpack(buf,hash){
  const all=new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const n=new DataView(all.buffer).getUint32(0),head=JSON.parse(new TextDecoder().decode(all.subarray(4,4+n))),name='tp-app-'+hash.slice(0,16),base=new URL('app/'+hash.slice(0,16)+'/',location.href).href;
  await caches.delete(name);const c=await caches.open(name);let at=4+n;
  for(const f of head.files){
    if(!/^[\w-]+(\.[\w-]+)+$/.test(f.name))throw new Say('The program file has a wrong name in it.');
    await c.put(base+f.name,new Response(all.subarray(at,at+f.size),{headers:{'content-type':f.type,'x-content-type-options':'nosniff'}}));at+=f.size;
  }
  for(const k of await caches.keys())if(k.startsWith('tp-app-')&&k!==name)await caches.delete(k);
  return base+'index.html';
}
let opening=false;
async function open(p){
  if(opening)return;opening=true;const t0=performance.now(),times=[];let t=t0;const lap=w=>{const x=performance.now();times.push(w+' '+sec(x-t));t=x;};
  try{
    if(!('serviceWorker'in navigator)||!('DecompressionStream'in window))throw new Say('This browser is too old for the program.');
    say('progsay','Opening '+p.name+'…');await swReady;
    let buf=await kept(p),h=buf?await sha(buf):'',where='this device';
    if(!p.sha256.includes(h)){buf=null;}
    // The newest first; the one before it is only good enough while Drive has not caught up, or without internet.
    if(h!==p.sha256[0]&&signedIn()){
      try{const d=await find('program-'+p.id);inDrive[p.id]=d;
        if(d){const b=await(await api(API+'/'+encodeURIComponent(d.id)+'?alt=media')).arrayBuffer();lap('download');const x=await sha(b);
          if(p.sha256.includes(x)){if(!buf||x===p.sha256[0]){buf=b;h=x;where='Drive';}}
          else if(!buf)throw new Say('Not opened: the file in Drive is not the one this page expects.');
        }}catch(e){if(!buf)throw e;}
    }
    if(!buf)throw new Say(signedIn()?'It is not in Drive yet.':'Sign in first: there is no good copy on this device.');
    if(where==='Drive'){try{await(await caches.open(KEEP)).put(keyOf(p),new Response(buf));}catch{log('No room to keep a copy on this device.');}}
    lap('check');const url=await unpack(buf,h);lap('unpack');
    $('home').hidden=true;$('stage').hidden=false;
    await new Promise((ok,no)=>{const f=$('frame');f.onload=ok;f.src=url;setTimeout(()=>no(new Say('The program did not open within 60 seconds.')),60000);});
    lap('start');const m=p.name+' opened in '+sec(performance.now()-t0)+' from '+where+(h===p.sha256[0]?'':' (the version before)')+': '+times.join(', ')+'.';
    say('progsay',m);log(m);
  }catch(e){shut();fail(e,'progsay');}finally{opening=false;list();}
}
function shut(){$('frame').onload=null;$('frame').src='about:blank';$('stage').hidden=true;$('home').hidden=false;}
$('close').onclick=shut;
$('forget').onclick=async()=>{for(const k of await caches.keys())if(k===KEEP||k.startsWith('tp-app-'))await caches.delete(k);log('Copies on this device removed.');list();};
$('file').onchange=async()=>{
  const fs=[...$('file').files];
  try{for(const f of fs){
      const h=await sha(await f.arrayBuffer()),p=PROG.list.find(x=>x.sha256.includes(h));
      if(!p)throw new Say('Not sent: '+f.name+' is not a program this page knows.');
      const t0=performance.now();say('progsay','Sending '+f.name+'…');
      await put(await find('program-'+p.id),'program-'+p.id,p.id+'.tpz',new Blob([f],{type:'application/octet-stream'}));
      log(p.name+' put in Drive in '+sec(performance.now()-t0)+'.');}
    say('progsay','In Drive.');await look();
  }catch(e){fail(e,'progsay');}finally{$('file').value='';}
};

const swReady='serviceWorker'in navigator?navigator.serviceWorker.register('sw.js').then(()=>navigator.serviceWorker.ready):Promise.resolve();
swReady.catch(()=>log('The part that opens the program did not start (private window?).'));
paint();list();log('Page opened on '+device+(matchMedia('(display-mode: standalone)').matches||navigator.standalone?', from the home screen':'')+'.');
startGoogle().catch(e=>fail(e,'who'));
})();
