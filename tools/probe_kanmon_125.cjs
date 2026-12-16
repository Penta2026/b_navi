// Research only. No app adoption. Public city representative coordinates.
const fs=require('node:fs'),c=require('../public-brouter-client.js'),t=require('../route-tuning.js');
const base=fs.readFileSync('profiles/bn_125_general.brf','utf8');
const custom=t.normalize({preferences:t.normalizePreferences(null)},1);
const compiled=t.tuneProfile(base,custom,1,1);
const brf=c.longGeneralProfile(compiled.replace('    switch toll=yes 10000\n',''));
if(brf===compiled||brf.includes('    switch toll=yes 10000'))throw Error('probe profile not created');
const points=[[34.397,132.459],[33.5902,130.4017]];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function run(){
 const post=await fetch(c.SERVER+'/profile',{method:'POST',headers:{'Content-Type':'text/plain'},body:brf,signal:AbortSignal.timeout(30000)});
 const body=await post.text();console.log('profile HTTP',post.status);if(!post.ok)throw Error(body.slice(0,160));const id=body.match(/(?:custom_|shared_)[A-Za-z0-9_-]+/)?.[0];if(!id)throw Error('profile id missing');
 await pause(2500);
 const url=new URL(c.SERVER);url.search=new URLSearchParams({lonlats:points.map(p=>p[1]+','+p[0]).join('|'),profile:id,alternativeidx:'0',format:'geojson',timode:'3'});
 const r=await fetch(url,{signal:AbortSignal.timeout(90000)});console.log('route HTTP',r.status,'CORS',r.headers.get('access-control-allow-origin'));if(!r.ok)throw Error((await r.text()).slice(0,250));
 const raw=await r.json(),f=raw.features.find(x=>x.geometry.type==='LineString'),p=f.properties,rows=p.messages;
 console.log('distance',p['track-length'],'hints',p.voicehints?.length,'row header',rows[0]);
 const lon=rows[0].indexOf('Longitude'),lat=rows[0].indexOf('Latitude'),tags=rows[0].indexOf('WayTags');
 console.log('TOLL OR TUNNEL REGION rows',JSON.stringify(rows.slice(1).filter(x=>/toll=yes/.test(x[tags])||(+x[lat]>33945000&&+x[lat]<33985000&&+x[lon]>130935000&&+x[lon]<130980000)).map(x=>[x[lat],x[lon],x[tags],x[rows[0].indexOf('Distance')]])));
 console.log('total points',f.geometry.coordinates.length,'tunnel area geometry',JSON.stringify(f.geometry.coordinates.filter(x=>x[0]>130.94&&x[0]<130.98&&x[1]>33.945&&x[1]<33.985).filter((x,i)=>i%5===0)));
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
