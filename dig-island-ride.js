/* Phase 10.2: validate mixed island itinerary; never export reference bridges. */
(function(root){'use strict';
const C=root.BNaviDigLoop||(typeof require==='function'?require('./dig-loop-core.js'):null);
function validate(record,router,geometry,refs){
 if(record?.version!==2||![0,1].includes(record.vehicle)||!['smart','adventure','luxury'].includes(record.style)||!Number.isFinite(record.baselineMeters)||record.baselineMeters<=0)throw Error('しまなみ保存条件が不正です');
 const stops=C.validateLoop(record.stops),stages=router.plan(stops,record.vehicle,geometry,refs),raw=record.sections;
 if(!Array.isArray(raw)||raw.length!==stages.length||raw.length>36)throw Error('島渡り区間数が不正です');
 const guidance=[],sections=[];let meters=0;
 for(let i=0;i<stages.length;i++){
 const stage=stages[i],s=raw[i];if(s?.type!==stage.type||!Array.isArray(s.points)||s.points.length<2||s.points.length>100000||!s.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=20&&p[0]<=46&&p[1]>=122&&p[1]<=154))throw Error('島渡り形状が不正です');
 if(stage.type==='bridge'){
 if(!s.referenceOnly||s.gpx||s.bridgeIndex!==stage.bridgeIndex||C.meters(s.points[0],stage.from)>25||C.meters(s.points.at(-1),stage.to)>25)throw Error('橋参考線が不正です');
 sections.push({type:'bridge',points:s.points,referenceOnly:true,bridgeIndex:stage.bridgeIndex,label:stage.name+'（原付通路参考線）',color:'#b57a20',dash:'7 4',width:5});
 }else{
 router.validateRoad(stage,{points:s.points});const cues=s.cues;
 if(!Array.isArray(cues)||cues.some(c=>!Number.isInteger(c.offset)||c.offset<0||c.offset>=s.points.length||typeof c.desc!=='string'))throw Error('島内案内指示が不正です');
 const anchorOnly=!!s.anchorOnly;if(anchorOnly&&(C.length(s.points)>5||cues.length))throw Error('接続点形状が不正です');
 sections.push({type:'road',points:s.points,label:s.label||'島内道路',color:'#7957b5',width:5,anchorOnly});
 guidance.push({name:s.label||'島内道路',points:s.points,turnCues:cues,sectionIndex:i,bridgeAfter:stages[i+1]?.type==='bridge',checkpointAfter:stage.checkpointEnd?stage.checkpoint:null,anchorOnly});
 }
 meters+=C.length(s.points);
 }
 if(meters<=0||meters>record.baselineMeters*C.DISTANCE_POLICY.max)throw Error('周遊距離上限を超えています');
 const plan=router.verifyPlan({sections,guidance,bridges:sections.filter(s=>s.type==='bridge').length},stops);if(!plan.ok)throw Error(plan.errors.join('／'));
 return {...record,stops,sections:raw,meters,plan:{sections,guidance}};
}
function fromCandidate(candidate,base){const byIndex=new Map(candidate.guidance.map(g=>[g.sectionIndex,g]));return {...base,version:2,sections:candidate.sections.map((s,i)=>s.type==='bridge'?{type:'bridge',points:s.points,bridgeIndex:s.bridgeIndex,referenceOnly:true}:{type:'road',points:s.points,cues:byIndex.get(i)?.turnCues||[],anchorOnly:!!s.anchorOnly,label:s.label})}}
function roadGpx(record){const roads=record.sections.filter(s=>s.type==='road'&&!s.anchorOnly);if(!roads.length)throw Error('保存可能な島内道路がありません');return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="B_Navi" xmlns="http://www.topografix.com/GPX/1/1"><metadata><desc>島内道路のみ。橋参考線は含みません。</desc></metadata><trk><name>Shimanami DIG island roads</name>'+roads.map(s=>'<trkseg>'+s.points.map(p=>'<trkpt lat="'+p[0]+'" lon="'+p[1]+'"/>').join('')+'</trkseg>').join('')+'</trk></gpx>'}
function checkpointReady(leg,index,awaiting,remainingMeters){return !awaiting&&leg?.checkpointAfter===index+1&&remainingMeters<=80}
const api={validate,fromCandidate,roadGpx,checkpointReady};root.BNaviDigIslandRide=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
