/* Optional Cloudflare Worker endpoint for B_Navi Google Maps SHORT URLs.
 * Deploy separately or copy /resolve-google-map routing into the existing
 * map-relay Worker. No secrets required.
 * This handler never fetches arbitrary origins: redirects remain Google-owned.
 */
const ALLOWED_ORIGIN='https://penta2026.github.io';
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
export default {
 async fetch(request){
  const origin=request.headers.get('Origin');
  const allowed=origin===ALLOWED_ORIGIN||!origin;
  if(!allowed)return json({error:'許可されていないサイトです'},403);
  const url=new URL(request.url);
  if(url.pathname!=='/resolve-google-map')return json({error:'Not Found'},404);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{
    'Access-Control-Allow-Origin':ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods':'GET, OPTIONS',
    'Access-Control-Allow-Headers':'Content-Type'
  }});
  if(request.method!=='GET')return json({error:'GETのみ対応'},405);
  const input=url.searchParams.get('url')||'';
  const result=await resolveShort(input);
  if(result.status!==200)return json({error:result.error},result.status);
  return json({expandedUrl:result.expandedUrl});
 }
};
