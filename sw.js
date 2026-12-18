/* Cache only local static app-shell files, NEVER .rd5, routes, or map tiles. */
const CACHE='bnavi-pc-pwa-20261217-56-dev15.8.27-dig-budget2';
const FILES=["./regional-dig-adoption.js?v=20261217-56-dev15.8.27","./regional-dig-baseline.js?v=20261217-56-dev15.8.27","./regional-dig-guidance.js?v=20261217-56-dev15.8.27","./regional-dig-record.js?v=20261217-56-dev15.8.27","./regional-dig.js?v=20261217-56-dev15.8.27","./regional-ic.js?v=20261217-56-dev15.8.27","./regional-route-plan.js?v=20261217-56-dev15.8.27","./regional-gateways.js?v=20261217-56-dev15.8.27","./regional-stage-runner.js?v=20261217-56-dev15.8.27","./regional-endpoint-repair.js?v=20261217-56-dev15.8.27","./regional-kanmon.js?v=20261217-56-dev15.8.27","./regional-seto.js?v=phase4-v3","./regional-akashi.js?v=phase4-v3","./regional-e76.js?v=phase4-v3","./data/e76_ic_reference.json","./regional-crossing-choice.js?v=phase4-v3", "./regional-ferry.js?v=phase5-v4","./regional-ferry-national-region.js?v=phase5-v4","./data/ferry_national_catalogue.json","./data/ferry_national_port_reference.json","./data/ferry_national_port_audit.json","./regional-ferry-choice.js?v=20261217-56-dev15.8.27","./data/ferry_catalogue.json","./data/ferry_port_road_reference.json","./data/ferry_port_road_audit.json","./regional-ferry-port-road.js?v=phase5-v6","./regional-ferry-journey.js?v=20261217-56-dev15.8.27","./regional-ferry-guidance.js?v=20261217-56-dev15.8.27", "./data/seto_ic_reference.json","./data/akashi_ic_reference.json","./regional-endpoint-preflight.js?v=20261217-56-dev15.8.27","./regional-preview.js?v=20261217-56-dev15.8.27","./data/regional_gateways.json",'./','./index.html','./style.css?v=56-dev15.8.27','./coast-corridor.js?v=20261209-purpose-note-v41','./data/japan_coast_reference.json','./coast-route.js?v=20261209-purpose-note-v41','./route-comparison.js?v=20261209-purpose-note-v41','./dig-loop-core.js?v=20261218-budget2','./dig-access.js?v=20261218-shimanami-road-v1','./dig-ride.js?v=20261218-budget2','./dig-terrain.js?v=53','./dig-shimanami.js?v=20261217-56-dev15.8.27','./dig-island-ride.js?v=20261218-budget2','./dig-big.js?v=20261218-budget2','./dig-compare.js?v=51','./dig-reverse.js?v=20261218-budget2','./dig-demo.js?v=55-dev14.5','./weather-core.js?v=56-dev15.6.8','./weather-map-core.js?v=56-dev15.6.8','./weather-map.js?v=56-dev15.6.8','./weather-route-core.js?v=56-dev15.6.8','./weather-compare.js?v=56-dev15.6.8','./weather-route.js?v=56-dev15.6.8','./weather-alert-core.js?v=56-dev15.6.8','./weather-alert.js?v=56-dev15.6.8','./weather-avoid.js?v=56-dev15.6.8','./weather-avoid-guide.js?v=56-dev15.6.8','./weather-avoid-dig.js?v=56-dev15.6.8','./weather-avoid-island.js?v=56-dev15.6.8','./weather-avoid-live.js?v=56-dev15.6.8','./weather-ui.js?v=56-dev15.6.8','./app.js?v=20261217-56-dev15.8.27','./ride-logic.js','./navigation-heading.js','./voice-settings.js','./route-tuning.js?v=20261217-56-dev15.8.27','./route-presets.js','./my-route-library.js?v=46-dev9.5','./offline-map-download.mjs?v=20261126-download-badges-v1','./offline-fuel.mjs?v=20261214-fuel-bundled-v1','./fuel-bundled.mjs?v=20261214-fuel-bundled-v1','./data/fuel/20261114/chubu.json','./data/fuel/20261114/chugoku.json','./data/fuel/20261114/hokkaido.json','./data/fuel/20261114/kansai.json','./data/fuel/20261114/kanto.json','./data/fuel/20261114/kyushu.json','./data/fuel/20261114/okinawa.json','./data/fuel/20261114/shikoku.json','./data/fuel/20261114/tohoku.json','./fuel-static.mjs?v=20261214-static-v1','./offline-map-bridge.mjs?v=20261214-fuel-bundled-v1','./offline-map-layer.mjs?v=20261214-fuel-bundled-v1','./offline-region-mosaic.mjs','./public-brouter-client.js?v=20261217-56-dev15.8.27','./manual-detour.js','./biwako-bridge.js?v=20261216-biwako-single-v1','./manual-detour-local.js','./offline-route-store.js','./place-search-core.js?v=20261125-facility-v1','./openpoi-search.js','./poi-search-merge.js?v=20261125-facility-v1','./station-search.js','./michinotochu-spot-search.js','./verified-offices.js?v=20261125-offices-v1','./data/verified-offices.json','./data/michinotochu_spots.json','./data/jr_stations.json','./address-search.js','./place-position-quality.js?v=20261201-office-point-guard-v2','./google-maps-link.js?v=20261201-google-link-v2','./mobile-ui.js?v=46-dev2','./gpx-itinerary-core.js?v=20261218-dig-import-v1','./gpx-transfer.js?v=20261218-dig-import-v1','./ride-radar.js?v=42-browse','./exploration-core.js?v=42','./exploration-map.js?v=55-dev14.5','./track-recorder.js?v=44','./android-approaches.js','./shimanami-geometry.js','./shimanami-bridge-references.js','./regional-shikoku.js?v=phase4-v3','./shimanami-web-router.js?v=phase4-v3','./shimanami-big-router.js?v=55-dev14.5','./map-core.js?v=56-dev15.6.8','./icon-192.png','./icon-512.png','./apple-touch-icon.png','./manifest.webmanifest'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES.map(path=>new Request(path,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('bnavi-pc-pwa-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
// Third-party ESM modules required to show locally downloaded vector maps
// are cached separately. Their URLs are pinned; map DATA is never cached here.
const MAP_LIBRARY_CACHE='bnavimap-libs-v1';
const MAP_LIBRARY_HOSTS=new Set(['esm.sh','unpkg.com']);
const SHARED_CACHE='bnavi-gpx-inbox';
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url);
 if(e.request.method==='POST'&&url.pathname.endsWith('/share-gpx')){
  e.respondWith((async()=>{
   try{
    const form=await e.request.formData();const f=form.get('gpx');
    if(!f||typeof f.text!=='function'||f.size>12*1024*1024)return new Response('Invalid GPX',{status:400});
    const txt=await f.text();if(!/<(?:[A-Za-z0-9_]+:)?gpx(?:\s|>)/i.test(txt.slice(0,500)))return new Response('Not a GPX',{status:400});
    const cache=await caches.open(SHARED_CACHE);await cache.put(new Request(new URL('./__bnavi_shared_gpx__',self.registration.scope)),new Response(txt,{headers:{'Content-Type':'application/gpx+xml'}}));
    return Response.redirect(new URL('./?gpx_share=1',self.registration.scope),303);
   }catch(e){return new Response('Share failed',{status:400})}
  })());return;
 }
 if(e.request.method==='GET'&&url.pathname.endsWith('/__bnavi_shared_gpx__')){
  e.respondWith(caches.open(SHARED_CACHE).then(async c=>{const r=await c.match(new Request(e.request.url));if(r)await c.delete(new Request(e.request.url));return r||new Response('No GPX',{status:404})}));return;
 }
 const u=new URL(e.request.url);
 // Immutable fuel snapshot: cache first, no revalidation during ordinary use.
 if(e.request.method==='GET'&&u.origin===self.location.origin&&u.pathname.startsWith(new URL('./data/fuel/20261114/',self.registration.scope).pathname)&&u.pathname.endsWith('.json')){
  e.respondWith((async()=>{const cache=await caches.open(CACHE);const old=await cache.match(e.request);if(old)return old;const r=await fetch(e.request);if(r.ok)await cache.put(e.request,r.clone());return r})());return;
 }
 if(e.request.method==='GET'&&MAP_LIBRARY_HOSTS.has(u.hostname)){
   e.respondWith(caches.open(MAP_LIBRARY_CACHE).then(async c=>{
     const old=await c.match(e.request);if(old)return old;
     const response=await fetch(e.request);
     if(response.ok&&response.type!=='opaque')c.put(e.request,response.clone()).catch(()=>{});
     return response;
   }));
   return;
 }
 if(e.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.includes('/api/')||u.pathname.endsWith('.rd5'))return;
 // App shell scripts and HTML must not be served from an outdated browser HTTP cache.
 // Keep CacheStorage offline fallback, but force a fresh network validation when online.
 const appShell=/\.(?:html|css|js|mjs)$/i.test(u.pathname)||u.pathname.endsWith('/b_navi/');
 // Never fall back to an old document for an explicit mixed-shell recovery.
 if(e.request.mode==='navigate'&&u.searchParams.has('shell_recovery')){e.respondWith(fetch(new Request(e.request,{cache:'no-store'})));return;}
 const fresh=appShell?new Request(e.request,{cache:'no-store'}):e.request;
 e.respondWith(fetch(fresh).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));}return r;}).catch(()=>caches.match(e.request)));});
