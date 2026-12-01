var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/index.js
var APP_ORIGIN = "https://penta2026.github.io";
var REGIONS = /* @__PURE__ */ new Set(["hokkaido", "tohoku", "kanto", "chubu", "kansai", "chugoku", "shikoku", "kyushu"]);
function cors(origin) {
  return {
    "Access-Control-Allow-Origin": APP_ORIGIN,
    "Access-Control-Allow-Methods": "GET,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Expose-Headers": "Content-Length,ETag,Last-Modified",
    "Vary": "Origin",
    "Cache-Control": "no-store"
  };
}
__name(cors, "cors");
function fail(message, status, origin, extra = {}) {
  return new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...cors(origin), ...extra } });
}
__name(fail, "fail");
const isShort=host=>host==='maps.app.goo.gl'||host==='goo.gl';
const googleHost=host=>host==='google.com'||host.endsWith('.google.com')||
 host==='google.co.jp'||host.endsWith('.google.co.jp')||isShort(host);
function json(body,status=200,origin=ALLOWED_ORIGIN){
 return new Response(JSON.stringify(body),{status,headers:{
  'Content-Type':'application/json; charset=utf-8',
  'Access-Control-Allow-Origin':origin,
  'Access-Control-Allow-Methods':'GET, OPTIONS',
  'Access-Control-Allow-Headers':'Content-Type',
  'Cache-Control':status===200?'public, max-age=600':'no-store',
  'X-Content-Type-Options':'nosniff'
 }});
}
function normalize(value,short=false){
 let url;
 try{url=new URL(value)}catch{return null}
 if(url.protocol!=='https:'||url.username||url.password||url.port||
   url.href.length>2500||!googleHost(url.hostname.toLowerCase()))return null;
 if(short&&!isShort(url.hostname.toLowerCase()))return null;
 return url;
}
async function resolveShort(raw){
 let url=normalize(raw,true);
 if(!url)return {error:'Googleマップの短縮HTTPS URLのみ利用可能',status:400};
 for(let i=0;i<6;i++){
  let res;
  try{
   res=await fetch(url.href,{
    method:'GET',redirect:'manual',
    headers:{'Accept':'text/html,application/xhtml+xml',
     'User-Agent':'Mozilla/5.0 (compatible; B_Navi Google Maps Link Resolver)'},
    signal:AbortSignal.timeout(6500),
    cf:{cacheTtl:600,cacheEverything:false}
   });
  }catch{return {error:'Googleマップへの接続に失敗しました',status:502}}
  if([301,302,303,307,308].includes(res.status)){
   const next=res.headers.get('Location');
   if(!next)return {error:'展開先のURLがありません',status:502};
   let resolved;
   try{resolved=normalize(new URL(next,url).href)}catch{}
   if(!resolved)return {error:'Google以外への転送を拒否しました',status:422};
   url=resolved;continue;
  }
  if(!res.ok)return {error:'Googleの応答 HTTP '+res.status,status:502};
  if(!isShort(url.hostname.toLowerCase()))
   return {expandedUrl:url.href,status:200};
  // Google may reply with HTML/meta instead of an HTTP redirect.
  // Do not guess a lat/lon from arbitrary page text.
  const type=res.headers.get('Content-Type')||'';
  if(!type.includes('text/html'))return {error:'短縮リンクを展開できませんでした',status:422};
  const html=(await res.text()).slice(0,200000);
  const meta=html.match(/<meta\s+[^>]*http-equiv=["']?refresh["']?[^>]*content=["'][^"']*url=([^"']+)["']/i);
  if(meta){
   const rawNext=meta[1].replace(/&amp;/g,'&').trim();
   let next;
   try{next=normalize(new URL(rawNext,url).href)}catch{}
   if(next){url=next;continue}
  }
  return {error:'短縮リンクを展開できませんでした',status:422};
 }
 return {error:'転送回数が多すぎます',status:422};
}

var index_default = {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const { pathname } = new URL(request.url);
    if (pathname === "/health" && request.method === "GET") {
      const headers2 = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
      if (origin === APP_ORIGIN) Object.assign(headers2, cors(origin));
      return new Response(JSON.stringify({ ready: env?.DOWNLOADS_ENABLED === "true", mode: "streaming-no-map-storage" }), { headers: headers2 });
    }
    if (origin !== APP_ORIGIN) return new Response("Forbidden origin", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method !== "GET") return fail("Method not allowed", 405, origin);
    // Google Maps short-link expansion, independent of map-download flags.
    if (pathname === "/resolve-google-map") {
      if (env?.MAP_RATE_LIMIT_IP) {
        const ip = request.headers.get("CF-Connecting-IP") || "unknown";
        try {
          const limit = await env.MAP_RATE_LIMIT_IP.limit({ key: "google-map-link:" + ip });
          if (!limit.success) return fail("Google link lookup rate limit reached", 429, origin, { "Retry-After": "60" });
        } catch {
          return fail("Google link limiter unavailable", 503, origin);
        }
      }
      const raw = new URL(request.url).searchParams.get("url") || "";
      const resolved = await resolveShort(raw);
      if (resolved.status !== 200) return fail(resolved.error, resolved.status, origin);
      return new Response(JSON.stringify({ expandedUrl: resolved.expandedUrl }), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", ...cors(origin), "X-Content-Type-Options": "nosniff" }
      });
    }
    if (env?.DOWNLOADS_ENABLED !== "true") return fail("BikeNavigator map downloads are temporarily suspended", 503, origin, { "Retry-After": "3600" });
    if (!env?.MAP_RATE_LIMIT_IP || !env?.MAP_RATE_LIMIT_BURST)
      return fail("Download protection is not configured", 503, origin, { "Retry-After": "3600" });
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const [perIp, burst] = await Promise.all([
      env.MAP_RATE_LIMIT_IP.limit({ key: "ip:" + ip }),
      env.MAP_RATE_LIMIT_BURST.limit({ key: "all-map-downloads" })
    ]);
    if (!perIp.success || !burst.success)
      return fail("Download traffic limit reached. Please try again later", 429, origin, { "Retry-After": "60" });
    const match = /^\/maps\/(hokkaido|tohoku|kanto|chubu|kansai|chugoku|shikoku|kyushu)\.zip$/.exec(pathname);
    if (!match || !REGIONS.has(match[1])) return fail("Unknown region", 404, origin);
    const r = match[1];
    const upstreamURL = "https://data.bbbike.org/osm/pmtiles/region/asia/japan/" + r + "/" + r + ".osm.pmtiles-shortbread.zip";
    let upstream;
    try {
      upstream = await fetch(upstreamURL, {
        method: "GET",
        redirect: "follow",
        headers: {
          "Accept": "application/zip,application/octet-stream;q=0.9,*/*;q=0.1",
          "User-Agent": "BikeNavigator-MapRelay/1.0 (source: BBBike, user-initiated requests only)"
        },
        cf: { cacheTtl: 0, cacheEverything: false }
      });
    } catch (e) {
      return fail("Upstream unavailable", 502, origin);
    }
    if (!upstream.ok || !upstream.body) return fail("Upstream HTTP " + upstream.status, upstream.status >= 500 ? 502 : upstream.status, origin);
    const type = upstream.headers.get("Content-Type") || "application/zip";
    if (type.includes("text/html")) return fail("Unexpected upstream HTML response", 502, origin);
    const headers = new Headers(cors(origin));
    headers.set("Content-Type", "application/zip");
    for (const key of ["Content-Length", "ETag", "Last-Modified"]) {
      const v = upstream.headers.get(key);
      if (v) headers.set(key, v);
    }
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(upstream.body, { status: 200, headers });
  }
};
export {
  index_default as default
};