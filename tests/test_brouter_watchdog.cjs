'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const client=require('../public-brouter-client.js');
test('watchdog errors are not profile expiry: no immediate retry, fasttravel mode unchanged',async()=>{
 global.location={href:'https://penta2026.github.io/b_navi/'};
 const points=[[34.4,132.45],[34.68,135.8]],calls=[];
 const mock=async(url,opts)=>{
  const s=String(url);calls.push(s);
  if(s.endsWith('.brf'))return new Response('---context:way\n---context:node\n');
  if(s.endsWith('/profile'))return new Response('{"id":"custom_fast_watchdog"}');
  return new Response('operation killed by thread-priority-watchdog after 1 seconds',{status:400});
 };
 await assert.rejects(client.query(points,2,3,mock),e=>e.code==='BROUTER_WATCHDOG'&&/中断/.test(e.message));
 assert.equal(calls.length,1);
 assert.equal(new URL(calls[0]).searchParams.get('profile'),'car-fast');
 assert.equal(new URL(calls[0]).searchParams.get('lonlats'),'132.45,34.4|135.8,34.68');
});
test('watchdog formatting also handles other HTTP codes, ordinary errors remain distinct',()=>{
 for(const status of [400,503])assert.equal(client.errorFromResponse({status},'operation killed by thread-priority-watchdog after 1 seconds','経路計算').code,'BROUTER_WATCHDOG');
 assert.equal(client.errorFromResponse({status:400},'no track found','経路計算').code,undefined);
 assert.match(client.errorFromResponse({status:429},'busy','経路計算').message,/429/);
});
test('app suppresses misleading road-connection advice for watchdog only and assets match',()=>{
 const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
 assert.match(read('app.js'),/e\?\.code!=='BROUTER_WATCHDOG'&&\/no track found\|HTTP 400/);
 const versions=[...read('index.html').matchAll(/public-brouter-client\.js\?v=([\w.-]+)"/g)];
 assert.equal(versions.length,1);
 const running=read('app.js').match(/const BNAVI_RUNNING_VERSION='v(56-dev15\.\d+\.\d+)'/);
 assert.ok(running,'runtime build must be present');
 assert.equal(versions[0][1],'20261217-'+running[1]);
 assert.ok(read('index.html').includes('v'+running[1]+' 読込中'));
 assert.ok(read('sw.js').includes('public-brouter-client.js?v='+versions[0][1]+"'"));

});
