'use strict';
// Teacher's Pet, sign-in page (PLAN-one-page.md, sections 4 and 5). The data: data.js.
// The access token lives in the variable `token` only: never stored, logged or handed to the program.
(()=>{
const CLIENT='1093915404015-agjo8gct7lthdf13viodgbto9ghbmjf5.apps.googleusercontent.com';
const SCOPE='https://www.googleapis.com/auth/drive.file';   // only files this page made
const API='https://www.googleapis.com/drive/v3/files',UP='https://www.googleapis.com/upload/drive/v3/files';
// Two spaces that never mix: marks and folder in Drive, database on the device. REAL is on since Dec 25, 2026 (the user's yes, plan 5.18); false = the test space.
const REAL=true;
const SPACE=REAL?'real':'test',OTHER=REAL?'test':'real',FOLDER=REAL?"Teacher's Pet":"Teacher's Pet Test (made-up data, can be deleted)";
const $=id=>document.getElementById(id),PROG=window.TP_PROGRAMS;
const clock=t=>new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const sec=ms=>(ms/1000).toFixed(1)+' s';
const mb=n=>(n/1048576).toFixed(1)+' MB';
const log=m=>{const li=document.createElement('li');li.textContent=clock(Date.now())+'  '+m;$('log').append(li);};
const device=/iPad/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1)?'iPad':/Windows/.test(navigator.userAgent)?'Windows PC':'another device';
$('pub').textContent=PROG.published;document.querySelector('.warn').hidden=REAL;

// ---- Sign in
let token='',until=0,tc=null,waiting=null;
const signedIn=()=>!!token&&Date.now()<until;
class Say extends Error{}
function paint(){
  const on=signedIn();
  $('who').textContent=on?'Signed in until '+clock(until)+'.':until?'Google wants you to sign in again (about once an hour).':'Not signed in.';
  $('signin').hidden=on;$('signout').hidden=!on;$('signin').textContent=until?'Sign in again':'Sign in with Google';
  $('file').disabled=!on;DATA.paint();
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
// Also called from the pill in the program, by the user's tap there
async function signIn(){
  if(!tc)return'Google\'s sign-in is not loaded here. '+(navigator.onLine===false?'No internet.':'Close Teacher\'s Pet (Control Room, Backup), reload the page and try again.');
  if(waiting)waiting.no(new Say('Another sign-in was started.'));
  const t0=performance.now(),again=until>0;
  try{await new Promise((ok,no)=>{waiting={ok,no};tc.requestAccessToken({prompt:''});});
    paint();log((again?'Signed in again':'Signed in')+' after '+sec(performance.now()-t0)+', until '+clock(until)+'.');
    DATA.again();look().catch(()=>{});return'';
  }catch(e){fail(e,'who');return e instanceof Say?e.message:'Sign-in did not work.';}
}
$('signin').onclick=signIn;
function signOut(){token='';until=0;paint();list();log('Signed out here.');}
$('signout').onclick=signOut;
const say=(id,m)=>{$(id).textContent=m;};
function fail(e,id){const m=e instanceof Say?e.message:navigator.onLine===false?'No internet.':'It did not work ('+(e&&e.name||'error')+').';say(id,m);log(m);}

// ---- Every request to Google has a time limit (order 57): one that never gets an answer (the iPad slept, or changed networks in the middle) held up everything after it.
// The limit counts from the last sign of life: a part sent, a part that came. A big file on slow internet goes on as long as it moves.
// own: the user's tap does not break it off (a backup, a copy, the Sheets: nothing that is simply tried again)
const live=new Set(),QUICK=40000,UPLOAD=90000,LONG=150000,TICK=1000;let ticking=0,lastTick=0,movedAt=0;
function tick(){const now=Date.now(),slept=now-lastTick>5000;lastTick=now;
  for(const r of live){if(slept&&!r.grace){r.grace=true;r.last=Math.max(r.last,now-r.limit+5000);}   // after a sleep an answer that is already here gets a moment to be read
    if(now-r.last>=r.limit)r.stop();}
  if(!live.size){clearInterval(ticking);ticking=0;}}
const alive=r=>{r.last=movedAt=Date.now();r.grace=false;};
// Breaks off what has shown no sign of life for ms; says how many that were
function unstick(ms){let n=0;for(const r of live)if(!r.own&&Date.now()-r.last>=ms){r.stop();n++;}return n;}
async function net(url,o,limit,own){
  const r={limit:limit*(window.__fast||1),own:!!own,last:Date.now(),grace:false,stop:()=>{}},late=()=>Object.assign(new Error('no answer'),{name:'NoAnswer'});let over=false;
  live.add(r);if(!ticking){lastTick=Date.now();ticking=setInterval(tick,TICK);}
  try{
    // Only this kind of request tells how much of it has gone out
    if(o.method==='PUT'&&o.body)return await new Promise((ok,no)=>{const x=new XMLHttpRequest();x.open('PUT',url);x.responseType='arraybuffer';for(const k in o.headers||{})x.setRequestHeader(k,o.headers[k]);
      r.stop=()=>{over=true;x.abort();no(late());};x.upload.onprogress=()=>alive(r);x.onprogress=()=>alive(r);x.onerror=x.onabort=()=>no(over?late():new TypeError('network'));
      x.onload=()=>{alive(r);const h=new Headers();for(const l of x.getAllResponseHeaders().split('\r\n')){const i=l.indexOf(':');if(i>0)try{h.append(l.slice(0,i),l.slice(i+1).trim());}catch{}}
        ok(new Response([204,205,304].includes(x.status)?null:x.response,{status:x.status,headers:h}));};x.send(o.body);});
    const c=new AbortController();r.stop=()=>{over=true;c.abort();};
    const a=await fetch(url,{...o,signal:c.signal}),L=[];alive(r);
    if(a.body)for(const d=a.body.getReader();;){const p=await d.read();if(p.done)break;L.push(p.value);alive(r);}   // the time limit also holds for an answer that stops in the middle
    return new Response([204,205,304].includes(a.status)?null:new Blob(L),{status:a.status,headers:a.headers});
  }catch(e){throw over?late():e;}finally{live.delete(r);}}

// ---- Drive
async function api(url,o={},limit=0,own=false){
  if(!signedIn()){drop();throw Object.assign(new Say('Sign in first.'),{code:'sign'});}
  const r=await net(url,{...o,headers:{...(o.headers||{}),authorization:'Bearer '+token}},limit||(o.method==='PUT'?UPLOAD:QUICK),own);
  if(r.status===401){drop();throw Object.assign(new Say('Google wants you to sign in again.'),{code:'sign'});}
  if(!r.ok){let why='';const st=r.status;try{why=(await r.json()).error.errors[0].reason;}catch{}throw Object.assign(new Say('Google Drive said no ('+r.status+(/^\w{1,40}$/.test(why)?', '+why:'')+').'),{status:st,why});}
  return r;
}
const META='id,name,headRevisionId,modifiedTime,size,sha256Checksum,appProperties';
async function find(kind){
  const q=`appProperties has { key='tp' and value='${kind}' } and trashed=false`;
  const r=await(await api(API+'?'+new URLSearchParams({q,orderBy:'createdTime',pageSize:'10',fields:`files(${META})`}))).json();
  return r.files[0]||null;
}
let folderId='';
async function folder(){
  if(folderId)return folderId;if(REAL)return folderId=await DATA.folder('Program');   // one folder for the program and the data
  const f=await find('proof-folder');if(f)return folderId=f.id;
  const r=await(await api(API+'?fields=id',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:FOLDER,mimeType:'application/vnd.google-apps.folder',appProperties:{tp:'proof-folder'}})})).json();
  return folderId=r.id;
}
// Any size, new file or new contents of an old one. Returns Drive's word on what it stored.
async function send(id,meta,blob,own){
  const s=await api((id?UP+'/'+encodeURIComponent(id):UP)+'?uploadType=resumable&fields='+META,{method:id?'PATCH':'POST',headers:{'content-type':'application/json','x-upload-content-type':blob.type},body:JSON.stringify(meta)},0,own);
  const to=s.headers.get('location')||'';if(!to.startsWith(UP))throw new Say('Drive did not say where to send the file.');
  try{return await(await api(to,{method:'PUT',headers:{'content-type':blob.type},body:blob},0,own)).json();}
  catch(e){if(e.code||e.status)throw e;   // no answer: did it arrive? Asked at the same place, so nothing is sent twice; if not, that place is closed, so that nothing can arrive later
    let r=null;try{r=await net(to,{method:'PUT',headers:{authorization:'Bearer '+token,'content-range':'bytes */'+blob.size}},QUICK/4,own);}catch{throw e;}
    // Yes: a new file is done. For a data file the next round looks at what is in it (its mark, data.js): Drive may name a version another device saved since
    if(r.ok){if(!id&&!(meta.appProperties&&meta.appProperties.tpf))return await r.json();throw e;}
    net(to,{method:'DELETE',headers:{authorization:'Bearer '+token}},QUICK/4,own).catch(()=>{});throw e;}
}
// A big file in parts of one size: a cut asks Drive how much it has and goes on there. get(i) gives part i; the file is there only when all of it has come.
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function big(meta,size,len,get,tell){let to='',at=0,bad=0;const F='?uploadType=resumable&fields=id,name,size,sha256Checksum,appProperties',quota=w=>/quota/i.test(w||'')&&!/rate|user/i.test(w);
  const ask=(body,range)=>{if(!signedIn()){drop();throw Object.assign(new Say('Sign in first.'),{code:'sign'});}return net(to,{method:'PUT',headers:{authorization:'Bearer '+token,'content-range':'bytes '+range+'/'+size},...(body?{body}:{})},body?UPLOAD:QUICK);};
  // Drive's answer: the finished file, or how far it is. Google may not let a page read how far (range): then a sent part counts as come, and after a cut it starts again
  const word=async(r,sent)=>{if(r.ok)return await r.json();const g=/-(\d+)$/.exec(r.headers.get('range')||'');
    if(r.status===308){if(g)at=+g[1]+1;else if(sent)at+=sent;else to='';return null;}
    if(r.status===401){drop();throw Object.assign(new Say('Google wants you to sign in again.'),{code:'sign'});}
    let why='';try{why=(await r.json()).error.errors[0].reason;}catch{}if(quota(why))throw Object.assign(new Say('Google Drive is full.'),{code:'full'});
    if([400,404,410].includes(r.status))to='';throw new Error('upload '+r.status);};
  for(;;){try{
      if(!to){const s=await api(UP+F,{method:'POST',headers:{'content-type':'application/json','x-upload-content-type':'application/pdf','x-upload-content-length':String(size)},body:JSON.stringify(meta)});to=s.headers.get('location')||'';at=0;if(!to.startsWith(UP)){to='';throw new Error('where');}}
      if(at>=size){const f=await word(await ask(null,'*'),0);if(f)return f;if(at>=size)throw new Error('end');continue;}
      const b=(await get(Math.floor(at/len))).subarray(at%len),f=await word(await ask(b,at+'-'+(at+b.length-1)),b.length);if(f)return f;bad=0;tell(at);
    }catch(e){if(e.code)throw e;if(quota(e.why))throw Object.assign(new Say('Google Drive is full.'),{code:'full'});if(++bad>5)throw e;
      await pause([1,3,8,15,30][bad-1]*1000*(window.__fast||1));if(to)try{const f=await word(await ask(null,'*'),0);if(f)return f;}catch(x){if(x.code)throw x;}}}}
async function slice(id,at,n){for(let i=0;;i++)try{const b=new Uint8Array(await(await api(API+'/'+enc(id)+'?alt=media',{headers:{range:'bytes='+at+'-'+(at+n-1)}})).arrayBuffer());if(b.length!==n)throw new Error('cut');return b;}catch(e){if(e.code||i>3||(e.status>=400&&e.status<500&&e.status!==429))throw e;await pause([1,3,8,15][i]*1000*(window.__fast||1));}}
const put=async(old,kind,name,blob)=>send(old&&old.id,old?{}:{name,parents:[await folder()],appProperties:{tp:kind}},blob);

// ---- The data (data.js). It gets these calls, never the token
const one=r=>r.json(),enc=encodeURIComponent;
const DATA=window.TP_DATA({SPACE,FOLDER,REAL,device,signedIn,until:()=>until,why:()=>until?'Google wants a new sign-in about once an hour. Your work goes on and stays on this device until then.':'Your work stays on this device until you sign in.',
  async find(q){const out=[];let t='';do{const r=await one(await api(API+'?'+new URLSearchParams({q,orderBy:'createdTime',pageSize:'1000',fields:`nextPageToken,files(${META},description)`,...(t?{pageToken:t}:{})})));out.push(...r.files);t=r.nextPageToken||'';}while(t);return out;},
  async meta(id){try{return await one(await api(API+'/'+enc(id)+'?fields=trashed,'+META));}catch(e){if(e.status===404)return null;throw e;}},
  body:(id,rev)=>api(API+'/'+enc(id)+(rev?'/revisions/'+enc(rev):'')+'?alt=media'),
  revisions:async id=>(await one(await api(API+'/'+enc(id)+'/revisions?pageSize=1000&fields=revisions(id)'))).revisions.map(x=>x.id),
  put:(id,meta,blob)=>send(id,meta,blob),big,part:slice,unstick,moved:()=>movedAt,
  props:(id,appProperties,trashed,name)=>api(API+'/'+enc(id)+'?fields=id',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({appProperties,...(name?{name}:{}),...(trashed===undefined?{}:{trashed})})}),
  make:async(name,appProperties,parent)=>(await one(await api(API+'?fields=id',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,appProperties,mimeType:'application/vnd.google-apps.folder',...(parent?{parents:[parent]}:{})})}))).id,
  trash:async id=>{try{await api(API+'/'+enc(id)+'?fields=id',{method:'PATCH',headers:{'content-type':'application/json'},body:'{"trashed":true}'});}catch(e){if(e.status!==404)throw e;}},
  // the page goes away (closed, reloaded): one short request that may still go out
  bye:(id,appProperties)=>{fetch(API+'/'+enc(id)+'?fields=id',{method:'PATCH',keepalive:true,headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({appProperties})}).catch(()=>{});},
  changed(s){$('datasay').textContent=s.t+'.'+(s.more?' '+s.more:'')+(s.savedAt?' Last saved to Google Drive at '+clock(s.savedAt)+'.':'');if(told)try{told(s);}catch{}}});
document.addEventListener('visibilitychange',()=>{paint();if(document.hidden)setTimeout(DATA.again,300);else{DATA.again();setTimeout(()=>unstick(15000),4000);}});
addEventListener('pagehide',()=>DATA.useBye());addEventListener('online',()=>{DATA.again();setTimeout(()=>unstick(5000),1000);});addEventListener('offline',DATA.paint);

// ---- The gradebook workbook and the backup files (plan 5.15): the few calls Teacher's Pet makes, by the tool names it knows; everything else is refused.
// Files are found by our marks, never by name or place: tpg=book (the workbook), tpb=<day> or 'hand' (a backup)
// ---- Google's own window for choosing a Sheet (plan 5.17). The page may open only what was made here or chosen there.
// What a chosen Sheet is for is marked on the file (tpk=exam or roster), so that every device knows it: TOOLS below refuses the rest.
const APP='1093915404015';   // the project's number, not a secret. No key: Google's window is tried without one first
let gp=null,picking=null;
function loadPicker(){return gp=gp||new Promise((ok,no)=>{   // at the first tap, not at the start. As with the sign-in, Google allows no fixed copy, so there is no integrity value
  const bad=()=>{gp=null;no(oops('picker',"Google's window for choosing a file did not load. No internet, or it is blocked here."));},s=document.createElement('script'),t=setTimeout(bad,20000);
  s.src='https://apis.google.com/js/api.js';s.onerror=bad;s.onload=()=>gapi.load('picker',{callback:()=>{clearTimeout(t);ok();},onerror:bad});document.head.append(s);});}
async function pick(o){
  if(!['exam','roster'].includes(o.kind))throw oops('not_available','This choice is not there in this version.');
  if(!signedIn()){drop();throw oops('sign','Sign in first.');}
  if(picking)picking(null);
  let on=true,box=null;const said=new Promise(r=>{picking=v=>{on=false;r(v);};}),mine=picking,back=document.activeElement;
  $('picksay').textContent=String(o.title||'Choose a Google Sheet').slice(0,120);$('pickbar').hidden=false;
  try{
    await Promise.race([loadPicker(),said]);if(!on)return null;
    const P=google.picker,view=()=>new P.DocsView(P.ViewId.SPREADSHEETS).setMode(P.DocsViewMode.LIST),b=new P.PickerBuilder();
    if(/^[\w-]{20,}$/.test(o.id||''))b.addView(view().setFileIds(o.id));   // the one used so far is offered first
    box=b.addView(view()).setOAuthToken(token).setAppId(APP).setOrigin(location.origin).setTitle('Choose a Google Sheet').setSize(Math.min(1051,innerWidth-16),Math.min(650,innerHeight-130))
      .setCallback(d=>{if(d.action===P.Action.PICKED)mine({ok:(d.docs||[])[0]});else if(d.action===P.Action.CANCEL)mine(null);else if(d.action===P.Action.ERROR)mine({bad:1});}).build();
    box.setVisible(true);
    const v=await said;if(!v)return null;if(v.bad||!v.ok||!v.ok.id)throw oops('picker',"Google's window for choosing a file did not work.");
    let f;try{f=await one(await api(API+'/'+enc(v.ok.id)+'?fields=id,name,mimeType,webViewLink,appProperties'));}catch(e){if(e.status)throw oops('picker','Google did not let this page open that file ('+e.status+').');throw e;}
    if(f.mimeType!=='application/vnd.google-apps.spreadsheet')throw oops('wrong','That is not a Google Sheet.');
    if(f.appProperties&&/^student/.test(f.appProperties.tpk||''))throw oops('wrong',"That is Teacher's Pet's own workbook with the students' contacts, not the Sheet that is asked for.");
    if(f.appProperties&&(f.appProperties.tpg||f.appProperties.tpf))throw oops('wrong',"That is Teacher's Pet's own gradebook, not the Sheet that is asked for.");
    kinds.delete(f.id);
    try{await api(API+'/'+enc(f.id)+'?fields=id',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({appProperties:{tps:SPACE,tpk:o.kind}})});}
    catch(e){if(e.status!==403)throw e;if(o.kind==='exam')throw oops('wrong','You can only look at that Sheet, not change it.');kinds.set(f.id,'roster');}   // a roster that is only shared for reading works; nothing can be written to it anyway
    log('Chosen in Google\'s window: a Sheet for '+(o.kind==='exam'?'the exam versions':'the rosters')+'.');
    return{id:f.id,title:f.name,url:f.webViewLink};
  }finally{if(picking===mine)picking=null;if(!picking)$('pickbar').hidden=true;if(box)try{box.setVisible(false);box.dispose();}catch{}try{if(back)back.focus();}catch{}}
}
$('pickno').onclick=()=>{if(picking)picking(null);};
// What a file is for. Asked from Drive once per opening of the page; ours without the mark (the gradebook) stay as they were
const kinds=new Map();
async function kindOf(id){if(!kinds.has(id)){const p=(await one(await api(API+'/'+enc(id)+'?fields=appProperties'))).appProperties||{};kinds.set(id,p.tpg?'':p.tpk||'');}return kinds.get(id);}
// The students' workbook (tpk=students; plan-roster-workbook 13): single rows are changed, rows and tabs added; never a whole tab, never a delete, whatever the program asks. Its copies (tpk=studentcopy) are only read.
const STUD="Teacher's Pet Students",STABS=['Students','Contacts','Log','Lists','Colleagues','History'],XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const noStud=()=>oops('refused',"In the students' workbook only single rows are changed and new ones added.");
const mine=()=>{if(DATA.isAway())throw oops('away','Another device is in use. This one only looks.');};
function studRow(range,values){const m=/^'(\w+)'!A(\d+):[A-Z]{1,2}(\d+)$/.exec(range);if(!m||!STABS.includes(m[1])||m[1]==='History'||m[2]!==m[3]||+m[2]<2||!Array.isArray(values)||values.length!==1)throw noStud();mine();}
function studBatch(L){const made=new Set();mine();for(const r of L){const n=Object.keys(r),a=r[n[0]];if(n.length!==1)throw noStud();
  if(n[0]==='addSheet'&&STABS.includes(a.properties.title))made.add(a.properties.sheetId);
  else if(!(n[0]==='updateCells'&&made.has(a.start.sheetId)&&!a.start.rowIndex&&a.rows.length===1))throw noStud();}}
async function append(a){if(!STABS.some(t=>a.range==="'"+t+"'!A1")||!Array.isArray(a.values)||!a.values.length||a.values.length>200||await kindOf(a.spreadsheetId)!=='students')throw noStud();mine();
  return sheet(enc(a.spreadsheetId)+'/values/'+enc(a.range)+':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',sent('POST',{values:a.values}));}
// A copy of the day (or one by hand, with a time), as a Sheet and as an .xlsx file that Google Drive brings to the PC. What is there of today's is kept; what is missing is made
async function studCopy(a){const m=/^Teacher's Pet Students (\d{4}-\d\d-\d\d)( \d{4} [a-z ]{1,30})?$/.exec(a.title||'');if(!m||await kindOf(a.fileId)!=='students')throw noStud();mine();
  const day=m[2]?'hand':m[1],was=m[2]?[]:await marked('tpy',day),x=f=>/\.xlsx$/.test(f.name),meta=n=>({name:n,appProperties:{tps:SPACE,tpk:'studentcopy',tpy:day}}),parents=[await DATA.folder('StudentCopies')];
  const c=was.find(f=>!x(f))||await one(await api(API+'/'+enc(a.fileId)+'/copy?fields='+GINFO,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...meta(a.title),parents})},LONG,true));kinds.set(c.id,'studentcopy');
  if(!was.some(x)){const b=await(await api(API+'/'+enc(c.id)+'/export?mimeType='+enc(XLSX),{},LONG,true)).blob();if(!b.size)throw oops('server_unavailable','The copy came back empty.');
    const f=await send(null,{...meta(a.title+'.xlsx'),parents},new Blob([b],{type:XLSX}),true);if(+f.size!==b.size)throw oops('server_unavailable','The copy did not arrive complete.');}
  return asFile(c);}
const VERS=/^'versions'(![A-Z]+\d*(:[A-Z]+\d*)?)?$/i,only=()=>oops('refused','In that Sheet only the tab Versions may be read or changed.');
async function mayWrite(id,range,values){const k=await kindOf(id);if(k==='students')return studRow(range,values);if(k==='studentcopy')throw noStud();if(k==='roster')throw oops('refused','The roster workbook is only read, never changed.');if(k==='exam'&&!VERS.test(range))throw only();}
async function mayBatch(id,L){const k=await kindOf(id);if(k==='students')return studBatch(L);if(k==='studentcopy')throw noStud();if(k==='roster')throw oops('refused','The roster workbook is only read, never changed.');if(k!=='exam')return;
  const have=((await sheet(enc(id)+'?fields=sheets.properties(sheetId,title)')).sheets||[]).map(x=>x.properties),v=have.find(x=>/^versions$/i.test(x.title));let tab=v?v.sheetId||0:null;
  for(const r of L){const n=Object.keys(r),a=r[n[0]];if(n.length!==1)throw only();
    if(n[0]==='addSheet'){if(tab!==null||a.properties.title!=='Versions')throw only();tab=a.properties.sheetId;}
    else if(n[0]==='updateSheetProperties'){if(tab===null||a.properties.sheetId!==tab||!/^gridProperties\.\w+(,gridProperties\.\w+)*$/.test(a.fields))throw only();}
    else if(n[0]==='repeatCell'){if(tab===null||a.range.sheetId!==tab)throw only();}
    else throw only();}}
const SHEETS='https://sheets.googleapis.com/v4/spreadsheets/',GINFO='id,name,parents,webViewLink,trashed,createdTime,modifiedTime,size';
const oops=(code,m)=>Object.assign(new Say(m),{code});
const asFile=f=>({id:f.id,title:f.name,parentId:(f.parents||[])[0],viewUrl:f.webViewLink,createdTime:f.createdTime,modifiedTime:f.modifiedTime,fileSize:f.size,trashed:!!f.trashed});
const marked=async(k,v)=>(await one(await api(API+'?'+new URLSearchParams({q:`appProperties has { key='tps' and value='${SPACE}' } and appProperties has { key='${k}' and value='${v}' } and trashed=false`,orderBy:'createdTime',pageSize:'10',fields:`files(${GINFO})`})))).files;
const BACKUP=/^Teachers-Pet-backup-(\d{4}-\d\d-\d\d)(-\d{4})?-page\.json$/;
async function search(q){let m;
  if(/^title = 'Teacher\\'s Pet' and mimeType = 'application\/vnd\.google-apps\.folder'/.test(q))return[{id:'root',title:FOLDER}];
  if(m=/^title = '(Grades|Backups)' and parentId = 'root' and /.exec(q))return[{id:await DATA.folder(m[1]==='Grades'?'Gradebook':'Backups'),title:m[1]}];
  if(/^parentId = '[^']+' and mimeType = 'application\/vnd\.google-apps\.spreadsheet'/.test(q)||/^\(title contains 'Teacher\\'s Pet Data'/.test(q))return(await marked('tpg','book')).map(asFile);
  if((m=/^title = '([^']+)'$/.exec(q))&&(m=BACKUP.exec(m[1]))&&!m[2])return(await marked('tpb',m[1])).map(asFile);
  if(/^title = 'Teacher\\'s Pet Students' and mimeType = 'application\/vnd\.google-apps\.spreadsheet'/.test(q))return(await marked('tpk','students')).map(asFile);
  throw oops('not_available','This search is not there in this version.');}
async function create(a){const b=BACKUP.exec(a.title||'');
  if(b&&a.contentMimeType==='application/json')return asFile(await send(null,{name:a.title,parents:[await DATA.folder('Backups')],appProperties:{tps:SPACE,tpb:b[2]?'hand':b[1]}},new Blob([a.textContent],{type:'application/json'}),true));
  if(a.title===STUD&&a.contentMimeType==='application/vnd.google-apps.spreadsheet'){mine();const w=(await marked('tpk','students'))[0];if(w)return asFile(w);
    const f=await one(await api(API+'?fields='+GINFO,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:STUD,mimeType:a.contentMimeType,parents:[await DATA.folder('Students')],appProperties:{tps:SPACE,tpk:'students'}})}));
    return asFile((await marked('tpk','students'))[0]||f);}
  if(a.contentMimeType!=='text/csv')throw oops('not_available','This file is not made in this version.');
  // One workbook, not two: asked before and after making it. Two devices in the same second: the oldest counts, the other is left alone
  const was=(await marked('tpg','book'))[0];if(was)return asFile(was);
  const f=await one(await api(API+'?fields='+GINFO,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:a.title,mimeType:'application/vnd.google-apps.spreadsheet',parents:[await DATA.folder('Gradebook')],appProperties:{tps:SPACE,tpg:'book'}})}));
  return asFile((await marked('tpg','book'))[0]||f);}
// One request to Sheets at a time (Google counts them per minute); told to slow down, it waits longer each time
let row=Promise.resolve();
const sheet=(path,o)=>{const go=async()=>{for(let w=2000;;w*=2)try{return await one(await api(SHEETS+path,o,LONG,true));}catch(e){if(e.status!==429)throw e;if(w>32000)throw oops('rate_limited','Too many requests.');await new Promise(r=>setTimeout(r,w));}},r=row.then(go);row=r.catch(()=>{});return r;};
const sent=(method,b)=>({method,headers:{'content-type':'application/json'},body:JSON.stringify(b)});
const TOOLS={
  'Google Drive search_files':async a=>({files:await search(String(a.query))}),
  'Google Drive get_file_metadata':async a=>asFile(await one(await api(API+'/'+enc(a.fileId)+'?fields='+GINFO))),
  'Google Drive create_file':create,'Google Drive copy_file':studCopy,'Google Sheets append_values':append,
  'Google Drive update_file':async a=>{if(Object.keys(a).some(k=>k!=='fileId'&&k!=='parentId'))throw oops('not_available','This change is not there in this version.');return{id:a.fileId};},   // the workbook is made in its folder already
  'Google Sheets get_spreadsheet':async a=>{if((a.ranges||a.includeGridData||/data/i.test([].concat(a.fields).join()))&&await kindOf(a.spreadsheetId)==='exam')throw only();const q=new URLSearchParams({fields:[].concat(a.fields).join(',')});for(const r of a.ranges||[])q.append('ranges',r);if(a.includeGridData)q.set('includeGridData','true');
    // Sheets answers for a file in the bin too, so Drive is asked first
    if(!a.ranges&&(await one(await api(API+'/'+enc(a.spreadsheetId)+'?fields=trashed'))).trashed)throw oops('trashed','The workbook is in the bin of Google Drive.');
    return sheet(enc(a.spreadsheetId)+'?'+q);},
  'Google Sheets get_values':async a=>{if(await kindOf(a.spreadsheetId)==='exam'&&!VERS.test(a.range))throw only();return sheet(enc(a.spreadsheetId)+'/values/'+enc(a.range));},
  'Google Sheets update_values':async a=>{await mayWrite(a.spreadsheetId,a.range,a.values);return sheet(enc(a.spreadsheetId)+'/values/'+enc(a.range)+'?valueInputOption=USER_ENTERED',sent('PUT',{values:a.values}));},
  'Google Sheets update_spreadsheet':async a=>{await mayBatch(a.spreadsheetId,a.requests);return sheet(enc(a.spreadsheetId)+':batchUpdate',sent('POST',{requests:a.requests}));}};
async function mcp(server,tool,a){const f=Object.hasOwn(TOOLS,server+' '+tool)&&TOOLS[server+' '+tool];if(!f)throw oops('not_available',tool+' is not there in this version.');
  try{return await f(a||{});}catch(e){if(e&&e.code&&e instanceof Say)throw e;
    if(e&&e.status===404)throw oops('tool_error','not found (404)');if(e&&e.status)throw oops(e.status>=500?'server_unavailable':'tool_error',e.message);
    throw oops('server_unavailable',navigator.onLine===false?'No internet.':'Google did not answer.');}}

// ---- What the program in the frame may call (tools/one-page/host.js passes it on). No token in it.
let told=null,frameHas=false;
window.TP_HOST={...DATA.calls,mcp,pick:o=>pick(o||{}),good:ms=>signedIn()&&until-Date.now()>ms&&!DATA.isAway(),real:REAL,state:DATA.state,ask:DATA.ask,answer:DATA.answer,now:()=>DATA.round(),save:()=>DATA.push(),
  on(f){told=f;frameHas=true;},ready(p){DATA.attach(p);},
  signIn:()=>signIn(),close:()=>close(),signOut:async()=>{if(await close())signOut();},
  // the numbers of a backup file did not agree: this device is emptied and takes what Drive has at the next opening
  startOver:async()=>{const h=DATA.calls.held();if(!h||h.sent)return;shut();await new Promise(r=>setTimeout(r,300));await wipe();DATA.paint();list();say('progsay','The data from the backup file was removed from this device. Google Drive was not changed. Open Teacher\'s Pet to start again.');log('Backup file removed from this device.');}};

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
  const z=new DecompressionStream('gzip'),w=z.writable.getWriter();w.write(new Uint8Array(buf)).catch(()=>{});w.close().catch(()=>{});
  const all=new Uint8Array(await new Response(z.readable).arrayBuffer());
  const n=new DataView(all.buffer).getUint32(0),head=JSON.parse(new TextDecoder().decode(all.subarray(4,4+n))),name='tp-app-'+hash.slice(0,16),base=new URL('app/'+hash.slice(0,16)+'/',location.href).href;
  await caches.delete(name);const c=await caches.open(name);let at=4+n;
  for(const f of head.files){
    if(!/^[\w-]+(\.[\w-]+)+$/.test(f.name))throw new Say('The program file has a wrong name in it.');
    await c.put(base+f.name,new Response(all.subarray(at,at+f.size),{headers:{'content-type':f.type,'x-content-type-options':'nosniff'}}));at+=f.size;
  }
  for(const k of await caches.keys())if(k.startsWith('tp-app-')&&k!==name)await caches.delete(k);
  return base+'index.html';
}
// The program's own storage has the same names in both spaces, so a device that still holds the other space's data is cleared by the user first
const dbNames=async()=>{try{return(await indexedDB.databases()).map(d=>d.name);}catch{return[];}};
async function otherSpace(){if(localStorage.getItem('tp-space')===SPACE)return false;const n=await dbNames();
  if(n.includes('tp-data-'+OTHER)||(REAL&&localStorage.getItem('tp-state')!=null&&!n.includes('tp-data-real')))return true;localStorage.setItem('tp-space',SPACE);return false;}
let opening=false,release=null;
// One tab at a time: two would share this device's copy
const hold=()=>navigator.locks?new Promise(ok=>{navigator.locks.request('tp-open',{ifAvailable:true},l=>{if(!l)return ok(false);return new Promise(r=>{release=r;ok(true);});}).catch(()=>ok(true));}):Promise.resolve(true);
async function open(p){
  if(opening)return;opening=true;const t0=performance.now(),times=[];let t=t0;const lap=w=>{const x=performance.now();times.push(w+' '+sec(x-t));t=x;};
  try{
    if(!('serviceWorker'in navigator)||!('DecompressionStream'in window))throw new Say('This browser is too old for the program.');
    say('progsay','Opening '+p.name+'…');
    if(p.id==='teachers-pet'&&await otherSpace()){$('clear').closest('details').open=true;throw new Say('Not opened: this device still holds '+(REAL?'the made-up test data':'real data')+'. Tap Clear this device below, then open Teacher\'s Pet again.');}
    await swReady;
    let buf=await kept(p),h=buf?await sha(buf):'',where='this device';
    if(!p.sha256.includes(h)){buf=null;}
    // The newest first; the one before it is only good enough while Drive has not caught up, or without internet.
    if(h!==p.sha256[0]&&signedIn()){
      try{const d=await find('program-'+p.id);inDrive[p.id]=d;
        if(d){let b,x;
          for(let i=0;i<3;i++){try{b=await(await api(API+'/'+encodeURIComponent(d.id)+'?alt=media')).arrayBuffer();x=await sha(b);if(p.sha256.includes(x))break;}catch(e){if(i===2||!signedIn())throw e;}}   // a download can arrive cut off: once more, before it counts as a wrong file
          lap('download');if(!x)throw new Say('Google Drive does not answer.');
          if(p.sha256.includes(x)){if(!buf||x===p.sha256[0]){buf=b;h=x;where='Drive';}}
          else if(!buf)throw new Say('Not opened: the file in Drive is not the one this page expects ('+b.byteLength+' of '+d.size+' bytes came).');
        }}catch(e){if(!buf)throw e;}
    }
    if(!await hold())throw new Say("Teacher's Pet is already open in another tab or window. Use that one, or close it first.");
    if(!buf)throw new Say(signedIn()?'It is not in Drive yet.':'Sign in first: there is no good copy on this device.');
    if(where==='Drive'){try{await(await caches.open(KEEP)).put(keyOf(p),new Response(buf));}catch{log('No room to keep a copy on this device.');}}
    lap('check');const url=await unpack(buf,h);lap('unpack');
    // A device with nothing on it takes the data first; any other one opens at once and looks in Drive then
    if(p.id==='teachers-pet'&&signedIn()&&localStorage.getItem('tp-state')==null&&await DATA.empty()){say('progsay','Getting your data from Google Drive…');await Promise.race([DATA.round(true),new Promise(r=>setTimeout(r,60000))]);lap('data');}
    frameHas=false;$('home').hidden=true;$('stage').hidden=false;$('strip').hidden=true;
    await new Promise((ok,no)=>{const f=$('frame');f.onload=()=>{try{if(f.contentWindow.location.href==='about:blank')return;}catch{}ok();};f.src=url;setTimeout(()=>no(new Say('The program did not open within 60 seconds.')),60000);});
    $('strip').hidden=frameHas;   // only a program without its own Close (the small one, an older version) gets the line on top
    lap('start');const m=p.name+' opened in '+sec(performance.now()-t0)+' from '+where+(h===p.sha256[0]?'':' (the version before)')+': '+times.join(', ')+'.';
    say('progsay',m);log(m);
  }catch(e){shut();fail(e,'progsay');}finally{opening=false;list();}
}
function shut(){if(picking)picking(null);told=null;DATA.detach();if(release){release();release=null;}$('frame').onload=null;$('frame').src='about:blank';$('stage').hidden=true;$('home').hidden=false;}
$('close').onclick=shut;
// Close from Control Room: what is open is stored on this device first, then one try to get it to Drive
async function close(){
  const w=$('frame').contentWindow,P=w&&w.tpDrive;
  try{if(P){await Promise.race([P.leave(),new Promise(r=>setTimeout(r,8000))]);await DATA.quiet();}if(signedIn())await Promise.race([DATA.round().then(()=>DATA.round()),new Promise(r=>setTimeout(r,10000))]);await Promise.race([DATA.useLeave(),pause(4000)]);}catch{}
  shut();DATA.paint();list();return true;
}
$('clear').onclick=async()=>{
  const n=[...await DATA.dirtyFiles()].map(DATA.name),b=$('clearask');
  $('cleartext').textContent=(n.length?'NOT YET IN GOOGLE DRIVE: '+[...new Set(n)].join(', ')+'. Clearing deletes that for good. Open Teacher\'s Pet and sign in first to save it. ':'')+'This removes Teacher\'s Pet\'s data and program from this device, also open PDFs that were not saved. What is in Google Drive stays.';b.hidden=false;$('clearno').focus();};
$('clearno').onclick=()=>{$('clearask').hidden=true;};
async function wipe(){await DATA.clear();localStorage.clear();sessionStorage.clear();
  for(const d of new Set([...await dbNames(),'tp-data-test','tp-data-real','teachers-pet','inkpad-restore']))await new Promise(r=>{const q=indexedDB.deleteDatabase(d);q.onsuccess=q.onerror=q.onblocked=r;});
  localStorage.setItem('tp-space',SPACE);}
$('clearyes').onclick=async()=>{
  $('clearask').hidden=true;if(signedIn())await Promise.race([DATA.pdfLeave().catch(()=>{}),pause(5000)]);signOut();await wipe();
  for(const k of await caches.keys())if(k===KEEP||k.startsWith('tp-app-'))await caches.delete(k);
  log('This device is cleared.');list();DATA.paint();};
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
