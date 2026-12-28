// Serves two things: this small page when there is no internet, and the program files that page.js unpacked on this device after checking them.
'use strict';
const SHELL='tp-shell-3',ROOT=new URL('./',self.location.href).href,FILES=['./','index.html','page.css','data.js','page.js','program.js','apple-touch-icon.png','favicon-32.png','icon-192.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('tp-shell-')&&k!==SHELL).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(!u.href.startsWith(ROOT))return;
  const rel=u.pathname.slice(new URL(ROOT).pathname.length);
  if(rel.startsWith('app/')){
    // Never from the network, whatever the method (Teacher's Pet asks HEAD for its tools): only what was checked and unpacked here.
    e.respondWith(caches.match(u.origin+u.pathname,{cacheName:'tp-app-'+rel.split('/')[1]}).then(r=>r||new Response('Not on this device.',{status:404,headers:{'content-type':'text/plain'}})));
    return;
  }
  if(e.request.method!=='GET'||!FILES.includes(rel||'./'))return;
  e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{if(r.ok){const k=r.clone();e.waitUntil(caches.open(SHELL).then(c=>c.put(u.origin+u.pathname,k)));}return r;}).catch(()=>caches.match(u.origin+u.pathname).then(r=>r||Response.error())));
});
