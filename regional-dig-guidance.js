/* Isolated section guidance state machine, simulation only. No device GPS/audio. */
(function(root){'use strict';
const C=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null),ride=root.BNaviDigRide||(typeof require==='function'?require('./dig-ride.js'):null),records=root.BNaviRegionalDigRecord||(typeof require==='function'?require('./regional-dig-record.js'):null);
function create(record,deps){
 const v=records.validate(record,deps),sections=v.sections.map(s=>{
  if(s.type==='walk')return s;
  const track=ride.densify({points:s.points,cues:s.cues},20),cum=[0];for(let i=1;i<track.points.length;i++)cum.push(cum[i-1]+C.meters(track.points[i-1],track.points[i])/1000);
  return {...s,...track,cum};
 });
 let index=0,progress=0,status='awaiting-start',lastTime=-Infinity,matched=false,notice='区間開始位置で確認してください';
 const snapshot=()=>{const s=sections[index],cue=status==='road'&&matched?s.cues.find(c=>c.offset>=progress&&!['start','destination'].includes(c.desc)):null;return {status,sectionId:s?.id??null,kind:s?.kind??null,index,total:sections.length,progress,notice,matched,nextCue:cue?.desc??null,cue:cue?{offset:cue.offset,desc:cue.desc,meters:Math.max(0,(s.cum[cue.offset]-s.cum[progress])*1000)}:null,navigable:false}};
 function suspend(message='GPS未確認・案内停止'){matched=false;notice=message;return snapshot()}
 const fixValid=f=>Array.isArray(f?.point)&&f.point.length===2&&f.point.every(Number.isFinite)&&Number.isFinite(f.accuracy)&&f.accuracy>=0&&f.accuracy<=30&&Number.isFinite(f.time)&&f.time>lastTime;
 function start(f,confirmed){
  if(status!=='awaiting-start'||confirmed!==true||!fixValid(f))throw Error('区間開始確認が必要');
  const s=sections[index];if(C.meters(f.point,s.points[0])>35)throw Error('区間開始位置未確認');
  lastTime=f.time;progress=0;matched=false;status=s.type==='walk'?'walking':'road';notice=s.type==='walk'?'エンジン停止・押し歩き。現地標識を確認。':'道路区間の案内を開始';return snapshot();
 }
 function update(f){
  if(status!=='road')return snapshot();
  if(!fixValid(f))return suspend('GPS精度・時刻を確認');
  lastTime=f.time;const s=sections[index],p=ride.progressIndex(s.points,s.cum,f.point,progress,{maxAdvanceKm:.15,backKm:.04});
  if(p.distanceMeters>35)return suspend('経路外・進行保持');
  matched=true;progress=p.index;notice='道路区間を案内中';
  if(progress>=s.points.length-1&&C.meters(f.point,s.points.at(-1))<=25){status='awaiting-transition';notice='安全な場所で次区間を確認'}
  return snapshot();
 }
 function finishWalking(f,confirmed){
  if(status!=='walking'||confirmed!==true||!fixValid(f)||C.meters(f.point,sections[index].points.at(-1))>35)throw Error('押し歩き出口未確認');
  lastTime=f.time;status='awaiting-transition';notice='押し歩き終了。次の道路区間を確認';return snapshot();
 }
 function advance(confirmed){
  if(status!=='awaiting-transition'||confirmed!==true)throw Error('区間終了確認が必要');
  if(index===sections.length-1){status='complete';notice='周遊案内終了';return snapshot()}
  index++;progress=0;status='awaiting-start';notice='次区間開始位置を確認。隙間を自動案内しません';return snapshot();
 }
 return {snapshot,start,update,finishWalking,advance,suspend};
}
const api={create};root.BNaviRegionalDigGuidance=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
