const fs=require('node:fs'),crypto=require('node:crypto'),{analyse}=require('./reanalyse_kanmon_ic.cjs');
const bytes=fs.readFileSync(process.argv[2]),sha=crypto.createHash('sha256').update(bytes).digest('hex');
if(sha!=='2d40f20578cce669b450ceb69e67f965a680de73ccc3b92e67202705504dd9b9')throw Error('source hash mismatch');
const raw=JSON.parse(bytes),r=analyse(raw),ways=new Map(raw.elements.filter(w=>w.type==='way').map(w=>[w.id,w]));
const dist=(a,b)=>Math.hypot((b[0]-a[0])*111195,(b[1]-a[1])*111195*Math.cos(a[0]*Math.PI/180));
function approach(e){
 const j=e.joins.filter(x=>x.eligibleCandidate);if(j.length!==1)throw Error('ambiguous join');
 const w=ways.get(j[0].wayId),i=w.nodes.indexOf(e.node),step=e.role==='entry'?-1:1;
 if(w.tags.oneway!=='yes'||i<0)throw Error('ordinary direction');
 const p=[w.geometry[i]],all=[];let available=0;
 for(let k=i+step;k>=0&&k<w.geometry.length;k+=step){const a=w.geometry[k-step],b=w.geometry[k];available+=dist([a.lat,a.lon],[b.lat,b.lon]);all.push(b)}
 let remaining=Math.min(60,available-2);if(remaining<18)throw Error('short approach');
 for(const b of all){const a=p.at(-1),l=dist([a.lat,a.lon],[b.lat,b.lon]);if(l>=remaining){const t=remaining/l;p.push({lat:a.lat+(b.lat-a.lat)*t,lon:a.lon+(b.lon-a.lon)*t});remaining=0;break}p.push(b);remaining-=l}
 if(remaining>0.001)throw Error('incomplete approach');
 const pts=p.map(x=>[x.lat,x.lon]);return e.role==='entry'?pts.reverse():pts;
}
const directions={};
for(const d of r.directions){if(!d.verifiedGeometry)throw Error('geometry');const j=r.ordinaryJoins.find(x=>x.id===d.id),pre=approach(j.entry),post=approach(j.exit),bridge=d.path.find(w=>w.id===(d.id==='honshu-to-kyushu'?139531689:569000669));
 const line=[...pre,...d.path.flatMap(w=>w.points.slice(1)),...post.slice(1)],mid=bridge.points[0].map((x,i)=>(x+bridge.points.at(-1)[i])/2);
 const length=p=>p.slice(1).reduce((n,b,i)=>n+dist(p[i],b),0);
 directions[d.id]={entry:pre[0],exit:post.at(-1),mid,line,approachMeters:{entry:length(pre),exit:length(post)},wayIds:d.path.map(w=>w.id)};
}
const result={version:1,revision:'kanmon-ic-osm-20261217-v1',sourceSha256:sha,osmBase:r.osmBase,attribution:'© OpenStreetMap contributors, ODbL, https://www.openstreetmap.org/copyright',referenceOnly:true,navigable:false,directions};
fs.writeFileSync('kanmon-ic-reference.json',JSON.stringify(result,null,2)+'\n');console.log('REFERENCE_JSON='+JSON.stringify(result));
