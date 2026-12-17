const fs=require('node:fs'),assert=require('node:assert/strict');
const F=require('../regional-ferry.js'),P=require('../regional-ferry-port-road.js'),client=require('../public-brouter-client.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const baseRef=require('../data/ferry_port_road_reference.json'),nationalRef=require('../data/ferry_national_port_reference.json');
const cat=P.catalogue({...nationalRef,ports:[...baseRef.ports,...nationalRef.ports]},F.extend(require('../data/ferry_catalogue.json'),require('../data/ferry_national_catalogue.json')));
const folder='ferry-port-live';fs.mkdirSync(folder,{recursive:true});let count=0,last=0,current='',stopped=false;const out=[];
const audits=require('../data/ferry_national_port_audit.json');
const ports=nationalRef.ports.filter(p=>P.readiness(cat,audits,p.id,1).status!=='road-handoff-tested');
const groups=new Map();
for(const p of ports){const k=JSON.stringify([p.gate,p.probe,p.sourceSha256]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(p);}
console.log('NATIONAL_AUDIT_BATCH',ports.length,groups.size);
const maxRequests=Math.min(100,groups.size*2+2);
const net=async(url,o={})=>{
 const u=new URL(url);
 if(u.origin==='https://penta2026.github.io'&&u.pathname==='/b_navi/profiles/bn_125_general.brf')return new Response(fs.readFileSync('profiles/bn_125_general.brf','utf8'));
 if(u.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(u.pathname)||stopped||count>=maxRequests)throw Error('bounded public requests stopped');
 const wait=Math.max(0,5000-(Date.now()-last));if(wait)await new Promise(r=>setTimeout(r,wait));count++;
 try{const r=await fetch(url,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi port road research Penta2026/b_navi'}});const body=await r.text();console.log('PORT_LIVE_HTTP',count,r.status,current);if(!r.ok){stopped=true;console.log(body.slice(0,400))}if(!o.method&&r.ok)fs.writeFileSync(folder+'/raw-'+count+'.json',body);return new Response(body,{status:r.status,headers:r.headers})}catch(e){stopped=true;throw e}finally{last=Date.now()}
};
(async()=>{
 for(const group of groups.values()){
  if(stopped)break;
  for(const direction of ['approach','departure']){
   if(stopped)break;
   const p=group[0];current=p.id+'-'+direction;const spec=P.pair(cat,p.id,1,direction);
   try{const result=await client.query(spec.points,1,1,net,null,null,{regionalRoad:true,allowCarFallback:false});
    for(const alias of group){
     const own=P.pair(cat,alias.id,1,direction);
     const audit=P.audit(own,result,client);
     // Alias reuse only when the complete gate, probe and source are identical.
     audit.gateNode=alias.gate.node;audit.probeNode=alias.probe.node;audit.gateWay=alias.gate.way;audit.probeWay=alias.probe.way;
     out.push(audit);console.log('NATIONAL_PORT_LIVE='+JSON.stringify(audit));fs.writeFileSync(folder+'/'+alias.id+'-'+direction+'.json',JSON.stringify({spec:own,result,audit}));
    }
   }catch(e){for(const alias of group)out.push({port:alias.id,direction,error:e.message});console.log('NATIONAL_PORT_FAIL',group.map(p=>p.id).join(','),direction,e.message)}
  }
  fs.writeFileSync(folder+'/summary.json',JSON.stringify(out,null,2));
 }
 console.log('NATIONAL_AUDIT_SUMMARY='+JSON.stringify({ports:ports.length,checks:out.filter(r=>r.roadOnly).length,failures:out.filter(r=>!r.roadOnly),requests:count,stopped}));
 assert.equal(out.filter(r=>r.roadOnly).length,ports.length*2,'all selected ports both directions');
})().catch(e=>{console.error(e);process.exitCode=1});
