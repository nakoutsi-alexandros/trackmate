import { dispatchDemo, restoreDemoState, serializeDemoState } from './redesignDemoCore.mjs';

// Compiled into the isolated Preview only. A second authenticated server
// proof is required before using fixture state, never a fallback to live.
export const REDESIGN_DEMO_VISIBLE = process.env.NEXT_PUBLIC_TRACKMATE_REDESIGN_DEMO === 'true';
const PREFIX='trackmate-redesign-demo-v1:';
let gatePromise=null, gate=null, gateAt=0, owner=null, state=null;
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const fixtureKey=u=>PREFIX+encodeURIComponent(u.username);
function clearOtherFixtureKeys(keep){
  try {const keys=Array.from({length:sessionStorage.length},(_,i)=>sessionStorage.key(i));for(const k of keys)if(k?.startsWith(PREFIX)&&k!==keep)sessionStorage.removeItem(k);}catch{}
}
export function resetDemoFixtures(){
  clearOtherFixtureKeys(null);owner=null;state=null;gate=null;gateAt=0;gatePromise=null;
  try{localStorage.removeItem('trackmate_inventory_cache_v1');localStorage.removeItem('trackmate_redesign_inventory_cache_v1');localStorage.removeItem('trackmate_redesign_inventory_demo_v1');}catch{}
}
async function verifyGate(){
  if(gate&&Date.now()-gateAt<10000)return gate;
  if(!gatePromise){gatePromise=(async()=>{
    try {
      const r=await globalThis.fetch('/api/redesign-demo/status',{cache:'no-store',credentials:'same-origin'});
      if(!r.ok){gate=null;gateAt=0;if(r.status===401)resetDemoFixtures();return {error:true,status:r.status};}
      const d=await r.json();if(d?.demo!==true||!d.user?.username||!['admin','editor','viewer'].includes(d.user.role)){gate=null;return {error:true,status:403};}
      gate=d;gateAt=Date.now();return gate;
    } catch {gate=null;return {error:true,status:503};}
    finally{gatePromise=null;}
  })();}
  return gatePromise;
}
function demoState(user){
  const id=fixtureKey(user);
  if(owner!==id||!state){clearOtherFixtureKeys(id);owner=id;let raw=null;try{raw=sessionStorage.getItem(id);}catch{}state=restoreDemoState(raw);}
  return state;
}
export async function demoFetch(input,init={}){
  if(!REDESIGN_DEMO_VISIBLE)return globalThis.fetch(input,init);
  if(typeof window==='undefined')return json({error:'Το δοκιμαστικό περιβάλλον είναι διαθέσιμο μόνο στον browser.'},403);
  const url=new URL(typeof input==='string'?input:input?.url||String(input),window.location.origin);
  const method=String(init.method||input?.method||'GET').toUpperCase();
  if(url.origin!==window.location.origin||!url.pathname.startsWith('/api/'))return json({error:'Η εξωτερική πρόσβαση απενεργοποιείται στη δοκιμή.'},403);
  if(['/api/auth/me','/api/auth/logout','/api/auth/login'].includes(url.pathname)){
    if(url.pathname==='/api/auth/logout'){resetDemoFixtures();return globalThis.fetch(input,init);}
    const response=await globalThis.fetch(input,init);if(response.status===401)resetDemoFixtures();return response;
  }
  if(init.signal?.aborted)throw new DOMException('Aborted','AbortError');
  const proof=await verifyGate();if(proof.error)return json({error:'Δεν επιβεβαιώθηκε το απομονωμένο δοκιμαστικό περιβάλλον.'},proof.status||403);
  if(init.signal?.aborted)throw new DOMException('Aborted','AbortError');
  let body={};if(init.body){try{body=typeof init.body==='string'?JSON.parse(init.body):JSON.parse(await new Response(init.body).text());}catch{return json({error:'Μη έγκυρο δοκιμαστικό αίτημα.'},400);}}
  const fixture=demoState(proof.user);
  const response=dispatchDemo(fixture,url.pathname+url.search,method,body,proof.user,new Date(),window.location.origin);
  if(method!=='GET'&&response.status>=200&&response.status<300){try{sessionStorage.setItem(owner,serializeDemoState(fixture));}catch{/* memory fallback */}}
  return json(response.body,response.status);
}
