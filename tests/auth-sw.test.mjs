import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const code=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
function harness(){
 const handlers={},deleted=[],fetches=[],puts=[],matches=[];let offline=false,noncache=false,claimed=false;
 const response={ok:true,redirected:false,type:'basic',headers:{get:()=>noncache?'private, no-store':'public, max-age=31536000'},clone(){return this;}};
 const cache={put:async(r)=>puts.push(r.url),match:async(r)=>{matches.push(r.url);return 'cached asset';}};
 const self={location:{origin:'https://fixture.example.invalid'},addEventListener:(name,fn)=>handlers[name]=fn,skipWaiting:async()=>{},clients:{claim:async()=>{claimed=true;}}};
 runInNewContext(code,{URL,self,caches:{keys:async()=>['trackmate-v1','trackmate-static-v2','another-private-app'],delete:async(name)=>deleted.push(name),open:async()=>cache},fetch:async(r,opts)=>{fetches.push([r.url,opts]);if(offline)throw Error('offline');return response;}});
 function fetch(path,{method='GET',mode='cors'}={}){let reply;handlers.fetch({request:{method,mode,url:new URL(path,self.location.origin).href},respondWith:p=>{reply=p;}});return reply;}
 return {handlers,deleted,fetches,puts,matches,fetch,setOffline:()=>{offline=true;},setPrivate:()=>{noncache=true;},isClaimed:()=>claimed};
}
test('old TrackMate caches are purged; unrelated caches left alone',async()=>{
 const h=harness();let done;h.handlers.activate({waitUntil:p=>{done=p;}});await done;assert.deepEqual(h.deleted,['trackmate-v1']);assert(h.isClaimed());
});
test('authenticated pages, API and unrelated assets are network only; never cache external/writes',async()=>{
 const h=harness();await h.fetch('/?tab=service-reports',{mode:'navigate'});await h.fetch('/api/service-reports');await h.fetch('/_next/data/fixture/secret.json');await h.fetch('/unknown');
 assert(h.fetches.every(x=>x[1].cache==='no-store'));assert.equal(h.puts.length,0);assert.equal(h.matches.length,0);
 assert.equal(h.fetch('https://outside.example.invalid/api'),undefined);assert.equal(h.fetch('/api/service-reports',{method:'POST'}),undefined);assert.equal(h.fetches.length,4);
 h.setOffline();await assert.rejects(h.fetch('/?tab=service-reports',{mode:'navigate'}),/offline/);assert.equal(h.matches.length,0);
});
test('only public static assets are cached, fetched without credentials, and offline retrievable',async()=>{
 const h=harness();await h.fetch('/_next/static/chunk.js');assert.equal(h.fetches[0][1].credentials,'omit');assert.equal(h.puts.length,1);
 h.setPrivate();await h.fetch('/icon-192-v2.png');assert.equal(h.puts.length,1);
 h.setOffline();assert.equal(await h.fetch('/_next/static/chunk.js'),'cached asset');assert.equal(h.matches.length,1);
});
