/* Independently audited regional riding selection. Never a legacy route record. */
(function(root){'use strict';
const get=(n,p)=>root[n]||(typeof require==='function'?require(p):null);
const records=get('BNaviRegionalDigRecord','./regional-dig-record.js'),baseline=get('BNaviRegionalDigBaseline','./regional-dig-baseline.js'),guide=get('BNaviRegionalDigGuidance','./regional-dig-guidance.js');
const loop=get('BNaviDigLoop','./dig-loop-core.js');
const clone=x=>JSON.parse(JSON.stringify(x)),MAX=4000000;
function validate(record,deps){
 if(record?.version!==5||record.kind!=='regional-dig-adopted'||record.navigable!==false)throw Error('広域走行選択形式不正');
 const v=records.validate(record.plan,deps);
 if(v.candidate.endpointRepaired)throw Error('地点付近の道路を補った計画は、走行案内には対応していません。');
 if(v.record.snapshot.regionalPlan.endpointBindings)throw Error('往復で道路を補った計画は、走行案内には対応していません。');
 const b=baseline.audit(v.candidate,deps,record.baselineEvidence);
 if(v.meters>b.meters*loop.DISTANCE_POLICY.max)throw Error('一般ルートと比べて距離が長すぎます。');
 return {record:clone(record),plan:v,baseline:b,navigable:false};
}
function adopt(plan,baselineEvidence,deps){return validate({version:5,kind:'regional-dig-adopted',navigable:false,plan:clone(plan),baselineEvidence:clone(baselineEvidence)},deps)}
function encode(record,deps){validate(record,deps);const s=JSON.stringify(record);if(s.length>MAX)throw Error('保存容量超過');return s}
function decode(s,deps){if(typeof s!=='string'||!s||s.length>MAX)throw Error('保存資料なし・容量超過');return validate(JSON.parse(s),deps)}
// Device-independent controller. Host owns the existing GPS watcher. All
// speech is cancelled on invalid/stale/off-route fixes or any transition.
function createSession(record,deps,{clock=()=>Date.now(),speak=()=>false,cancelSpeech=()=>{},onState=()=>{},isCurrent=()=>true}={}){
 const v=validate(record,deps),g=guide.create(v.record.plan,deps);
 let active=true,latest=null,lastReceived=-Infinity,lastAccepted=-Infinity,spoken=new Set(),audio=false;
 function quiet(){if(audio){cancelSpeech();audio=false}}
 function emit(){const s={...g.snapshot(),active,fixReady:fresh(latest)};onState(s);return s}
 function fresh(f){const now=clock();return !!f&&Array.isArray(f.point)&&f.point.length===2&&f.point.every(Number.isFinite)&&Number.isFinite(f.accuracy)&&f.accuracy>=0&&f.accuracy<=30&&Number.isFinite(f.time)&&f.time<=now+1000&&now-f.time<=5000}
 function stop(){if(!active)return {...g.snapshot(),active:false,fixReady:false};active=false;latest=null;quiet();if(g.snapshot().status!=='complete')g.suspend('区間案内を停止しました');return emit()}
 function check(){if(!active)throw Error('案内停止中');if(!isCurrent()){stop();throw Error('計画条件が変わりました')}}
 function observe(pos){
  if(!active)return emit();if(!isCurrent())return stop();
  const f={point:[pos?.coords?.latitude,pos?.coords?.longitude],accuracy:pos?.coords?.accuracy,time:pos?.timestamp,speed:pos?.coords?.speed};
  // Identical cached callbacks do not invalidate a still-fresh fix.
  // Never extend its lifetime or advance/speak twice.
  if(fresh(f)&&fresh(latest)&&f.time===lastReceived&&f.time===latest.time&&f.point.every((x,i)=>x===latest.point[i])&&f.accuracy===latest.accuracy&&Object.is(f.speed,latest.speed))return emit();
  if(!fresh(f)||f.time<=lastReceived){latest=null;quiet();g.suspend('GPS精度・時刻未確認。案内保留');return emit()}
  lastReceived=f.time;latest=f;
  if(g.snapshot().status!=='road')return emit();
  const s=g.update(f);lastAccepted=f.time;
  if(!s.matched||s.status!=='road'){quiet();return emit()}
  const cue=s.cue;
  if(cue&&cue.meters<=130){
   const immediate=cue.meters<=20&&f.accuracy<=25,k=s.sectionId+':'+cue.offset+':'+(immediate?'now':'ahead');
   if(!spoken.has(k)){spoken.add(k);if(immediate)spoken.add(s.sectionId+':'+cue.offset+':ahead');audio=speak(cue,immediate)===true||audio}
  }
  return emit();
 }
 function tick(){if(!active)return emit();if(!isCurrent())return stop();if(!fresh(latest)){latest=null;quiet();g.suspend('GPS途絶・音声案内保留')}return emit()}
 function action(confirmed){
  check();if(confirmed!==true)throw Error('安全な場所で確認してください');const s=g.snapshot();
  quiet();
  if(s.status==='awaiting-transition'){if(!fresh(latest)||Number.isFinite(latest.speed)&&latest.speed>0.8)throw Error('停止位置を新しいGPSで確認してください');g.advance(true);latest=null;if(g.snapshot().status==='complete')return stop();return emit()}
  if(!fresh(latest)||latest.time<=lastAccepted)throw Error('新しいGPS位置を取得してください');
  if(Number.isFinite(latest.speed)&&latest.speed>0.8)throw Error('停止してから確認してください');
  if(s.status==='awaiting-start')g.start(latest,true);
  else if(s.status==='walking')g.finishWalking(latest,true);
  else throw Error('道路走行中は区間切替できません');
  lastAccepted=latest.time;return emit();
 }
 return {observe,tick,action,stop,snapshot:()=>({...g.snapshot(),active,fixReady:fresh(latest)}),error:()=>{latest=null;quiet();g.suspend('GPS取得失敗・案内保留');return emit()}};
}
const api={adopt,validate,encode,decode,createSession};root.BNaviRegionalDigAdoption=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
