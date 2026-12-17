/* Isolated live IC-to-IC diagnostic. No production routing or GPX. */
const fs=require('node:fs'),crypto=require('node:crypto');
const {analyse}=require('./reanalyse_kanmon_ic.cjs');
const c=require('../public-brouter-client.js');
const sha='2d40f20578cce669b450ceb69e67f965a680de73ccc3b92e67202705504dd9b9';
const bytes=fs.readFileSync(process.argv[2]);
if(crypto.createHash('sha256').update(bytes).digest('hex')!==sha)throw Error('OSM snapshot hash mismatch');
const raw=JSON.parse(bytes),report=analyse(raw),ways=new Map(raw.elements.filter(w=>w.type==='way').map(w=>[w.id,w]));
const dir=process.argv[3];const d=report.directions.find(d=>d.id===dir),joins=report.ordinaryJoins.find(d=>d.id===dir);
if(!d?.verifiedGeometry||!joins)throw Error('No verified directed reference');
const dist=(a,b)=>Math.hypot((b[0]-a[0])*111195,(b[1]-a[1])*111195*Math.cos(a[0]*Math.PI/180));
function approach(e){
 const candidates=e.joins.filter(j=>j.eligibleCandidate);
 if(candidates.length!==1)throw Error('Ordinary join ambiguous');
 const w=ways.get(candidates[0].wayId),i=w.nodes.indexOf(e.node);
 if(w.tags.oneway!=='yes'||i<0)throw Error('Expected directed ordinary road');
 const toward=e.role==='entry'?-1:1;
 // Keep endpoints inside the verified ordinary Way, not at its far junction.
 let available=0;
 for(let k=i+toward;k>=0&&k<w.geometry.length;k+=toward){
  const a=w.geometry[k-toward],b=w.geometry[k];available+=dist([a.lat,a.lon],[b.lat,b.lon]);
 }
 const n=Math.min(60,available-2);
 if(n<18)throw Error('Ordinary road approach too short: '+e.role+' way '+w.id+' available '+available.toFixed(2)+'m');
 const points=[w.geometry[i]];let remaining=n;
 console.log('Approach',e.role,'way',w.id,'available',available.toFixed(2),'selected',n.toFixed(2));
 for(let k=i+toward;k>=0&&k<w.geometry.length;k+=toward){
  const a=points.at(-1),b=w.geometry[k],len=dist([a.lat,a.lon],[b.lat,b.lon]);
  if(len>=remaining){const t=remaining/len;points.push({lat:a.lat+(b.lat-a.lat)*t,lon:a.lon+(b.lon-a.lon)*t});remaining=0;break}
  points.push(b);remaining-=len;
 }
 if(remaining>0.001)throw Error('Ordinary road approach incomplete');
 const p=points.map(x=>[x.lat,x.lon]);return e.role==='entry'?p.reverse():p;
}
const pre=approach(joins.entry),post=approach(joins.exit);
const line=[...pre,...d.path.flatMap(w=>w.points.slice(1)),...post.slice(1)];
const bridge=d.path.find(w=>w.id===(dir==='honshu-to-kyushu'?139531689:569000669));
const mid=bridge.points[0].map((x,i)=>(x+bridge.points.at(-1)[i])/2);
const points=[pre[0],mid,post.at(-1)];
const base=fs.readFileSync('profiles/bn_big_general.brf','utf8');
function replace(s,a,b){if(s.split(a).length!==2)throw Error('BRF anchor '+a);return s.replace(a,b)}
let brf=replace(base,'    switch toll=yes 10000','    switch and toll=yes not highway=motorway|motorway_link 10000');
brf=replace(brf,'    switch motorroad=yes 10000','    switch and motorroad=yes not highway=motorway|motorway_link 10000');
brf=replace(brf,'    switch highway=motorway|motorway_link 10000\n','');
brf=replace(brf,'    switch highway=secondary|secondary_link 1.020','    switch highway=motorway|motorway_link 1.01\n    switch highway=secondary|secondary_link 1.020');
const approachLength=p=>p.slice(1).reduce((n,b,i)=>n+dist(p[i],b),0);
const result={direction:dir,sourceSha256:sha,referenceOnly:true,navigable:false,points,approachMeters:{entry:approachLength(pre),exit:approachLength(post)},requests:[],status:'not-run'};
function audit(data){
 const track=c.trackFromGeoJSON(data),ref=line.map(p=>[(p[0]-line[0][0])*111195,(p[1]-line[0][1])*111195*Math.cos(line[0][0]*Math.PI/180)]);
 const xy=p=>[(p[0]-line[0][0])*111195,(p[1]-line[0][1])*111195*Math.cos(line[0][0]*Math.PI/180)];
 const total=ref.slice(1).reduce((s,p,i)=>s+Math.hypot(p[0]-ref[i][0],p[1]-ref[i][1]),0);
 function project(p){const q=xy(p);let best={d:Infinity,s:0},offset=0;for(let i=1;i<ref.length;i++){const a=ref[i-1],b=ref[i],x=b[0]-a[0],y=b[1]-a[1],l=Math.hypot(x,y);if(!l)continue;const t=Math.max(0,Math.min(1,((q[0]-a[0])*x+(q[1]-a[1])*y)/(l*l)));const d=Math.hypot(q[0]-a[0]-t*x,q[1]-a[1]-t*y);if(d<best.d)best={d,s:offset+t*l};offset+=l}return best}
 const fail=msg=>{throw Error('IC audit: '+msg)};
 if(dist(track.points[0],points[0])>12||dist(track.points.at(-1),points.at(-1))>12||Math.abs(track.meters-total)>Math.max(100,total*.035))fail('endpoint or distance');
 let progress=0,maxDeviation=0;
 for(let i=1;i<track.points.length;i++){const a=track.points[i-1],b=track.points[i],n=Math.max(1,Math.ceil(dist(a,b)/10));if(n>600)fail('segment too long');for(let j=0;j<=n;j++){const q=project(a.map((x,k)=>x+(b[k]-x)*j/n));maxDeviation=Math.max(maxDeviation,q.d);if(q.d>12||q.s<progress-4)fail('geometry or direction');progress=Math.max(progress,q.s)}}
 if(progress<total-12)fail('incomplete geometry');
 const rows=data.features?.find(f=>f.geometry?.type==='LineString')?.properties?.messages,h=rows?.[0];
 if(!Array.isArray(h)||rows.length<2)fail('missing messages');
 const ix=['Longitude','Latitude','Distance','WayTags','NodeTags'].map(k=>h.indexOf(k));if(ix.some(i=>i<0))fail('message header');
 const [lo,la,di,wi,ni]=ix;let sum=0,last=0,tail=null,highway=0,link=0,ordinary=0;const classes=[];
 const bad=/(?:^|\s)(?:motorcycle=no|motorcycle=private|access=no|access=private|vehicle=no|vehicle=private|motor_vehicle=no|motor_vehicle=private|route=ferry)(?:\s|$)/;
 for(const r of rows.slice(1)){if(typeof r[wi]!=='string'||typeof r[ni]!=='string'||bad.test(r[wi]+' '+r[ni]))fail('access or row format');
  const p=[Number(r[la])/1e6,Number(r[lo])/1e6],delta=Number(r[di]),q=project(p),kind=r[wi].match(/(?:^|\s)highway=(\S+)/)?.[1];
  if(!Number.isFinite(delta)||delta<0||!Number.isFinite(q.d)||q.d>12||q.s<last-4||Math.abs(delta-(q.s-last))>Math.max(30,delta*.05))fail('message geometry');
  if(kind==='motorway')highway++;else if(kind==='motorway_link')link++;else if(['primary','primary_link'].includes(kind)&&!/(?:^|\s)(?:toll=yes|motorroad=yes)(?:\s|$)/.test(r[wi]))ordinary++;else fail('unexpected road class');
  if(delta>0)classes.push({kind,delta});sum+=delta;last=Math.max(last,q.s);tail=p;
 }
 if(!tail||dist(tail,track.points.at(-1))>12||Math.abs(sum-track.meters)>Math.max(50,track.meters*.025)||!highway||!link||!ordinary)fail('coverage or missing road classes');
 if(!['primary','primary_link'].includes(classes[0]?.kind)||!['primary','primary_link'].includes(classes.at(-1)?.kind))fail('both ordinary approaches required');
 const endpointOrdinary=(rows)=>{let n=0;for(const r of rows){if(!['primary','primary_link'].includes(r.kind))break;n+=r.delta}return n};
 if(endpointOrdinary(classes)<result.approachMeters.entry-8||endpointOrdinary([...classes].reverse())<result.approachMeters.exit-8)fail('ordinary approach coverage');
 return {meters:track.meters,referenceMeters:total,points:track.points.length,rows:rows.length-1,highway,link,ordinary,maxDeviation};
}
async function request(url,opts){const item={phase:opts.method==='POST'?'profile':'route'};result.requests.push(item);const r=await fetch(url,{...opts,headers:{...opts.headers,Origin:'https://penta2026.github.io','User-Agent':'B_Navi development IC diagnostic (Penta2026/b_navi)'},signal:AbortSignal.timeout(90000)});item.http=r.status;item.cors=r.headers.get('access-control-allow-origin');const s=await r.text();if(!r.ok)throw Error('BRouter HTTP '+r.status+' '+s.slice(0,500));if(!['*','https://penta2026.github.io'].includes(item.cors))throw Error('CORS unavailable');return s}
async function main(){
 result.brfSha256=crypto.createHash('sha256').update(brf).digest('hex');
 const p=await request('https://brouter.de/brouter/profile',{method:'POST',headers:{'Content-Type':'text/plain'},body:brf});
 const id=p.match(/(?:custom_|shared_)[A-Za-z0-9_-]+/)?.[0];if(!id)throw Error('Missing profile ID');
 await new Promise(r=>setTimeout(r,5000));
 const url=new URL('https://brouter.de/brouter');url.searchParams.set('lonlats',points.map(p=>p[1]+','+p[0]).join('|'));url.searchParams.set('profile',id);url.searchParams.set('alternativeidx','0');url.searchParams.set('format','geojson');url.searchParams.set('timode','3');
 const response=await request(url,{});fs.mkdirSync('kanmon-ic-live',{recursive:true});fs.writeFileSync('kanmon-ic-live/'+dir+'-raw.json',response);
 result.audit=audit(JSON.parse(response));result.status='pass';
}
main().catch(e=>{result.status='failed';result.error=String(e.message||e);process.exitCode=1}).finally(()=>{fs.mkdirSync('kanmon-ic-live',{recursive:true});fs.writeFileSync('kanmon-ic-live/'+dir+'-report.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2))});
