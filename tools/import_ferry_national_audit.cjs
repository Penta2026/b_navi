/* Import only complete audited port pairs. Run against a downloaded CI
 * artifact summary; never infer a passing check from a missing result. */
const fs=require('node:fs'),F=require('../regional-ferry.js'),P=require('../regional-ferry-port-road.js');
const base=require('../data/ferry_catalogue.json'),extra=require('../data/ferry_national_catalogue.json'),ref=require('../data/ferry_national_port_reference.json'),prev=require('../data/ferry_national_port_audit.json');
const cat=P.catalogue(ref,F.extend(base,extra));
const file=process.argv[2],run=Number(process.argv[3]);if(!file||!Number.isSafeInteger(run)||run<=0)throw Error('Usage: node tools/import_ferry_national_audit.cjs summary.json RUN_ID');
const raw=JSON.parse(fs.readFileSync(file,'utf8'));if(!Array.isArray(raw))throw Error('audit summary must be an array');
const accepted=[],rejected=[];
for(const p of ref.ports){
 const pair=raw.filter(x=>x.port===p.id&&x.vehicle===1);
 if(!pair.length)continue;
 if(pair.length!==2||pair.some(x=>x.roadOnly!==true||x.gateNode!==p.gate.node||x.gateWay!==p.gate.way||x.probeNode!==p.probe.node||x.probeWay!==p.probe.way)){rejected.push(p.id);continue;}
 try{if(P.readiness(cat,{schema:1,checks:pair},p.id,1).status!=='road-handoff-tested')throw Error('incomplete');accepted.push(...pair);}catch(e){rejected.push(p.id+': '+e.message);}
}
const replaced=new Set(accepted.map(x=>x.port));
const next={...prev,sourceRuns:[...new Set([...prev.sourceRuns,run])],checks:[...prev.checks.filter(x=>!replaced.has(x.port)||x.vehicle!==1),...accepted]};
for(const p of ref.ports)P.readiness(cat,next,p.id,1);
console.error(JSON.stringify({accepted:accepted.length,rejected}));
process.stdout.write(JSON.stringify(next,null,2)+'\n');
