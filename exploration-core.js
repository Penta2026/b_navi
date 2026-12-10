/* Japanese regional mesh: quarter third mesh (approximately 250m), integer angular units. */
(function(root){
'use strict';
const LAT=480,LON=320; // 7.5 arcseconds latitude, 11.25 arcseconds longitude
function cell(lat,lon){return [Math.floor(lat*LAT),Math.floor(lon*LON)]}
function key(x,y){return x+':'+y}
function valid(p){return p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&p.lat>=20&&p.lat<46&&p.lon>=122&&p.lon<154&&Number.isFinite(p.accuracy)&&p.accuracy>=0&&p.accuracy<=50&&Number.isFinite(p.t)}
function distance(a,b){const r=Math.PI/180,d=(b.lat-a.lat)*r,e=(b.lon-a.lon)*r;return 12742000*Math.asin(Math.min(1,Math.sqrt(Math.sin(d/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(e/2)**2)))}
function cellsBetween(a,b){if(!valid(b))return [];const [x,y]=cell(b.lat,b.lon);if(!valid(a)||b.t<=a.t||b.t-a.t>15000||distance(a,b)>Math.min(400,(b.t-a.t)/1000*55))return [key(x,y)];
 // Grid traversal in angular coordinates; no interpolation across long gaps.
 const ax=a.lat*LAT,ay=a.lon*LON,bx=b.lat*LAT,by=b.lon*LON,dx=bx-ax,dy=by-ay;let i=Math.floor(ax),j=Math.floor(ay);const sx=Math.sign(dx),sy=Math.sign(dy),out=[key(i,j)];let tx=dx?((sx>0?i+1:i)-ax)/dx:Infinity,ty=dy?((sy>0?j+1:j)-ay)/dy:Infinity;
 for(let n=0;n<32&&(i!==x||j!==y);n++){if(i===x){j+=sy;ty+=1/Math.abs(dy)}else if(j===y){i+=sx;tx+=1/Math.abs(dx)}else if(tx<ty){i+=sx;tx+=1/Math.abs(dx)}else if(ty<tx){j+=sy;ty+=1/Math.abs(dy)}else{i+=sx;j+=sy;tx+=1/Math.abs(dx);ty+=1/Math.abs(dy)}out.push(key(i,j))}
 return out;
}
function factor(z){return z<=3?1280:z<=4?640:z<=5?320:z<=6?160:z<=7?80:z<=8?40:z<=9?20:z<=10?10:z<=11?8:z<=12?4:z<=13?2:1}
function parse(s){if(typeof s!=='string'||!/^\d+:\d+$/.test(s))return null;const [x,y]=s.split(':').map(Number);return key(x,y)===s&&Number.isInteger(x)&&Number.isInteger(y)&&x>=20*LAT&&x<46*LAT&&y>=122*LON&&y<154*LON?[x,y]:null}
const api={LAT,LON,cell,key,valid,cellsBetween,factor,parse};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BNaviExploreCore=api;
})(typeof window!=='undefined'?window:globalThis);
