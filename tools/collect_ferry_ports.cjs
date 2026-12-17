/* Small, bounded OSM API windows; source centres are not navigation pins.
 * Preserve raw data and report only real named facilities and road topology. */
const fs=require('node:fs'),crypto=require('node:crypto');
const input=require('../data/ferry_port_research.json');
const folder='ferry-port-evidence';fs.mkdirSync(folder,{recursive:true});
(async()=>{const results=[];
 for(const p of input.ports.filter(p=>process.argv.includes('--national-missing')?['yokosuka','izumiotsu'].includes(p.id):process.argv.includes('--national-first')?['misaki','saganoseki','aomori-seikan','hakodate-seikan'].includes(p.id):!process.argv.includes('--remaining')||!['akashi','iwaya','hiroshima','matsuyama'].includes(p.id))){
  const [lat,lon]=p.center,r=p.radius,bbox=[lon-r,lat-r,lon+r,lat+r].join(',');
  const res=await fetch('https://api.openstreetmap.org/api/0.6/map.json?bbox='+bbox,{headers:{'User-Agent':'B_Navi port connection research Penta2026/b_navi'},signal:AbortSignal.timeout(45000)});
  console.log('PORT_HTTP',p.id,res.status);
  if(!res.ok){results.push({id:p.id,error:'HTTP '+res.status});continue}
  const raw=await res.text(),d=JSON.parse(raw),hash=crypto.createHash('sha256').update(raw).digest('hex');
  fs.writeFileSync(folder+'/'+p.id+'.json',raw);
  const nodes=new Map(d.elements.filter(x=>x.type==='node').map(x=>[x.id,x]));
  const coords=id=>{const n=nodes.get(id);return n?[n.lat,n.lon]:null};
  const dist=(a,b)=>Math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*111195*Math.cos(lat*Math.PI/180));
  const roads=d.elements.filter(w=>w.type==='way'&&w.tags?.highway&&w.nodes?.some(n=>coords(n)&&dist(coords(n),p.center)<650));
  const facilities=d.elements.filter(e=>e.id===p.terminalWay&&e.type==='way'||e.tags&&(/フェリー|ジェノバ|航送|車両|車輌|乗船|のりば|待機/.test(e.tags.name||'')||e.tags.amenity==='ferry_terminal'||e.tags.route==='ferry'));
  const compact={id:p.id,sha256:hash,facilities:facilities.map(e=>({id:e.id,type:e.type,tags:e.tags,point:e.type==='node'?coords(e.id):e.nodes?.map(coords).filter(Boolean).slice(0,20)})),roads:roads.map(w=>({id:w.id,tags:w.tags,nodes:w.nodes.map(n=>[n,coords(n),nodes.get(n)?.tags||{}])}))};
  fs.writeFileSync(folder+'/'+p.id+'-topology.json',JSON.stringify(compact,null,2));
  console.log('PORT_TOPOLOGY='+JSON.stringify({...compact,facilities:compact.facilities.filter(f=>f.type!=='relation'&&f.tags?.route!=='ferry'),roads:compact.roads.filter(w=>['service','unclassified','residential','tertiary','secondary','primary','trunk'].includes(w.tags.highway)).map(w=>({...w,nodes:w.nodes.filter((n,i)=>i===0||i===w.nodes.length-1||Object.keys(n[2]).length)}))}));
  results.push({id:p.id,hash,ways:roads.length,facilities:facilities.length});
  await new Promise(r=>setTimeout(r,3000));
 }
 console.log('PORT_RESULTS='+JSON.stringify(results));fs.writeFileSync(folder+'/summary.json',JSON.stringify(results,null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
