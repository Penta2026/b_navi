// B_Navi: bundled national fuel snapshot; never query Overpass or download per region.
// Existing OPFS fuel files are read-only fallback. Map data is untouched.
const $=id=>document.getElementById(id);
const STORAGE_DIR='fuel-stations';
const FILE_NAME='stations.json';
const SVG_NS='http://www.w3.org/2000/svg';
let fuelSvgGroup=null,fuelIconData=null;
import {REGIONS} from './fuel-static.mjs?v=20261214-static-v1';
import {loadBundledFuel} from './fuel-bundled.mjs?v=20261214-fuel-bundled-v1';
const status=$('offline-fuel-status');
const report=msg=>{if(status)status.textContent=msg};
async function fuelFolder(region,create=false){
 const root=await navigator.storage.getDirectory();
 const app=await root.getDirectoryHandle('BikeNavigator',{create});
 const fuel=await app.getDirectoryHandle(STORAGE_DIR,{create});
 return fuel.getDirectoryHandle(region,{create});
}
async function readFuel(region){
 try{
  const d=await fuelFolder(region);
  const raw=await(await d.getFileHandle(FILE_NAME)).getFile();
  const parsed=JSON.parse(await raw.text());
  if(parsed.region!==region||!Array.isArray(parsed.stations)||parsed.version!==1)throw Error('形式が不正です');
  return parsed;
 }catch(e){if(e.name==='NotFoundError')return null;throw e}
}
function fuelGeoJSON(records){
 const features=[],seen=new Set();
 for(const record of records)for(const station of record.stations){
  const key=station.id;
  if(seen.has(key))continue;
  seen.add(key);
  features.push({type:'Feature',geometry:{type:'Point',coordinates:[station.lon,station.lat]},properties:{name:station.name,id:key}});
 }
 return {type:'FeatureCollection',features};
}
function addFuelIcon(){
 if(fuelIconData)return;
 const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;
 const ctx=canvas.getContext('2d');if(!ctx)return;
 ctx.beginPath();ctx.arc(32,32,28,0,Math.PI*2);
 ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#607986';ctx.lineWidth=2.5;ctx.stroke();
 ctx.font='37px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif';
 ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('⛽',32,33,52);
 fuelIconData=canvas.toDataURL('image/png');
}
let lastCount=0;
let allFuelFeatures=[];
function foregroundFuelLayer(){
 if(fuelSvgGroup?.isConnected)return fuelSvgGroup;
 const svg=window.__bnaviMapCore?.svg;
 if(!svg)return null;
 fuelSvgGroup=document.createElementNS(SVG_NS,'g');
 fuelSvgGroup.setAttribute('id','bnavi-fuel-foreground');
 fuelSvgGroup.setAttribute('pointer-events','none');
 // The SVG is above both the MapLibre vector map and the OSM raster tiles.
 // Keep the fuel icons beneath the route, waypoint and GPS paths.
 svg.insertBefore(fuelSvgGroup,svg.firstChild);
 return fuelSvgGroup;
}
function updateVisibleFuel(){
 const core=window.__bnaviMapCore,group=foregroundFuelLayer();
 if(!core||!group)return;
 const width=core.el.clientWidth,height=core.el.clientHeight;
 if(width<1||height<1)return;
 let enabled=false;
 try{enabled=JSON.parse(localStorage.getItem('bnavi.offlinePoiOptions.v2')||'{}')?.fuel===true}catch{}
 group.replaceChildren();
 window.__bnaviOfflineFuelInView=0;
 window.__bnaviOfflineFuelRendered=0;
 if(!enabled||core.zoom<11||!fuelIconData)return;
 // Zoom 11 shows a sparse regional overview; every station returns by zoom 14.
 const gap=core.zoom<=11?105:core.zoom===12?76:core.zoom===13?46:0;
 const size=core.zoom<=11?22:core.zoom===12?25:core.zoom===13?28:32;
 const margin=size/2+5;
 let bounds=null;
 if(typeof core.screenToLatLon==='function'){
  const corners=[[0,0],[width,0],[0,height],[width,height]].map(([x,y])=>core.screenToLatLon(x,y));
  if(corners.every(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon))){
   bounds=[Math.min(...corners.map(p=>p.lat)),Math.min(...corners.map(p=>p.lon)),Math.max(...corners.map(p=>p.lat)),Math.max(...corners.map(p=>p.lon))];
   if(bounds[3]-bounds[1]>180)bounds=null;
  }
 }
 const angle=core.bearing*Math.PI/180,c=Math.cos(angle),sin=Math.sin(angle);
 const occupied=new Map(),nodes=document.createDocumentFragment();
 for(const feature of allFuelFeatures){
  const [lon,lat]=feature.geometry.coordinates;
  if(bounds&&(lat<bounds[0]||lon<bounds[1]||lat>bounds[2]||lon>bounds[3]))continue;
  const [x,y]=core.screenPos([lat,lon]);
  const dx=x-width/2,dy=y-height/2;
  const rx=dx*c-dy*sin+width/2,ry=dx*sin+dy*c+height/2;
  if(rx<margin||ry<margin||rx>width-margin||ry>height-margin)continue;
  window.__bnaviOfflineFuelInView++;
  if(gap){
   const gx=Math.floor(rx/gap),gy=Math.floor(ry/gap);
   let crowded=false;
   for(let ix=gx-1;ix<=gx+1&&!crowded;ix++){
    for(let iy=gy-1;iy<=gy+1&&!crowded;iy++){
     for(const [px,py] of occupied.get(ix+','+iy)||[]){
      if((rx-px)**2+(ry-py)**2<gap*gap){crowded=true;break;}
     }
    }
   }
   if(crowded)continue;
   const key=gx+','+gy;
   if(!occupied.has(key))occupied.set(key,[]);
   occupied.get(key).push([rx,ry]);
  }
  const marker=document.createElementNS(SVG_NS,'image');
  marker.setAttribute('x',(x-size/2).toFixed(1));
  marker.setAttribute('y',(y-size/2).toFixed(1));
  marker.setAttribute('width',String(size));
  marker.setAttribute('height',String(size));
  marker.setAttribute('href',fuelIconData);
  marker.setAttribute('transform','rotate('+(-core.bearing).toFixed(2)+' '+x.toFixed(1)+' '+y.toFixed(1)+')');
  nodes.append(marker);
  window.__bnaviOfflineFuelRendered++;
 }
 group.append(nodes);
}
function scheduleVisibleFuel(){updateVisibleFuel()}
// Load once. A partial bundled snapshot is never displayed as complete.
async function initialize(){
 let records=[],mode='bundled',dataAt=null;
 try{
  const snapshot=await loadBundledFuel();records=snapshot.records;dataAt=snapshot.dataAt;
  report('全国ガソスタ '+snapshot.uniqueCount.toLocaleString('ja-JP')+'件（OSM原本 '+dataAt.slice(0,10)+' UTC）。個別DL不要。');
 }catch(e){
  mode='legacy';
  for(const region of Object.keys(REGIONS)){
   try{const record=await readFuel(region);if(record)records.push(record)}catch{}
  }
  report(records.length?'全国同梱データを読めません。以前の端末保存分を表示中。オンラインでアプリを更新してね。':'全国ガソスタを読めません。オンラインでアプリを更新してね。');
 }
 allFuelFeatures=fuelGeoJSON(records).features;lastCount=allFuelFeatures.length;
 window.__bnaviOfflineFuelCount=lastCount;
 window.__bnaviFuelSnapshot={mode,dataAt,count:lastCount};
 addFuelIcon();updateVisibleFuel();
}
const prefKey='bnavi.offlinePoiOptions.v2';
const toggle=document.querySelector('input[data-offline-poi="fuel"]');
if(toggle){
 try{toggle.checked=JSON.parse(localStorage.getItem(prefKey)||'{}').fuel===true}catch{}
 toggle.addEventListener('change',()=>{
  try{const p=JSON.parse(localStorage.getItem(prefKey)||'{}');p.fuel=toggle.checked;localStorage.setItem(prefKey,JSON.stringify(p))}catch{}
  updateVisibleFuel();
 });
}
document.getElementById('offline-poi-clear')?.addEventListener('click',()=>{
 if(toggle)toggle.checked=false;
 try{const p=JSON.parse(localStorage.getItem(prefKey)||'{}');p.fuel=false;localStorage.setItem(prefKey,JSON.stringify(p))}catch{}
 updateVisibleFuel();
});
function boot(){
 const core=window.__bnaviMapCore;
 if(!core){setTimeout(boot,150);return;}
 window.__bnaviFuelOverlaySync=updateVisibleFuel;
 // The bridge also invokes this callback when installed. Raster-only fallback
 // uses the map frame hook until the bridge replaces it.
 if(!core.onMapFrame)core.onMapFrame=updateVisibleFuel;
 window.addEventListener('resize',updateVisibleFuel);
 initialize().catch(e=>report('ガソスタ表示エラー：'+e.message));
}
boot();
