import { defineConfig } from 'vite';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
function walk(dir) { return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(`${dir}/${e.name}`):[`${dir}/${e.name}`]); }
export default defineConfig({base:'./',server:{allowedHosts:['272b50331d108191b10776d44e998336--3000--preview.chatgpt.site']},preview:{allowedHosts:['272b50331d108191b10776d44e998336--3000--preview.chatgpt.site']},plugins:[{name:'offline',closeBundle(){
const files=walk('dist').filter(f=>!f.endsWith('/sw.js'));
const version=createHash('sha256').update(files.map(f=>readFileSync(f)).join('')).digest('hex').slice(0,12);
writeFileSync('dist/sw.js',`const CACHE='cafe-${version}'; const FILES=${JSON.stringify(files.map(f=>'./'+f.slice(5)))};
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('cafe-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;e.respondWith(caches.match(e.request,{ignoreVary:true}).then(hit=>hit||fetch(e.request).catch(err=>{if(e.request.mode==='navigate')return caches.match(new URL('./index.html',self.registration.scope));throw err;})));});`);
}}]});
