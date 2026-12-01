/* Google Maps URL import for B_Navi.
 * Parse coordinates only when embedded in a trusted Google Maps URL.
 * maps.app.goo.gl short URLs carry no coordinates in the URL itself.
 * No inferred address centroids and no Google Maps tiles are imported.
 */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 if(root)root.BNaviGoogleMapsLink=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 function extractUrl(input){
  const text=String(input||'').trim();
  const match=text.match(/https?:\/\/[^\s<>「」]+/i);
  return match?match[0].replace(/[。、，）)\]】]+$/g,''):text;
 }
 function point(lat,lon){
  lat=Number(lat);lon=Number(lon);
  return Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=-90&&lat<=90&&lon>=-180&&lon<=180?
   {lat,lon}:null;
 }
 function pair(raw){
  const m=String(raw||'').trim().match(/^\s*\(?\s*([+-]?\d{1,2}(?:\.\d+)?)\s*[,，]\s*([+-]?\d{1,3}(?:\.\d+)?)\s*\)?\s*$/);
  return m?point(m[1],m[2]):null;
 }
 const trusted=h=>h==='google.com'||h.endsWith('.google.com')||h==='google.co.jp'||h.endsWith('.google.co.jp')||h==='maps.app.goo.gl'||h==='goo.gl';
 function labelFrom(url){
  const segments=url.pathname.split('/');
  const i=segments.indexOf('place');
  if(i<0||!segments[i+1])return '';
  try{
   const raw=decodeURIComponent(segments[i+1]).replace(/\+/g,' ').trim();
   return raw.length>110?'':raw;
  }catch{return ''}
 }
 function parse(input){
  const raw=extractUrl(input);
  let url;
  try{url=new URL(raw)}catch{
   const coords=pair(raw);
   return coords?{status:'point',...coords,quality:'explicit',name:'入力した座標',source:'座標入力'}:
    {status:'invalid',reason:'Googleマップの共有リンクか、緯度,経度を貼り付けてね。'};
  }
  if(url.protocol!=='https:'||!trusted(url.hostname.toLowerCase()))
   return {status:'invalid',reason:'GoogleマップのHTTPSリンクだけ取り込めるよ。'};
  if(url.hostname==='maps.app.goo.gl'||url.hostname==='goo.gl')
   return {status:'short',url:url.href,reason:'この短縮リンクには座標が入っていないよ。'};
  const name=labelFrom(url);
  // Strongest: selected place's embedded pin coordinate, not the map centre.
  const data=decodeURIComponent(url.pathname+url.search);
  const match=[...data.matchAll(/!3d([+-]?\d+(?:\.\d+)?)!4d([+-]?\d+(?:\.\d+)?)/g)].at(-1);
  if(match){
   const coords=point(match[1],match[2]);
   if(coords)return {status:'point',...coords,quality:'place-pin',name:name||'Googleマップの地点',source:'Googleマップ施設座標'};
  }
  // Official Maps URLs specify a pin with query=lat,lng or destination=lat,lng.
  for(const key of ['query','q','destination','daddr','ll']){
   const coords=pair(url.searchParams.get(key));
   if(coords)return {status:'point',...coords,quality:'explicit',name:name||'Googleマップの共有地点',source:'Googleマップ座標リンク'};
  }
  const decoded=decodeURIComponent(url.pathname);
  const pathMatch=decoded.match(/\/(?:place|search)\/([+-]?\d+(?:\.\d+)?),([+-]?\d+(?:\.\d+)?)(?:[\/?@]|$)/);
  if(pathMatch){
   const coords=point(pathMatch[1],pathMatch[2]);
   if(coords)return {status:'point',...coords,quality:'explicit',name:'Googleマップの共有地点',source:'Googleマップ座標リンク'};
  }
  // @ is the MAP VIEW CENTRE; never misrepresent it as the location of a place.
  const centre=decoded.match(/@([+-]?\d+(?:\.\d+)?),([+-]?\d+(?:\.\d+)?),/);
  if(centre){
   const coords=point(centre[1],centre[2]);
   if(coords)return {status:'point',...coords,quality:'map-centre',name:name||'Googleマップの地図中心',source:'Googleマップ表示中心'};
  }
  return {status:'no-coordinates',url:url.href,reason:'このリンクには読み取れる緯度・経度がないよ。住所や施設名だけでは位置を確定できないの。'};
 }
 return Object.freeze({parse,extractUrl});
});
