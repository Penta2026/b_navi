/* Explicit ferry/bridge transitions. GPS cannot advance through water.
 * Host owns GPS and speech. Experimental device acceptance controller. */
(function(root){'use strict';
const get=(n,p)=>root[n]||(typeof require==='function'?require(p):null);
const J=get('BNaviFerryJourney','./regional-ferry-journey.js'),L=get('BNaviDigLoop','./dig-loop-core.js'),D=get('BNaviDigRide','./dig-ride.js');
function create(record,deps,{clock=()=>Date.now(),speak=()=>false,cancelSpeech=()=>{},onState=()=>{},isCurrent=()=>true}={}){
 const v=J.validateRecord(record,deps);
 if(v.record.plan.endpointBindings||v.record.plan.stages.some(s=>['kanmon-walk','kanmon-road'].includes(s.crossingId)))throw Error('共通道路接続・関門混合フェリー計画は実走行検証待ちです。GPS試験案内はまだ利用できません');
 const parts=v.record.snapshot.results.map(({stage,result})=>{
  if(['ferry','moped-bridge-reference'].includes(stage.kind))return {stage,manual:true};
  const track=D.densify({points:result.points,cues:result.cues},20),cum=[0];for(let i=1;i<track.points.length;i++)cum.push(cum[i-1]+L.meters(track.points[i-1],track.points[i])/1000);
  return {stage,...track,cum,manual:false};
 });
 let index=0,progress=0,status='awaiting-start',active=true,latest=null,lastTime=-Infinity,notice='安全な場所で道路区間の開始を確認',matched=false,spoken=new Set();
 const fresh=f=>!!f&&f.point.every(Number.isFinite)&&Number.isFinite(f.accuracy)&&f.accuracy>=0&&f.accuracy<=30&&Number.isFinite(f.time)&&f.time<=clock()+1000&&clock()-f.time<=5000;
 const stopped=f=>fresh(f)&&Number.isFinite(f.speed)&&f.speed>=0&&f.speed<=.8;
 const quiet=()=>{cancelSpeech();matched=false};
 function snapshot(){const p=parts[index];return {active,status,index,total:parts.length,kind:p.stage.kind,notice,progress,matched,fixReady:stopped(latest),navigable:false};}
 function emit(){const s=snapshot();onState(s);return s;}
 function stop(){if(active){quiet();active=false;latest=null;if(status!=='complete'){status='stopped';notice='案内を終了しました'}}return emit();}
 function next(){quiet();latest=null;progress=0;if(index===parts.length-1){status='complete';notice='旅程終了';return stop()}index++;status='awaiting-start';notice=parts[index].manual?'現地誘導に従い、乗船・橋の移動を確認':'次の道路区間の開始を確認';return emit();}
 function observe(pos){
  if(!active)return snapshot();if(!isCurrent())return stop();
  const f={point:[pos?.coords?.latitude,pos?.coords?.longitude],accuracy:pos?.coords?.accuracy,time:pos?.timestamp,speed:pos?.coords?.speed};
  if(fresh(f)&&fresh(latest)&&f.time===lastTime&&f.point.every((x,i)=>x===latest.point[i])&&f.accuracy===latest.accuracy&&f.speed===latest.speed)return snapshot();
  if(!fresh(f)||f.time<=lastTime){latest=null;quiet();if(status==='road')notice='測位未確認、音声保留';return emit()}
  latest=f;lastTime=f.time;if(status!=='road')return emit();
  const p=parts[index],q=D.progressIndex(p.points,p.cum,f.point,progress,{maxAdvanceKm:.15,backKm:.04});
  if(q.distanceMeters>35){quiet();notice='経路外、音声保留';return emit()}
  progress=q.index;matched=true;notice='道路区間案内中';
  if(progress>=p.points.length-1&&L.meters(f.point,p.points.at(-1))<=25){quiet();status='awaiting-transition';notice='道路区間終了。安全な場所で次区間を確認';return emit()}
  const cue=p.cues.find(c=>c.offset>=progress&&!['start','destination'].includes(c.desc));
  if(cue){const meters=Math.max(0,(p.cum[cue.offset]-p.cum[progress])*1000,L.meters(f.point,p.points[cue.offset])),now=meters<=20&&f.accuracy<=25,key=index+':'+cue.offset+':'+(now?'now':'ahead');if(meters<=130&&!spoken.has(key)){spoken.add(key);if(now)spoken.add(index+':'+cue.offset+':ahead');speak({...cue,meters},now)}}
  return emit();
 }
 function tick(){if(!active)return snapshot();if(!isCurrent())return stop();if(!fresh(latest)){latest=null;if(status==='road'){quiet();notice='GPS途絶、音声保留'}}return emit();}
 function action(confirmed){
  if(!active||!isCurrent()||confirmed!==true)throw Error('安全な停止位置で確認してください');
  if(!stopped(latest))throw Error('新しい停止GPS（速度・精度）を確認してください');
  const p=parts[index],f=latest;
  if(status==='awaiting-transition')return next();
  if(status==='awaiting-start'){
   const start=p.manual?p.stage.from:p.points[0];
   if(L.meters(f.point,start)>35)throw Error('区間開始位置が一致しません');
   quiet();latest=null;status=p.manual?'manual':'road';notice=p.manual?(p.stage.kind==='ferry'?'船移動中：道路音声停止。下船後に陸上接続点で確認':'橋参考区間：道路音声停止。現地標識に従う'):'道路区間開始';return emit();
  }
  if(status==='manual'){if(L.meters(f.point,p.stage.to)>35)throw Error('下船・橋出口の陸上接続点を確認してください');return next();}
  throw Error('走行中の切替はできません');
 }
 return {snapshot,observe,tick,action,stop};
}
const api={create};root.BNaviFerryGuidance=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
