const fs=require('node:fs'),assert=require('node:assert/strict');
const F=require('../regional-ferry.js'),P=require('../regional-ferry-port-road.js'),client=require('../public-brouter-client.js');
global.location={href:'https://penta2026.github.io/b_navi/'};
const baseRef=require('../data/ferry_port_road_reference.json'),nationalRef=require('../data/ferry_national_port_reference.json');
const cat=P.catalogue({...nationalRef,ports:[...baseRef.ports,...nationalRef.ports]},F.extend(require('../data/ferry_catalogue.json'),require('../data/ferry_national_catalogue.json')));
const folder='ferry-port-live';fs.mkdirSync(folder,{recursive:true});let count=0,last=0,current='',stopped=false;const out=[];
const remaining=process.argv.includes('--remaining'),ports=cat.ports().filter(p=>process.argv.includes('--national-first')?['misaki','saganoseki','aomori-seikan','hakodate-seikan'].includes(p.id):process.argv.includes('--east')?p.id==='takamatsu-east':remaining?!['akashi','iwaya','hiroshima','matsuyama'].includes(p.id):['akashi','iwaya','hiroshima','matsuyama'].includes(p.id));
if(!ports.length)throw Error('No port references');
const net=async(url,o={})=>{
 const u=new URL(url);
 if(u.origin==='https://penta2026.github.io'&&u.pathname==='/b_navi/profiles/bn_125_general.brf')return new Response(fs.readFileSync('profiles/bn_125_general.brf','utf8'));
 if(u.origin!=='https://brouter.de'||!['/brouter','/brouter/profile'].includes(u.pathname)||stopped||count>=(remaining?18:12))throw Error('bounded public requests stopped');
 const wait=Math.max(0,5000-(Date.now()-last));if(wait)await new Promise(r=>setTimeout(r,wait));count++;
 try{const r=await fetch(url,{...o,headers:{...o.headers,Origin:'https://penta2026.github.io',Referer:'https://penta2026.github.io/b_navi/','User-Agent':'B_Navi port road research Penta2026/b_navi'}});const body=await r.text();console.log('PORT_LIVE_HTTP',count,r.status,current);if(!r.ok){stopped=true;console.log(body.slice(0,400))}if(!o.method&&r.ok)fs.writeFileSync(folder+'/raw-'+count+'.json',body);return new Response(body,{status:r.status,headers:r.headers})}catch(e){stopped=true;throw e}finally{last=Date.now()}
};
(async()=>{for(const p of ports)for(const direction of ['approach','departure']){
 current=p.id+'-'+direction;const spec=P.pair(cat,p.id,1,direction);
 try{const result=await client.query(spec.points,1,1,net,null,null,{regionalRoad:true,allowCarFallback:false});const audit=P.audit(spec,result,client);out.push(audit);console.log('PORT_LIVE='+JSON.stringify(audit));fs.writeFileSync(folder+'/'+current+'.json',JSON.stringify({spec,result,audit}));}
 catch(e){out.push({port:p.id,direction,error:e.message});console.log('PORT_FAIL',current,e.message);if(stopped)break}
 }fs.writeFileSync(folder+'/summary.json',JSON.stringify(out,null,2));assert.equal(out.filter(r=>r.roadOnly).length,ports.length*2,'all selected ports both directions');})().catch(e=>{console.error(e);process.exitCode=1});
