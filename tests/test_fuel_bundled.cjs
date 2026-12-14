const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
test('bundled snapshot validates all actual files and rejects partial or mixed data',async()=>{
 const {loadBundledFuel,PATHS}=await import('../fuel-bundled.mjs');let calls=0;
 const fetcher=async url=>{calls++;return new Response(fs.readFileSync(url))};
 const r=await loadBundledFuel({fetcher});
 assert.equal(calls,9);assert.equal(r.records.length,9);assert.equal(r.uniqueCount,16496);
 assert.equal(r.dataAt,'2026-11-14T21:20:41Z');
 await assert.rejects(loadBundledFuel({fetcher:async url=>url.pathname.endsWith('kyushu.json')?new Response('',{status:502}):fetcher(url)}),/502/);
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),sw=fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8');
 for(const id of ['offline-fuel-region','offline-fuel-download','offline-fuel-cancel','offline-fuel-progress'])assert.ok(!html.includes('id="'+id+'"'));
 assert.ok(html.includes('data-offline-poi="fuel"'));assert.ok(html.includes('id="offline-map-download"'));
 for(const p of PATHS)assert.ok(sw.includes("'"+p+"'"),p);
});
