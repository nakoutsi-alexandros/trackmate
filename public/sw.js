// Only public, immutable framework assets/icons can be cached. Never cache
// authenticated page HTML, reports, ticket data, API responses, or external traffic.
const CACHE_NAME='trackmate-static-v2';
const PUBLIC_ICONS=new Set(['/icon-192-v2.png','/favicon-v2.png']);
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const names=await caches.keys();
  // Purge all old TrackMate caches (including the old page-cache), but no other apps'.
  await Promise.all(names.filter(name=>name.startsWith('trackmate-')&&name!==CACHE_NAME).map(name=>caches.delete(name)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return; // never intercept or fetch third-party resources
  const asset=request.mode!=='navigate'&&(url.pathname.startsWith('/_next/static/')||PUBLIC_ICONS.has(url.pathname));
  if(!asset){
    // Network only; the user's still-open tab can keep its draft separately.
    event.respondWith(fetch(request,{cache:'no-store'}));return;
  }
  event.respondWith((async()=>{
    let cache;
    try{cache=await caches.open(CACHE_NAME);}catch{}
    try{
      // Public static assets do not need credentials.
      const response=await fetch(request,{credentials:'omit'});
      if(cache&&response.ok&&!response.redirected&&response.type==='basic'&&!/\b(?:private|no-store)\b/i.test(response.headers.get('cache-control')||'')){
        try{await cache.put(request,response.clone());}catch{}
      }
      return response;
    }catch(error){const cached=cache?await cache.match(request):null;if(cached)return cached;throw error;}
  })());
});
