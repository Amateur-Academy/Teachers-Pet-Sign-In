'use strict';
// Teacher's Pet, sign-in page: the data (PLAN-one-page.md, 5.2 and 5.3).
// The program reads and writes notes; they live on this device first (database tp-data) and go to the user's Drive in a few files.
// Every note that is not in Drive yet keeps `was`: what Drive had when it was changed here. Every file keeps `base`: the version in Drive this device's
// copy came from, written together with the notes. Drive newer than `base`: only notes changed on one side go through by themselves, else the user is asked.
// X = what page.js gives: api, meta, put, make, trash, json, signedIn, device, SPACE, FOLDER, changed(). The access token is not among them.
window.TP_DATA=X=>{
const SCHEMA=1,DB='tp-data-'+X.SPACE,uid=()=>Math.random().toString(36).slice(2,10)+Date.now().toString(36);
class Stop extends Error{}

// ---- This device
let dbp=null;
const rq=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
const open=()=>dbp||(dbp=new Promise((ok,no)=>{const q=indexedDB.open(DB,1);
  q.onupgradeneeded=()=>{const d=q.result;d.createObjectStore('files',{keyPath:'f'});d.createObjectStore('docs',{keyPath:'p'}).createIndex('f','f');d.createObjectStore('blobs',{keyPath:'id'});};
  q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);})).catch(e=>{dbp=null;throw e;});
async function tx(names,mode,fn){const d=await open(),t=d.transaction(names,mode),end=new Promise((ok,no)=>{t.oncomplete=()=>ok();t.onabort=t.onerror=()=>no(t.error||new Error('storage'));});end.catch(()=>{});
  let r;try{r=await fn(...names.map(n=>t.objectStore(n)));}catch(e){try{t.abort();}catch{}throw e;}await end;return r;}

// ---- Which file a note belongs to. ~ = stays on this device (open PDFs, and what only the merge of the Claude version uses)
const year=k=>{const m=/^(\d{4})-(\d\d)/.exec(k);if(!m||+m[1]<2000)return'undated';const y=+m[1]-(+m[2]<8?1:0);return y+'-'+(y+1);};
function fileOf(p){const s=p.split('/');if(s[0]!=='data'||s[1]!=='users'||s[2]!=='me')return'~other';const[a,b,c]=s.slice(3);
  if(a==='state'||a==='sounds')return a;
  if(/^(records|points|grades|effort)$/.test(a)&&c)return a+'-'+year(c);
  if(/^(sheetlink|dwlink|autobackup|home)$/.test(a))return'links';
  if(a==='amateurpdf-stamps'||(a==='amateurpdf'&&b!=='restore'))return'pdf-settings';
  if(a==='amateurpdf')return'~open';
  if(a==='snaps'&&c)return'snap-'+(b==='parts'?c.replace(/-\d+$/,''):c);
  return'~other';}
const name=f=>f.startsWith('snap-')?'a snapshot':f==='state'?'classes, seating and settings':f==='links'?'the workbook links':f==='sounds'?'the list of songs':f==='pdf-settings'?'pen settings and stamps':
  ({records:'attendance and passes',points:'the points log',grades:'scores',effort:'effort notes'})[f.split('-')[0]]||'data';

// ---- What the program calls
let prog=null,writes=0,pend=0,idle=[];
const track=async f=>{pend++;try{return await f();}finally{if(!--pend){idle.forEach(r=>r());idle=[];}}};
const quiet=()=>pend?new Promise(r=>idle.push(r)):Promise.resolve();
const write=(p,j)=>{writes++;const f=fileOf(p);return track(async()=>{
  const ch=await tx(['docs'],'readwrite',async D=>{const o=await rq(D.get(p));
    if(f[0]==='~'){if(j==null)D.delete(p);else D.put({p,f,j});return false;}
    if((o?o.j:null)===j)return false;
    const was=o?(o.d?o.was:o.j):null;
    if(was===j){if(j==null)D.delete(p);else D.put({p,f,j,d:0});return true;}
    D.put({p,f,j,d:1,was});return true;});
  if(ch){dirtyN=-1;since=since||Date.now();paint();kick(1500);}});};
const get=async p=>{const o=await tx(['docs'],'readonly',D=>rq(D.get(p)));if(o)return o.j;
  if(/\/snaps\/parts\//.test(p)){await pullSnap(fileOf(p));const q=await tx(['docs'],'readonly',D=>rq(D.get(p)));return q?q.j:null;}return null;};
const list=async p=>(await tx(['docs'],'readonly',D=>rq(D.getAll(IDBKeyRange.bound(p+'/',p+'/\uffff'))))).filter(o=>o.j!=null&&!o.p.slice(p.length+1).includes('/')).map(o=>[o.p.slice(p.length+1),o.j]);
// Songs go to Drive (the program sends them as text); open PDFs and photos stay on this device for now
let more=false;   // a song came or went while a round was running: one more round
const up=(b,type)=>track(async()=>{more=true;const id='a'+uid();await tx(['blobs'],'readwrite',B=>B.put({id,type,b,up:/^text\/plain/.test(type)?'':'here'}));kick(1500);return id;});
const drop=id=>track(async()=>{more=true;await tx(['blobs'],'readwrite',async B=>{const o=await rq(B.get(id));if(o&&o.up==='here')B.delete(id);else B.put({id,type:'',b:null,up:o?o.up:'?',del:1});});kick(3000);});
async function blob(id){const o=await tx(['blobs'],'readonly',B=>rq(B.get(id)));if(o&&o.b&&!o.del)return{b:o.b,type:o.type};if(!X.signedIn()||!/^a[a-z0-9]+$/.test(id))return null;
  const r=(await X.find(`appProperties has { key='tps' and value='${X.SPACE}' } and appProperties has { key='tpa' and value='${id}' } and trashed=false`))[0];return r?{b:await(await X.body(r.id)).arrayBuffer(),type:'text/plain'}:null;}

// ---- Drive
const mark=o=>({tps:X.SPACE,...o}),known=()=>X.find(`appProperties has { key='tps' and value='${X.SPACE}' } and trashed=false`);
let folders={};const OPEN='Open PDFs',SONGS='Songs',UNDER={[OPEN]:'Backups',[SONGS]:'Backups',Students:'Gradebook',StudentCopies:'Students'};   // made later than the five, so inside one of them: those may have been moved
// Found by their marks, never by name or place: the user may rename and move them, also each one by itself (plan 5.2). The real space makes all of them
// at once, so that none has to be made later at the old place. Its backups folder has a name of its own, apart from the PC's "Backups".
const FOLD=X.REAL?['Data','Files','Backups','Program','Gradebook']:[],called=n=>X.REAL&&n==='Backups'?'Backups from the page':n;
// One at a time: two that find no folder at the same moment would make two
let foldQ=Promise.resolve();const folder=n=>{const r=foldQ.then(()=>folderNow(n));foldQ=r.catch(()=>{});return r;};
async function folderNow(n){if(folders[n])return folders[n];const all=await known(),of=k=>{const f=all.find(x=>x.appProperties.tpd===k);return f&&f.id;};
  if(of(n))return folders[n]=of(n);if(UNDER[n])return folders[n]=await X.make(n==='StudentCopies'?'Copies':n,mark({tpd:n}),await folderNow(UNDER[n]));
  const root=of('root')||await X.make(X.FOLDER,mark({tpd:'root'}),null);for(const k of new Set([...FOLD,n]))folders[k]=of(k)||await X.make(called(k),mark({tpd:k}),root);return folders[n];}
// One steady copy of a file: the version is asked before and after reading
async function read(r){for(let i=0;i<3;i++){const t=await(await X.body(r.id)).text(),m=await X.meta(r.id);if(!m||m.trashed)throw new Stop('gone');
    if(m.headRevisionId===r.headRevisionId)return{r:m,d:parse(t)};r=m;}throw new Error('changing');}
function parse(t){let d=null;try{d=JSON.parse(t);}catch{}if(!d||typeof d!=='object'||typeof d.schema!=='number')throw new Stop('odd');if(d.schema>SCHEMA)throw new Stop('newer');if(!d.body||typeof d.body!=='object')throw new Stop('odd');return d;}
const notes=(f,d)=>{const o={};for(const p of Object.keys(d.body))if(fileOf(p)===f&&d.body[p]&&typeof d.body[p]==='object')o[p]=JSON.stringify(d.body[p]);return o;};
const docsOf=async f=>new Map((await tx(['docs'],'readonly',D=>rq(D.index('f').getAll(f)))).map(o=>[o.p,o]));
const fileRec=async f=>await tx(['files'],'readonly',F=>rq(F.get(f)))||{f};

// ---- Same or not
const deep=(a,b)=>{if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const K=Object.keys(a),L=Object.keys(b);return K.length===L.length&&K.every(k=>k in b&&deep(a[k],b[k]));};
function same(p,a,b){if(a===b)return true;if(a==null||b==null)return false;const x=JSON.parse(a),y=JSON.parse(b);
  if(fileOf(p)==='state')return!!prog&&prog.same(a,b);
  for(const o of[x,y]){delete o.u;delete o.at;delete o.kt;if(typeof o.j==='string')try{o.j=JSON.parse(o.j);if(o.j)delete o.j.u;}catch{}}return deep(x,y);}
// Pen settings, bars and tool bags: each choice by itself. Changed on one device only: that one; on both: the newer (kt = when, else the whole note's time).
const flat=o=>{const r={};for(const k in o){let j=null;if(k==='inkpad-settings')try{j=JSON.parse(o[k]);}catch{}if(j&&typeof j==='object'&&!Array.isArray(j))for(const q in j)r[k+'/'+q]=JSON.stringify(j[q]);else r[k]=o[k];}return r;};
function joinPrefs(a,b,w){const[A,B,W]=[a,b,w].map(o=>flat(o.prefs)),kt={},prefs={},set={},at=(o,k)=>+(o.kt&&o.kt[k])||+o.at||0;let n=0;
  for(const k of new Set([...Object.keys(A),...Object.keys(B)])){const mine=B[k]===W[k]||(A[k]!==W[k]&&at(a,k)>at(b,k)),v=mine?A[k]:B[k];kt[k]=at(mine?a:b,k);if(v==null)continue;
    const i=k.indexOf('/');if(i<0)prefs[k]=v;else{set[k.slice(i+1)]=JSON.parse(v);n++;}}
  if(n)prefs['inkpad-settings']=JSON.stringify(set);return{...b,prefs,kt,at:Math.max(+a.at||0,+b.at||0)};}
// Two sides that can be joined without a question: songs by their time, pen settings choice by choice, the backup note by the newer one
function join(p,m,t,was){
  if(/\/dwlink$/.test(p)){try{const a=JSON.parse(m),b=JSON.parse(t);return(+b.u||0)>(+a.u||0)?t:m;}catch{return null;}}
  if(/\/sheetlink$/.test(p)){try{const a=JSON.parse(m),b=JSON.parse(t);const x=JSON.parse(a.j),y=JSON.parse(b.j),d=(+y.lk||0)-(+x.lk||0);return d?(d>0?t:m):x.id===y.id?((+b.u||0)>(+a.u||0)?t:m):null;}catch{return null;}}   // the link set last; the same one: the newer note
  if(was==null&&/\/amateurpdf$/.test(p))return t;const x=JSON.parse(m),y=JSON.parse(t);
  if(/\/amateurpdf$/.test(p)){const w=JSON.parse(was),ob=o=>o&&o.prefs&&typeof o.prefs==='object';if(ob(x)&&ob(y)&&ob(w))return JSON.stringify(joinPrefs(x,y,w));}
  if(/\/sounds$/.test(p)){try{const a=JSON.parse(x.map),b=JSON.parse(y.map);for(const k in b)if(!a[k]||(+b[k].at||0)>(+a[k].at||0))a[k]=b[k];return JSON.stringify({map:JSON.stringify(a)});}catch{return null;}}
  if(/\/(amateurpdf|autobackup|home|amateurpdf\/meta\/moved)$/.test(p)){const at=o=>{if(o.at)return+o.at;try{const j=JSON.parse(o.j);return Math.max(+j.at||0,+j.tAt||0);}catch{return 0;}};return at(y)>at(x)?t:m;}return null;}

// ---- One file
const waits=new Map(),answers=new Map();   // questions for the user: file -> {kind, rev, by, at, n}
async function one(f,r){
  const L=await fileRec(f);
  if(r&&+r.appProperties.tpv>SCHEMA)throw new Stop('newer');
  if(!r&&L.id){const m=await X.meta(L.id);if(m&&!m.trashed)r=m;
    else if(f.startsWith('snap-')){await forget(f);return;}
    else{if(answers.get(f)!=='again'){waits.set(f,{kind:'gone'});return;}
      await tx(['files','docs'],'readwrite',async(F,D)=>{for(const o of await rq(D.index('f').getAll(f)))if(o.j==null)D.delete(o.p);else D.put({p:o.p,f,j:o.j,d:1,was:null});F.put({f});});answers.delete(f);waits.delete(f);return one(f,null);}}
  const D=await docsOf(f),dirty=[...D.values()].filter(o=>o.d&&!(f==='state'&&o.was!=null&&same(o.p,o.was,o.j)));
  if(r&&L.id===r.id&&L.base===r.headRevisionId){waits.delete(f);if(dirty.length)await save(f,r,L,D);return;}
  if(!r){if(dirty.length)await save(f,null,L,D);return;}
  if(f.startsWith('snap-')){   // a snapshot never changes: only its line in the list is taken now, the rest when it is looked at
    if(dirty.length&&[...D.values()].every(o=>o.j==null)){await X.trash(r.id);await forget(f);return;}
    if(!D.size&&r.description){let t=null;try{t=JSON.parse(r.description);}catch{}if(t)await tx(['files','docs'],'readwrite',(F,N)=>{F.put({f,id:r.id,base:r.headRevisionId});N.put({p:'data/users/me/snaps/list/'+f.slice(5),f,j:JSON.stringify(t),d:0});});}
    else await tx(['files','docs'],'readwrite',async(F,N)=>{F.put({f,id:r.id,base:r.headRevisionId});for(const o of await rq(N.index('f').getAll(f)))if(o.j!=null)N.put({p:o.p,f,j:o.j,d:0});});
    return;}
  if(L.id===r.id){const m=await X.meta(r.id);if(m&&!m.trashed&&m.headRevisionId===L.base){waits.delete(f);if(dirty.length)await save(f,m,L,D);return;}}   // the list was a moment behind
  await merge(f,r,L);
}
const forget=f=>tx(['files','docs'],'readwrite',async(F,D)=>{for(const o of await rq(D.index('f').getAll(f)))D.delete(o.p);F.delete(f);});
async function pullSnap(f){if(!X.signedIn())throw new Error('Sign in to Google first.');const L=await fileRec(f);if(!L.id)return;const x=notes(f,parse(await(await X.body(L.id)).text()));
  await tx(['docs'],'readwrite',async D=>{for(const p in x)if(!await rq(D.get(p)))D.put({p,f,j:x[p],d:0});});}

async function save(f,r,L,D){
  if(r){const m=await X.meta(r.id);if(!m||m.trashed||m.headRevisionId!==L.base){again=true;return;}}   // asked again right before saving
  const snap=f.startsWith('snap-');if(snap&&[...D.values()].every(o=>o.j==null)){if(r)await X.trash(r.id);await forget(f);return;}
  const n=uid(),body={},sent=new Map();for(const[p,o]of D){if(o.j!=null)body[p]=JSON.parse(o.j);sent.set(p,o.j);}
  const old=[...(L.sent?[L.sent]:[]),...(L.old||[])].slice(0,4);   // earlier saves without an answer: should one arrive after a newer one, it is known as ours and written over
  await tx(['files'],'readwrite',F=>F.put({...L,f,sent:n,old}));   // if the answer gets lost, the next look finds this mark in the file
  const line=snap?D.get('data/users/me/snaps/list/'+f.slice(5)):null;
  const meta=r?{appProperties:mark({tpf:f,tpv:String(SCHEMA)})}:{name:f+'.json',parents:[await folder(snap?'Backups':'Data')],appProperties:mark({tpf:f,tpv:String(SCHEMA)}),...(line?{description:line.j}:{})};
  const a=await X.put(r&&r.id,meta,new Blob([JSON.stringify({schema:SCHEMA,kind:f,at:Date.now(),by:X.device,n,body})],{type:'application/json'}));
  await tx(['files','docs'],'readwrite',async(F,N)=>{F.put({f,id:a.id,base:a.headRevisionId,...(old.length?{old}:{})});
    for(const[p,j]of sent){const o=await rq(N.get(p));if(!o)continue;if(o.j===j){if(j==null)N.delete(p);else N.put({p,f,j,d:0});}else N.put({...o,d:1,was:j});}});
  savedAt=Date.now();if(r)await raced(f,a,r.headRevisionId);
}
// Was there a save of another device in the moment between looking and saving? Then its version is kept as a snapshot and the user is told.
async function raced(f,a,base){let v=[];try{v=await X.revisions(a.id);}catch{return;}const i=v.indexOf(a.headRevisionId),b=i>0?v[i-1]:'';if(!b||b===base||!v.includes(base))return;
  const d=parse(await(await X.body(a.id,b)).text());if(!await prog.keep('Saved on '+String(d.by).slice(0,30)+' at the same moment',f,notes(f,d)))throw new Error('snapshot');
  prog.tell('Another device saved '+name(f)+' at the same moment. Its version is kept as a snapshot in Control Room, Backup.');}

async function merge(f,r0,L){
  const{r,d}=await read(r0),T=notes(f,d);let kept='';
  if(d.n&&(d.n===L.sent||(L.old||[]).includes(d.n))){   // our own save, whose answer got lost
    await tx(['files','docs'],'readwrite',async(F,N)=>{F.put({f,id:r.id,base:r.headRevisionId});const O=await rq(N.index('f').getAll(f)),H=new Set(O.map(o=>o.p));
      for(const p in T)if(!H.has(p))N.put({p,f,j:null,d:1,was:T[p]});   // taken away here since
      for(const o of O){const t=T[o.p]??null;if(o.j===t){if(t==null)N.delete(o.p);else N.put({p:o.p,f,j:t,d:0});}else N.put({p:o.p,f,j:o.j,d:1,was:t});}});
    savedAt=Date.now();again=true;return;}
  for(let i=0;i<6;i++){
    if(prog){await prog.settle();await quiet();}
    const w=writes,D=await docsOf(f),take=[],mine=[],clash=[];
    for(const p of new Set([...D.keys(),...Object.keys(T)])){const o=D.get(p),m=o?o.j:null,t=T[p]??null,was=o&&o.d?o.was:m;
      const st=f==='state'&&prog;
      if(st&&t!=null&&m!=null&&!same(p,m,t)){if(prog.blank(m)){take.push([p,t]);continue;}if(prog.blank(t)||((!o.d||same(p,was,m))&&prog.less(m,t))){clash.push([p,m,t]);continue;}}
      if(!o||!o.d){if(t!==m)take.push([p,t]);continue;}
      if(same(p,m,t)||(was!=null&&m!=null&&t!=null&&same(p,was,m))){take.push([p,t]);continue;}
      if(t===was||(t!=null&&was!=null&&same(p,was,t))){mine.push([p,m,t]);continue;}
      const j=t!=null&&m!=null?join(p,m,t,was):null;if(j!=null){take.push([p,j,t]);continue;}
      clash.push([p,m,t]);}
    if(clash.length){const a=answers.get(f);
      if(!a||a.rev!==r.headRevisionId){answers.delete(f);waits.set(f,{kind:'both',rev:r.headRevisionId,by:String(d.by||'').slice(0,30),at:+d.at||0,n:clash.length,state:f==='state'?[clash[0][1],clash[0][2]]:null});return;}
      const lose=Object.fromEntries(clash.map(c=>[c[0],a.use==='drive'?c[1]:c[2]])),key=JSON.stringify(lose);
      if(kept!==key){if(!await prog.keep(a.use==='drive'?'This device\'s version (not kept)':'Google Drive version (not kept)',f,lose))throw new Error('snapshot');kept=key;continue;}
      for(const[p,m,t]of clash)if(a.use==='drive')take.push([p,t]);else mine.push([p,m,t]);}
    // From here to the end of prog.take nothing else can run: no change made here can slip in between
    if(prog){if(writes!==w||pend||prog.unsaved())continue;const x={};for(const[p,j]of take)if(j!==(D.get(p)||{j:null}).j)x[p]=j;if(Object.keys(x).length&&!prog.take(x)){later=true;return;}}
    await tx(['files','docs'],'readwrite',async(F,N)=>{F.put({f,id:r.id,base:r.headRevisionId});
      const put=(p,j,t)=>{if(j===t){if(j==null)N.delete(p);else N.put({p,f,j,d:0});}else N.put({p,f,j,d:1,was:t});};
      for(const[p,j,t=j]of take){const o=await rq(N.get(p)),had=D.get(p);put(p,(o?o.j:null)===(had?had.j:null)?j:o.j,t);}
      for(const[p,m,t]of mine){const o=await rq(N.get(p));put(p,o?o.j:null,t);}});
    waits.delete(f);answers.delete(f);if(prog)prog.after(take.map(x=>x[0]));again=true;return;}
  later=true;
}

// ---- Songs
// One at a time out of the database: a whole library of songs at once (about 95 MB) is a lot for an iPad
const songIds=()=>tx(['blobs'],'readonly',B=>rq(B.getAllKeys())),song=id=>tx(['blobs'],'readonly',B=>rq(B.get(id)));
let left='';   // how far the songs are, for the button on the bar
// Only what really goes up is counted: not the parts that are there already, nor those on their way out
async function songsUp(){const ids=[];for(const id of await songIds()){const o=await song(id);if(o&&!o.up&&!o.del&&o.b)ids.push(id);}
  let i=0;try{for(const id of ids){i++;const o=await song(id);if(!o||o.up||o.del||!o.b)continue;
    left=ids.length>2?i+'/'+ids.length:'';paint();
    const was=o.tried?(await X.find(`appProperties has { key='tpa' and value='${o.id}' } and trashed=false`))[0]:null;await tx(['blobs'],'readwrite',B=>B.put({...o,tried:1}));
    const r=was&&+was.size===o.b.byteLength?was:await X.put(was?was.id:null,was?{}:{name:'song-part-'+o.id+'.txt',parents:[await folder('Files')],appProperties:mark({tpa:o.id})},new Blob([o.b],{type:'text/plain'}));
    await tx(['blobs'],'readwrite',async B=>{const q=await rq(B.get(o.id));B.put({...q,b:q.del?null:q.b,up:r.id});});}}finally{left='';}}
async function songsDown(all){const D=await docsOf('sounds');if([...D.values()].some(o=>o.d))return;   // an old song goes only after the new list is in Drive
  for(const k of await songIds()){const o=await song(k);if(!o)continue;if(o.del){const id=o.up&&o.up!=='?'?o.up:(all.find(x=>x.appProperties.tpa===o.id)||{}).id;if(id)await X.trash(id);await tx(['blobs'],'readwrite',B=>B.delete(o.id));}
    else if(o.up&&o.up!=='here'&&o.b)await tx(['blobs'],'readwrite',B=>B.delete(o.id));}}

// ---- Open PDFs as files of their own (docs/PLAN-backup-big-pdfs.md in the program's repository). Known by their SHA-256 (mark tpo), so the same bytes go up once.
// Read, sent and fetched in the parts they are stored in, never all at once. '~pdf' in the database: this device's name for the marks, and which file is which PDF here.
const PDFS='~pdf',KEEPDAYS=30,no=c=>Object.assign(new Error(c),{code:c});let swept=0;
const pdfRec=fn=>tx(['files'],'readwrite',async F=>{const o=await rq(F.get(PDFS))||{f:PDFS,dev:uid(),m:{}};if(fn)fn(o.m);F.put(o);return o;});
const K256=(()=>{const k=[],p=[];for(let n=2;k.length<64;n++)if(p.every(q=>n%q)){p.push(n);const f=Math.cbrt(n);k.push((f-Math.floor(f))*4294967296|0);}return k;})();
function sha256(){const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19].map(x=>x|0),w=new Int32Array(64),rest=new Uint8Array(64);let r=0,n=0;
  const block=(b,o)=>{for(let i=0;i<16;i++,o+=4)w[i]=b[o]<<24|b[o+1]<<16|b[o+2]<<8|b[o+3];
    for(let i=16;i<64;i++){const x=w[i-15],y=w[i-2];w[i]=w[i-16]+w[i-7]+((x>>>7|x<<25)^(x>>>18|x<<14)^x>>>3)+((y>>>17|y<<15)^(y>>>19|y<<13)^y>>>10)|0;}
    let[a,b1,c,d,e,f,g,z]=h;for(let i=0;i<64;i++){const t=z+((e>>>6|e<<26)^(e>>>11|e<<21)^(e>>>25|e<<7))+(e&f^~e&g)+K256[i]+w[i]|0,u=((a>>>2|a<<30)^(a>>>13|a<<19)^(a>>>22|a<<10))+(a&b1^a&c^b1&c)|0;z=g;g=f;f=e;e=d+t|0;d=c;c=b1;b1=a;a=t+u|0;}
    h[0]=h[0]+a|0;h[1]=h[1]+b1|0;h[2]=h[2]+c|0;h[3]=h[3]+d|0;h[4]=h[4]+e|0;h[5]=h[5]+f|0;h[6]=h[6]+g|0;h[7]=h[7]+z|0;};
  const add=b=>{n+=b.length;let i=0;if(r){while(r<64&&i<b.length)rest[r++]=b[i++];if(r<64)return;block(rest,0);r=0;}for(;i+64<=b.length;i+=64)block(b,i);while(i<b.length)rest[r++]=b[i++];};
  return{add,end(){const m=n,p=new Uint8Array((r<56?64:128)-r);p[0]=128;new DataView(p.buffer).setUint32(p.length-8,Math.floor(m/536870912));new DataView(p.buffer).setUint32(p.length-4,m<<3>>>0);add(p);return h.map(x=>(x>>>0).toString(16).padStart(8,'0')).join('');}};}
const part=async(id,skip)=>{const o=await tx(['blobs'],'readonly',B=>rq(B.get(id)));if(!o||!o.b||o.del)throw no('gone');return new Uint8Array(o.b,skip);};
const pdfHas=async ids=>{const m=(await pdfRec()).m;return Object.keys(m).find(s=>m[s].k.includes(ids[0]))||'';};
const pdfs=sha=>X.find(`appProperties has { key='tps' and value='${X.SPACE}' } and appProperties has { key='tpo' and value='${sha}' } and trashed=false`);
async function pdfSend({ids,skip,name},tell){if(!X.signedIn())throw no('sign');
  const R=await pdfRec(),d='d_'+R.dev;let sha=await pdfHas(ids),size=sha?R.m[sha].size:0;
  if(!sha){const h=sha256();for(const id of ids){const b=await part(id,skip);size+=b.length;h.add(b);}sha=h.end();}
  let r=R.m[sha]?await X.meta(R.m[sha].id):null;if(!r||r.trashed||!sound(r,sha,size))r=(await pdfs(sha)).find(x=>sound(x,sha,size))||null;
  if(r){if(r.appProperties[d]!=='open')await X.props(r.id,{[d]:'open'});}
  else{const nm=String(name||'Untitled').slice(0,150);
    r=await X.big({name:/\.pdf$/i.test(nm)?nm:nm+'.pdf',parents:[await folder(OPEN)],appProperties:mark({tpo:sha,[d]:'open'})},size,(await part(ids[0],skip)).length,i=>part(ids[i],skip),a=>{try{tell(a,size);}catch{}});
    if(+r.size!==size||(r.sha256Checksum&&r.sha256Checksum!==sha)){await X.trash(r.id);throw no('bad');}}
  await pdfRec(m=>{m[sha]={id:r.id,size,k:[...new Set([...(m[sha]?m[sha].k:[]),ids[0]])]};});return{id:r.id,sha,size};}
// A PDF of a backup file: into this device's store in parts of the program's size, each with the program's few bytes in front. Nothing in Drive is changed here.
async function pdfGet({id,sha,size},len,head,tell){if(!/^[\w-]{1,200}$/.test(id)||!/^[0-9a-f]{64}$/.test(sha)||!(size>0)||!(len>0))throw no('odd');
  let r=await X.meta(id);if(!r||!sound(r,sha,size))r=(await pdfs(sha)).find(x=>sound(x,sha,size))||null;if(!r)throw no('gone');
  const ids=[],h=sha256();try{for(let at=0;at<size;at+=len){const n=Math.min(len,size-at),b=await X.part(r.id,at,n),q=new Uint8Array(head.length+n),i='a'+uid();h.add(b);q.set(head);q.set(b,head.length);
      await tx(['blobs'],'readwrite',B=>B.put({id:i,type:'application/pdf',b:q.buffer,up:'here'}));ids.push(i);try{tell(at+n,size);}catch{}}
    if(h.end()!==sha)throw no('bad');}catch(e){await tx(['blobs'],'readwrite',B=>{for(const i of ids)B.delete(i);}).catch(()=>{});throw e;}
  await pdfRec(m=>{m[sha]={id:r.id,size,k:[...(m[sha]?m[sha].k:[]),ids[0]],...(r.trashed?{back:1}:{})};});return ids;}
// Songs of a backup (docs/PLAN-one-backup.md): each a file of its own, sent once, known by its SHA-256 (mark tpsong). Nothing here ever deletes one: an old backup may point to it.
// Drive's own SHA-256 of a file, where it gives one, must be the one we mean: its mark alone does not say that the bytes are still those
const sound=(r,sha,size)=>+r.size===+size&&(!r.sha256Checksum||r.sha256Checksum===sha);
const songs=sha=>X.find(`appProperties has { key='tps' and value='${X.SPACE}' } and appProperties has { key='tpsong' and value='${sha}' } and trashed=false`);
async function fileHas({id,sha,size}){if(!/^[\w-]{1,200}$/.test(id)||!/^[0-9a-f]{64}$/.test(sha))return false;const r=await X.meta(id);return!!r&&!r.trashed&&sound(r,sha,size)&&!!r.appProperties&&r.appProperties.tpsong===sha;}
async function fileSend({b,name}){if(!X.signedIn())throw no('sign');const u=new Uint8Array(b),h=sha256(),L=4194304;h.add(u);const sha=h.end(),size=u.length;if(!size)throw no('odd');
  let r=(await songs(sha)).find(x=>sound(x,sha,size));if(!r){r=await X.big({name:String(name||'Song').slice(0,150),parents:[await folder(SONGS)],appProperties:mark({tpsong:sha})},size,L,i=>u.subarray(i*L,Math.min(size,(i+1)*L)),()=>{});
    if(+r.size!==size||(r.sha256Checksum&&r.sha256Checksum!==sha)){await X.trash(r.id);throw no('bad');}}
  return{id:r.id,sha,size};}
async function fileGet({id,sha,size}){if(!/^[\w-]{1,200}$/.test(id)||!/^[0-9a-f]{64}$/.test(sha)||!(size>0&&size<5e8))throw no('odd');
  let r=await X.meta(id);if(!r||!sound(r,sha,size))r=(await songs(sha)).find(x=>sound(x,sha,size))||null;if(!r)throw no('gone');
  const u=new Uint8Array(size),h=sha256(),L=4194304;for(let at=0;at<size;at+=L){const p=new Uint8Array(await X.part(r.id,at,Math.min(L,size-at)));h.add(p);u.set(p,at);}if(h.end()!==sha)throw no('bad');return u.buffer;}
// The one backup, part 2. Marks: tpb = 'new' while it is being made, 'one' when it was read back and every file it points to is there; only then it is in the list.
// tpt = when, tpw = why, tpi = after which class, tph = SHA-256 of what is in it (nothing changed: no new one), tpx = SHA-256 of the file, tpm = something is missing. Never deleted here.
const backs=async()=>(await known()).filter(r=>r.appProperties&&r.appProperties.tpb&&r.appProperties.tpb!=='new'),hash=u=>{const h=sha256();h.add(u);return h.end();};
async function oneList(){return(await backs()).map(r=>{const p=r.appProperties;return{id:r.id,name:r.name,size:+r.size||0,t:+p.tpt||Date.parse(r.modifiedTime)||0,why:p.tpw||'',slot:p.tpi||'',sha:p.tpx||'',one:p.tpb==='one',day:p.tpb!=='one'&&p.tpb!=='hand',part:!!p.tpm};}).sort((a,b)=>b.t-a.t);}
async function bodyOf(id,size){const u=new Uint8Array(size),L=4194304;for(let at=0;at<size;at+=L)u.set(new Uint8Array(await X.part(id,at,Math.min(L,size-at))),at);return u;}
async function oneMake({text,key,name,why,slot,part,ptr,at}){if(!X.signedIn())throw no('sign');if(away)throw no('away');
  if(!/^Teachers-Pet-backup-\d{4}-\d\d-\d\d-\d{6}-page\.json$/.test(name)||!Array.isArray(ptr))throw no('odd');
  const E=new TextEncoder(),u=E.encode(text),tph=hash(E.encode(key)),tpx=hash(u);
  if(slot){const L=(await backs()).filter(r=>r.appProperties.tpb==='one');if(L.some(r=>r.appProperties.tpi===slot&&!r.appProperties.tpm))return{same:'slot'};   // one that is not complete does not use up the class
    const n=L.sort((a,b)=>(+b.appProperties.tpt||0)-(+a.appProperties.tpt||0))[0];if(n&&n.appProperties.tph===tph&&(!n.appProperties.tpm||part))return{same:'data'};}
  let w=String(why||'');while(E.encode(w).length>100)w=w.slice(0,-1);
  const r=await X.put(null,{name:'Not finished '+name,parents:[await folder('Backups')],appProperties:mark({tpb:'new',tpt:String(at),tpw:w,tph,tpx,...(slot?{tpi:slot}:{}),...(part?{tpm:'1'}:{})})},new Blob([u],{type:'application/json'}));
  if(!r||!r.id||+r.size!==u.length||hash(await bodyOf(r.id,u.length))!==tpx)throw no('bad');
  for(const p of ptr){const m=/^[\w-]{1,200}$/.test(p.id)?await X.meta(p.id):null;if(!m||m.trashed||!sound(m,p.sha,p.size)||!m.appProperties||m.appProperties[p.song?'tpsong':'tpo']!==p.sha)throw no('gone');}
  if(away)throw no('away');await X.props(r.id,{tpb:'one'},undefined,name);return{id:r.id,size:u.length};}
async function oneRead({id,size,sha}){const r=/^[\w-]{1,200}$/.test(id)?await X.meta(id):null;if(!r||r.trashed||!r.appProperties||!r.appProperties.tpb)throw no('gone');const u=await bodyOf(id,+r.size);if(sha&&hash(u)!==sha)throw no('bad');return new TextDecoder().decode(u);}
// The student games that are open (Arena, Student codes; docs/PLAN-student-switches.md): one small file, codes only. The user's own script gives it to the student page.
// was = the version the change was made from ('' = there was none); another one there now: 'changed', nothing is written. Read back before it counts.
const GAME=/^[A-Z]\d?-[1-9]\d?-([1-9]\d?|R)$/,games=()=>X.find(`appProperties has { key='tps' and value='${X.SPACE}' } and appProperties has { key='tpgames' and value='open' } and trashed=false`);
async function openRead(r){let d=null;try{d=JSON.parse(await(await X.body(r.id)).text());}catch(e){if(e.code||e.status)throw e;}
  if(!d||d.v!==1||!Array.isArray(d.open)||d.open.some(k=>typeof k!=='string'||!GAME.test(k)))throw no('odd');return{id:r.id,rev:r.headRevisionId,open:d.open};}
async function openGet(){if(!X.signedIn())throw no('sign');const r=(await games())[0];return r?openRead(r):null;}
let openQ=Promise.resolve();const openSet=o=>{const r=openQ.then(()=>openPut(o));openQ=r.catch(()=>{});return r;};
async function openPut({open,was}){if(!X.signedIn())throw no('sign');if(away)throw no('away');if(!Array.isArray(open)||open.length>900||open.some(k=>typeof k!=='string'||!GAME.test(k)))throw no('odd');
  const L=[...new Set(open)].sort(),r=(await games())[0];if((r?r.headRevisionId:'')!==(was||''))throw no('changed');
  const p=await X.put(r?r.id:null,r?{}:{name:'Arena open games.json',parents:[await folder('Data')],appProperties:mark({tpgames:'open'})},new Blob([JSON.stringify({v:1,open:L})],{type:'application/json'}));
  const m=await X.meta(p.id),b=m&&await openRead(m);if(!b||b.open.join()!==L.join())throw no('bad');return b;}
// The keep rule: open here or not is written on the file; open nowhere and closed for 30 days everywhere: to the bin
async function pdfSweep(all){const F=all.filter(r=>r.appProperties.tpo),R=await tx(['files'],'readonly',S=>rq(S.get(PDFS)));if(!F.length&&!(R&&Object.keys(R.m).length))return;
  const now=Date.now();if(R){const d='d_'+R.dev,here=new Set(await songIds());
    for(const[s,e]of Object.entries(R.m)){const open=e.k.some(k=>here.has(k)),r=F.find(x=>x.id===e.id);
      if(!r){const x=await X.meta(e.id);if(x&&x.trashed&&open&&e.back){await X.props(e.id,{[d]:'open'},false);await pdfRec(m=>{if(m[s])delete m[s].back;});}else if(!x||!open)await pdfRec(m=>{delete m[s];});continue;}
      if(open){if(r.appProperties[d]!=='open'){await X.props(r.id,{[d]:'open'});r.appProperties[d]='open';}}
      else{if(r.appProperties[d]==='open'){await X.props(r.id,{[d]:String(now)});r.appProperties[d]=String(now);}await pdfRec(m=>{if(m[s]&&!m[s].k.some(k=>!e.k.includes(k)))delete m[s];});}}}
  for(const r of F){const v=Object.keys(r.appProperties).filter(k=>k.startsWith('d_')).map(k=>r.appProperties[k]);if(v.length&&v.every(x=>+x>0)&&Math.max(...v.map(Number))<now-KEEPDAYS*864e5)await X.trash(r.id);}}
async function pdfLeave(){const R=await tx(['files'],'readonly',F=>rq(F.get(PDFS)));if(R)for(const e of Object.values(R.m))await X.props(e.id,{['d_'+R.dev]:String(Date.now())}).catch(()=>{});}

// ---- A backup file was read on this device (moving over, plan 5.5). Nothing of it goes to Drive before the user has compared the numbers:
// the record '~hold' in the database stops every round, also after a reload. sent = the user has tapped Save to Drive; the check of what arrived is still to come.
let held=null;
const HOLD='~hold',getHold=async()=>held=await tx(['files'],'readonly',F=>rq(F.get(HOLD)))||null,putHold=o=>tx(['files'],'readwrite',F=>F.put(o)).then(()=>{held=o;paint();});
const holding=()=>!!held&&!held.sent;
async function hold(want){while(busy)await busy;await quiet();if(away||!X.signedIn()||!checked||waits.size||err||(await dirtyFiles()).size||holding())return false;
  await putHold({f:HOLD,at:Date.now(),want});clearTimeout(tm);tm=0;return true;}
// Everything in Drive read again and compared with the notes here, note by note. Snapshots are left out: they don't change.
// The state: what counts as no change in a save is no difference here either (its time, when the last backup was made); such a note is never sent, so it could never become equal
async function readBack(){const all=await known(),docs={},parts={},bad=new Set(),F=new Map();
  for(const r of all){const f=r.appProperties.tpf,a=r.appProperties.tpa;if(a)parts[a]=+r.size||0;if(f&&!f.startsWith('snap-')&&!F.has(f))F.set(f,r);}
  for(const[f,r]of F){const T=notes(f,(await read(r)).d),D=await docsOf(f);
    for(const p of new Set([...D.keys(),...Object.keys(T)])){const o=D.get(p),j=o?o.j:null,t=T[p]??null;if(f==='state'&&prog&&j!=null&&t!=null?!same(p,j,t):(o&&o.d)||(j==null)!==(t==null)||(j!=null&&!deep(JSON.parse(j),JSON.parse(t))))bad.add(f);if(t!=null)docs[p]=t;}}
  for(const o of await tx(['docs'],'readonly',D=>rq(D.getAll())))if(o.f[0]!=='~'&&!o.f.startsWith('snap-')&&o.j!=null&&!F.has(o.f))bad.add(o.f);
  return{docs,parts,bad:[...bad].map(name)};}
async function toDrive(){if(!held)return{why:'none'};if(!X.signedIn())return{why:'sign'};if(!ready())return{why:'wait'};
  sending=true;try{await prog.settle();await quiet();if(!held.sent)await putHold({...held,sent:Date.now()});
    for(let k=0;k<2;k++){
      for(let i=0;i<4;i++){while(busy)await busy;await round();if(waits.size)return{why:'ask'};if(!X.signedIn())return{why:'sign'};if(err)return{why:err};if(!(await dirtyFiles()).size)break;}
      const r=await readBack();if(!r.bad.length||k)return r;await prog.settle();await quiet();}   // something was changed while it was read: once more
  }catch(e){return{why:X.signedIn()?'fail':'sign'};}finally{sending=false;paint();}}
let sending=false;
// All numbers agree: only now this place calls itself the home of the data
async function done(v){await write('data/users/me/home',JSON.stringify(v));await tx(['files'],'readwrite',F=>F.delete(HOLD));held=null;paint();}

// ---- Rounds, one at a time
let since=0,began=0,lateT=0;   // since when something waits that is not in Drive
let busy=null,again=false,later=false,tm=0,laters=0,tries=0,err='',savedAt=0,checked=0,dirtyN=-1;
function kick(ms){clearTimeout(tm);tm=setTimeout(()=>{tm=0;round().catch(()=>{});},ms);}
// A device that lies open and untouched: every 30 seconds one look at the list of files, and a round only when Drive has something this device has not seen.
// Not while hidden, signed out, without internet, or while a round or a retry is on its way. It never asks Google for a new pass.
let every=0,looking=false,seen='';
async function look(){if(looking||busy||tm||holding()||document.hidden||navigator.onLine===false||!X.signedIn()||!ready())return;looking=true;
  try{const R=new Map(),all=await known();seat(all);for(const r of all){const f=r.appProperties.tpf;if(f&&!R.has(f))R.set(f,r);}
    const L=new Map((await tx(['files'],'readonly',F=>rq(F.getAll()))).map(x=>[x.f,x])),n=[];
    for(const[f,r]of R){const l=L.get(f);if(!l||l.id!==r.id||l.base!==r.headRevisionId)n.push(f+' '+r.id+' '+r.headRevisionId);}
    for(const[f,l]of L)if(l.id&&!R.has(f))n.push(f+' gone');
    const k=n.sort().join();if(!k){seen='';return;}if(k===seen||busy||tm||!ready())return;   // seen before: it waits for the user's answer
    await round();seen=err?'':k;
  }catch(e){}finally{looking=false;}}
const ready=()=>!!prog&&prog.ready();
async function dirtyFiles(){const s=new Set();for(const o of await tx(['docs'],'readonly',D=>rq(D.getAll())))if(o.d&&!(fileOf(o.p)==='state'&&o.was!=null&&prog&&same(o.p,o.was,o.j)))s.add(o.f);return s;}
function round(first){if(busy)return busy.then(()=>{if(dirtyN||more)kick(300);});clearTimeout(tm);tm=0;if(!X.signedIn()||(!first&&!ready()))return Promise.resolve();
  busy=(async()=>{const stops=[],t0=began=Date.now();let done=false;try{await getHold();paint();if(holding())return;
      for(let i=0;i<5;i++){again=later=more=false;stops.length=0;await songsUp();
        const all=await known(),R=new Map();if(!i)seat(all);for(const r of all){const f=r.appProperties.tpf;if(f&&!R.has(f))R.set(f,r);}   // oldest first: a second file of the same name is never used
        const L=(await tx(['files'],'readonly',F=>rq(F.getAll()))).map(x=>x.f),K=[...new Set([...R.keys(),...L,...await dirtyFiles()])].filter(f=>/^[\w-]+$/.test(f)).sort((a,b)=>(b.startsWith('snap-')-a.startsWith('snap-'))||(a<b?-1:1));
        for(const f of K){if(!X.signedIn())throw new Error('signin');try{await one(f,R.get(f));}catch(e){if(e instanceof Stop){if(e.message==='gone')waits.set(f,{kind:'gone'});else stops.push([f,e.message]);}else throw e;}}
        await songsDown(all);if(Date.now()-swept>216e5){swept=Date.now();await pdfSweep(all).catch(()=>{});}if(!again)break;}
      done=!later&&!stops.length&&!waits.size;tries=0;err=stops.some(s=>s[1]==='newer')?'newer':stops.length?'odd':'';checked=Date.now();if(later)kick([1500,3000,6000,10000][Math.min(laters++,3)]);else{laters=0;if(again)kick(3000);}}
    catch(e){if(X.signedIn()){folders={};err=e&&e.name==='QuotaExceededError'?'full':'fail';kick([5,15,60][Math.min(tries++,2)]*1000);}}
    finally{busy=null;dirtyN=(await dirtyFiles().catch(()=>({size:-1}))).size;since=!dirtyN?0:done?Math.max(since,t0):since||Date.now();paint();}})();return busy;}
// The user's tap on the button: save now. A round that hangs is broken off first (no sign of life for STUCK), one that moves is left alone. Never two at once
const STUCK=8000,soon=ms=>new Promise(r=>setTimeout(r,ms));
let pushing=null,taps=0;
function push(){taps++;if(pushing)return pushing;
  pushing=(async()=>{try{while(taps){taps=0;tries=0;const b=busy;while(b&&busy===b){X.unstick(STUCK);await Promise.race([b,soon(500)]);}
      let over=false;const r=round().then(()=>{over=true;});while(!over&&!taps)await Promise.race([r,soon(500)]);}}
    finally{pushing=null;paint();}})();paint();return pushing;}

// ---- One device at a time (plan 5.12). Each device has a small file of its own in Data (mark tpu): its name, a claim number, open or closed; Drive's time of that
// file says when the device was last used. The highest claim is the device in use. Only this device writes its own file, so no two overwrite each other, and no
// device's clock counts. Another one in use: this one is for looking only (away), and its unsaved work still goes to Drive. Nothing here locks: Use here always works.
const ACTIVE=600000,BEAT=180000,OLD=30*864e5;
let away=null,use=null;
const useNew=()=>{use={me:'',n:0,on:false,at:0,id:'',made:0,off:null,want:'',seen:new Map(),q:Promise.resolve(),taking:false,gone:false,swept:false};away=null;};useNew();
const above=(a,b)=>a.c!==b.c?a.c>b.c:a.u>b.u;
const topOf=()=>[...use.seen.values()].filter(x=>x.u!==use.me).reduce((m,x)=>!m||above(x,m)?x:m,null),lastClaim=()=>Math.max(use.n,0,...[...use.seen.values()].map(x=>x.c));
// What the list of files says. The list can be a moment behind: a claim once seen never goes back
function useSee(all){let mine='';
  for(const r of all){const a=r.appProperties,u=a.tpu;if(!u)continue;if(u===use.me)mine=mine||r.id;
    const x={u,name:String(a.tpn||'').slice(0,30)||'another device',c:+a.tpc||0,on:a.tpo==='1',at:Date.parse(r.modifiedTime)||0},o=use.seen.get(u);
    x.key=[u,x.c,x.on,x.at].join(' ');if(!o||x.c>o.c||(x.c===o.c&&x.at>=o.at))use.seen.set(u,x);}
  if(mine)use.id=mine;else if(Date.now()-use.made>60000)use.id='';}
async function useWrite(on){const t=Date.now(),old=use.seen.get(use.me),c=Math.max(use.n,old?old.c:0);
  const r=await X.put(use.id||null,{...(use.id?{}:{name:'in-use-'+X.device+'.json',parents:[await folder('Data')]}),appProperties:mark({tpu:use.me,tpn:X.device,tpc:String(c),tpo:on?'1':'0'})},new Blob([JSON.stringify({device:X.device,claim:c,open:on})],{type:'application/json'}));
  if(!use.id)use.made=t;use.id=r.id;use.on=on;use.at=t;const at=Date.parse(r.modifiedTime)||0;if(at)use.off=at-Date.now();
  use.seen.set(use.me,{u:use.me,name:X.device,c,on,at,key:''});}
const setAway=x=>{const k=away&&away.key;away=x;if(x||k)paint();};
const claim=async()=>{const n=use.n;use.n=lastClaim()+1;try{await useWrite(true);}catch(e){use.n=n;throw e;}use.want='';setAway(null);
  setTimeout(()=>{if(use.n&&!use.gone&&!busy)known().then(seat).catch(()=>{});},4000);};   // two that opened in the same second: seen at once, not after 30 seconds
const seat=all=>use.q=use.q.then(()=>seatNow(all)).catch(()=>{});
async function seatNow(all){if(!prog||!prog.used||use.taking||use.gone||!X.signedIn())return;
  if(!use.me)use.me=(await pdfRec()).dev;useSee(all);const top=topOf(),used=prog.used();
  if(use.n&&(!top||above({c:use.n,u:use.me},top))){setAway(null);if(!use.on||(used>use.at&&Date.now()-use.at>BEAT))await useWrite(true);
    if(!use.swept&&use.off!==null){use.swept=true;for(const r of all)if(r.appProperties.tpu&&r.appProperties.tpu!==use.me&&Date.parse(r.modifiedTime)<Date.now()+use.off-OLD)await X.trash(r.id);}return;}
  if(document.hidden)return;   // a sleeping device takes nothing over; it looks again when it comes back
  if(!top||!top.on||use.want===top.key)return claim();
  if(!use.n&&!away){if(use.off===null)await useWrite(false);   // only to learn Drive's time
    if(use.off!==null&&Date.now()+use.off-top.at>ACTIVE)return claim();}
  use.on=false;setAway({...top,first:!use.n});}
// The user's tap. Without Google it works too: then the claim follows later, unless the other device was used again in the meantime
async function useHere(){if(!away||use.taking)return;use.taking=true;use.want=away.key;paint();
  try{if(X.signedIn()&&navigator.onLine!==false)await Promise.race([(async()=>{await use.q;while(busy)await busy;useSee(await known());const n=use.n;use.n=lastClaim()+1;try{await useWrite(true);}catch(e){use.n=n;throw e;}use.want='';await round();while(busy)await busy;})(),new Promise(r=>setTimeout(r,15000))]);}
  catch{}finally{use.taking=false;away=null;paint();}}
async function useLeave(){use.gone=true;await use.q;if(use.n&&!away&&use.on&&X.signedIn())await useWrite(false);}
function useBye(){if(use.n&&!away&&use.on&&use.id&&X.signedIn()){use.on=false;X.bye(use.id,{tpo:'0'});}}
const awayNow=()=>{if(!away)return null;const m=use.off===null?-1:Math.max(0,Math.floor((Date.now()+use.off-away.at)/60000));
  return{who:away.name==='another device'?away.name:(away.name===X.device?'the other ':'the ')+away.name,here:X.device==='another device'?'device':X.device,ago:m<0?'':m<1?'just now':m===1?'1 minute ago':m<120?m+' minutes ago':Math.floor(m/60)+' hours ago',first:!!away.first,taking:use.taking};};

// ---- What the pill shows
function state(){const n=dirtyN!==0,aw=awayNow(),s=(k,t,more)=>({k,t,more,savedAt,until:X.until(),away:aw});
  if(sending)return s('wait','Saving…'+(left&&' '+left),'The backup file goes to Google Drive, then it is read back and compared.'+(left&&' Sound files: part '+left+'.'));
  if(holding())return s('hold','Check the backup','The data from the backup file is on this device only. Compare the numbers, then save it to Google Drive.');
  if(waits.size)return s('ask',[...waits.values()].some(w=>w.kind==='both')?'Two versions: choose':'Not saved: tap','');
  if(err==='newer')return s('bad','Close and reopen','Drive has data of a newer Teacher\'s Pet. Nothing is read or saved until this one is closed and opened again.');
  if(!X.signedIn())return s('sign','Sign in to save',X.why());
  if(navigator.onLine===false)return s(n?'wait':'ok',n?'Not saved yet':'Saved','No internet. Your work is on this device and goes to Google Drive by itself later.');
  if(pushing)return s('wait','Saving…'+(left&&' '+left),'');
  const late=n&&since&&err!=='odd'&&err!=='newer'&&err!=='full'&&!(left&&Date.now()-X.moved()<20000)&&!(busy&&!err&&Date.now()-began<10000)?Math.floor((Date.now()-since)/60000):0;   // songs that are moving are no fault, nor a round that has only just begun (back from sleep, or signed in again)
  if(late>=2)return s('bad','Not saved for '+(late<120?late+' min':Math.floor(late/60)+' hours')+'. Try again','Your work is on this device. '+(later?'Google Drive has something newer; it goes on when no window is open and nothing is being typed.':'Google Drive does not answer.')+' Tap to try again now.');
  if(err)return s('bad','Not saved',err==='odd'?'A file in Google Drive can\'t be read. Nothing is saved over it.':err==='full'?'This device has no room left.':'Google Drive does not answer. Your work is on this device; it tries again by itself.');
  if(aw)return s('away','In use on '+aw.who,'This device is for looking only.'+(n?' Its last changes still go to Google Drive.':''));
  if(busy&&!checked)return s('wait','Checking…','');
  if(held&&!n)return s('hold','Check Drive','The data from the backup file is in Google Drive, but not all of it was compared yet.');
  return n?s('wait','Not saved yet','It goes to Google Drive in a moment.'+(left&&' Sound files: part '+left+'.')):s('ok','Saved',savedAt?'':'Nothing new to save.');}
const paint=()=>{if(since&&prog&&!lateT)lateT=setTimeout(()=>{lateT=0;paint();},15000);X.changed(state());};

return{folder,fileOf,name,state,paint,kick,round,push,dirtyFiles,
  calls:{load:getHold,hold,toDrive,done,held:()=>held,got:(v,k='got')=>putHold({...held,[k]:v}),get,list,set:write,del:p=>write(p,null),up,drop,blob,pdfHas,pdfSend,pdfGet,fileHas,fileSend,fileGet,oneList,oneMake,oneRead,openGet,openSet,useHere},pdfLeave,useLeave,useBye,isAway:()=>!!away,
  attach(p){prog=p;use.gone=false;getHold().then(paint,()=>{});dirtyN=-1;seen='';kick(0);clearInterval(every);every=setInterval(look,30000);},detach(){prog=null;use.n=0;use.on=use.gone=false;use.want='';away=null;clearTimeout(tm);tm=0;clearInterval(every);},
  quiet,again:()=>{if(ready())kick(0);},
  // the first question that waits, and its answer: 'drive' | 'mine' | 'again' (put a missing file back)
  ask:()=>{const x=[...waits][0];return x?{f:x[0],name:name(x[0]),...x[1]}:null;},
  answer(f,use){const w=waits.get(f);if(!w)return;answers.set(f,use==='again'?'again':{rev:w.rev,use});waits.delete(f);since=Date.now();paint();kick(0);},
  empty:async()=>!(await tx(['docs'],'readonly',D=>rq(D.count()))),
  async clear(){prog=null;clearTimeout(tm);tm=0;clearInterval(every);X.unstick(0);if(busy)await busy;if(dbp){(await dbp).close();dbp=null;}
    held=null;folders={};useNew();waits.clear();answers.clear();dirtyN=-1;savedAt=checked=tries=laters=swept=since=0;err=seen='';}};
};
