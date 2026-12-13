/* 16.4: directional OSM lane interpretation. Map indications are not legal permission.
 * No live GPS, network, UI, routing or inferred JARTIC rules. */
(function(root){'use strict';
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const modes=['moped','motorcycle'];
const turns=new Set(['left','slight_left','sharp_left','through','right','slight_right','sharp_right','reverse','merge_to_left','merge_to_right']);
const no=new Set(['no','private','destination','delivery','customers','agricultural','forestry','permit','emergency','use_sidepath']);
const yes=new Set(['yes','designated','permissive']);
const changeMap={yes:[true,true],no:[false,false],not_left:[false,true],not_right:[true,false],only_right:[false,true],only_left:[true,false]};
function oneWay(t){const v=t.oneway;if(v===undefined)return ['roundabout','circular'].includes(t.junction)?1:0;if(['yes','1','true'].includes(v))return 1;if(v==='-1')return -1;if(['no','0','false'].includes(v))return 0;return null}
const count=v=>typeof v==='string'&&/^(?:[1-9]|1[0-9]|20)$/.test(v)?Number(v):null;
function field(t,k,dir,one){const d=k+':'+dir;if(own(t,d))return {key:d,value:t[d]};if(one!==0&&own(t,k))return {key:k,value:t[k]};return null}
function cells(t,k,dir,one,n,issues){const f=field(t,k,dir,one);if(!f)return null;const a=typeof f.value==='string'?f.value.split('|'):[];if(a.length!==n){issues.add('lane-count-mismatch:'+f.key);return null}return a.map(v=>v.trim())}
function turnCell(v){if(!v||v==='none')return null;const a=v.split(';').map(x=>x.trim());return a.every(x=>turns.has(x))?[...new Set(a)]:null}
function access(t,dir,one,n,mode,issues){
 const result=Array(n).fill('unknown');
 if(!modes.includes(mode)){issues.add('vehicle-unknown');return result}
 for(const k of ['access','vehicle','motor_vehicle',mode]){
  const scalar=own(t,k+':'+dir)?t[k+':'+dir]:t[k],lane=cells(t,k+':lanes',dir,one,n,issues);
  const classify=v=>yes.has(v)?'explicit-allow':no.has(v)?'restricted':'unknown';
  if(scalar!==undefined)result.fill(classify(scalar));
  if(lane)lane.forEach((v,i)=>{if(v)result[i]=classify(v)});
  if(one===0&&own(t,k+':lanes')&&!own(t,k+':lanes:'+dir))issues.add('undirected-access:'+k);
 }
 // Bus/PSV designation alone does not encode every exception or local regulation.
 for(const k of ['bus','psv','taxi','hov','bicycle']){
  const lane=cells(t,k+':lanes',dir,one,n,issues);
  if(lane)lane.forEach((v,i)=>{if(['designated','exclusive','only'].includes(v)&&result[i]!=='restricted'){result[i]='special-use';issues.add('special-use:'+k)}});
  if(one===0&&own(t,k+':lanes')&&!own(t,k+':lanes:'+dir))issues.add('undirected-access:'+k);
 }
 return result;
}
function parseArm(arm,mode){
 const issues=new Set(),t=arm?.tags,dir=arm?.travelDirection;
 const empty=()=>({lanes:[],count:null,issues:[...issues],direction:dir??null});
 if(!t||typeof t!=='object'||!['forward','backward'].includes(dir)||!['in','both'].includes(arm.direction)){issues.add('approach-invalid');return empty()}
 const one=oneWay(t);if(one===null||one===1&&dir!=='forward'||one===-1&&dir!=='backward'){issues.add('oneway-conflict');return empty()}
 const c=field(t,'lanes',dir,one),n=count(c?.value);
 if(!n){issues.add('directional-count-unknown');return empty()}
 if(Number.isInteger(arm.lanes)&&arm.lanes!==n){issues.add('lane-count-conflict');return empty()}
 if(one!==0&&own(t,'lanes')&&count(t.lanes)!==n)issues.add('lane-count-conflict');
 if(one===0&&own(t,'lanes')&&own(t,'lanes:forward')&&own(t,'lanes:backward')){
  const all=count(t.lanes),f=count(t['lanes:forward']),b=count(t['lanes:backward']),shared=own(t,'lanes:both_ways')&&t['lanes:both_ways']!=='0'?count(t['lanes:both_ways']):0;
  if(all===null||f===null||b===null||shared===null||all!==f+b+shared)issues.add('lane-count-conflict');
 }
 if(own(t,'lanes:both_ways')&&t['lanes:both_ways']!=='0')issues.add('shared-center-lane');
 if(Object.keys(t).some(k=>k.includes(':conditional')||/^(oneway|access|vehicle|motor_vehicle|moped|motorcycle):.*:(forward|backward)$/.test(k)&&k.includes('conditional')))issues.add('conditional-unresolved');
 if(t.oneway==='reversible'||t.oneway==='alternating'||Object.keys(t).some(k=>/^(lanes|turn|change|access):.*(reversible|variable)/.test(k)))issues.add('variable-lanes');
 if(t.junction==='roundabout'||t.junction==='circular')issues.add('complex-junction');
 if(t['busway']||t['busway:left']||t['busway:right']||t['busway:both']||t['cycleway:lanes']||t['cycleway:lanes:'+dir])issues.add('special-layout');
 const rawTurns=cells(t,'turn:lanes',dir,one,n,issues),rawChanges=cells(t,'change:lanes',dir,one,n,issues),rawDest=cells(t,'destination:lanes',dir,one,n,issues),acc=access(t,dir,one,n,mode,issues);
 const scalarChange=field(t,'change',dir,one)?.value;
 const lanes=Array.from({length:n},(_,i)=>{
  const a=turnCell(rawTurns?.[i]);if(!a)issues.add('turn-indication-unknown');
  if(a?.some(v=>v.startsWith('merge_')||v==='reverse'))issues.add('complex-turn');
  const cv=rawChanges?.[i]||scalarChange,change=own(changeMap,cv)?changeMap[cv]:[null,null];
  if(cv&&!own(changeMap,cv))issues.add('change-unknown');
  return {index:i+1,turns:a,access:acc[i],changeLeft:i===0?null:change[0],changeRight:i===n-1?null:change[1],destination:rawDest?.[i]||null};
 });
 const boundaries=lanes.slice(0,-1).map((a,i)=>{const b=lanes[i+1];return {leftLane:a.index,rightLane:b.index,leftToRight:a.changeRight,rightToLeft:b.changeLeft,bothProhibited:a.changeRight===false&&b.changeLeft===false}});
 return {lanes,count:n,direction:dir,boundaries,issues:[...issues]};
}
const noTurns=new Set(['no_left_turn','no_right_turn','no_straight_on','no_u_turn','no_entry','no_exit']);
const onlyTurns=new Set(['only_left_turn','only_right_turn','only_straight_on','only_u_turn']);
function restrictions(j,c,mode){
 const findings=[],issues=new Set();let prohibited=false;
 if(!modes.includes(mode))issues.add('vehicle-unknown');
 if(j.restrictionCoverage!=='complete')issues.add('restriction-coverage-incomplete');
 for(const r of Array.isArray(j.relations)?j.relations:[]){
  const t=r?.tags,m=r?.members;if(!t||!Array.isArray(m)||m.some(x=>!x||typeof x.role!=='string'||typeof x.type!=='string'||typeof x.ref!=='string')){issues.add('relation-invalid');continue}
  if(t.type==='connectivity'){issues.add('connectivity-unresolved');continue}
  if(t.type!=='restriction'&&!String(t.type).startsWith('restriction:')){issues.add('relation-invalid');continue}
  const from=m.filter(x=>x.role==='from'&&x.type==='w').map(x=>'w'+x.ref);
  if(!from.includes(c.approachWayId))continue;
  const to=m.filter(x=>x.role==='to'&&x.type==='w').map(x=>'w'+x.ref),via=m.filter(x=>x.role==='via');
  if(from.length!==1||to.length!==1||via.length!==1||via[0].type!=='n'||'n'+via[0].ref!==j.id){issues.add('relation-topology-unresolved');continue}
  if(Object.keys(t).some(k=>k.includes(':conditional'))){issues.add('restriction-conditional');continue}
  if(t.except!==undefined){const ex=String(t.except).split(';').map(x=>x.trim());if(ex.includes(mode)||ex.includes('motor_vehicle')||ex.includes('vehicle'))continue;if(ex.some(x=>!['bus','psv','bicycle','hgv','motorcar','motorcycle','moped','mofa','emergency','taxi'].includes(x))){issues.add('restriction-exception-unknown');continue}}
  const typeMode=t.type==='restriction'?null:t.type.slice(12);
  if(typeMode&&typeMode!==mode&&typeMode!=='motor_vehicle'&&typeMode!=='vehicle')continue;
  const value=t['restriction:'+mode]??t['restriction:motor_vehicle']??t['restriction:vehicle']??t.restriction;
  if(!value){if(typeMode||!Object.keys(t).some(k=>k.startsWith('restriction:')))issues.add('restriction-value-unknown');continue}
  if(!noTurns.has(value)&&!onlyTurns.has(value)){issues.add('restriction-value-unknown');continue}
  // Same-way relation is direction-ambiguous with this version of the extract.
  if(from[0]===to[0]){issues.add('restriction-same-way');continue}
  const blocks=noTurns.has(value)?to.includes(c.departureWayId):!to.includes(c.departureWayId);
  findings.push({id:r.id,value,blocks});if(blocks)prohibited=true;
 }
 return {prohibited,findings,issues:[...issues]};
}
function analyze(candidate,junction,{vehicle=null,jartic=[],sourceStatus=null}={}){
 const issues=new Set(),empty=reason=>({state:'unknown',reason,lanes:[],boundaries:[],compatible:[],recommended:[],issues:[reason],legalPermission:'unknown'});
 if(!Array.isArray(jartic)||!candidate||!junction||candidate.junctionId!==junction.id||junction.source!=='OSM'||junction.topologyVerified!==true||!Array.isArray(junction.arms))return empty('junction-unverified');
 if(sourceStatus&&(!sourceStatus.complete||sourceStatus.state!=='ready'))return empty('source-not-ready');
 const a=junction.arms.filter(x=>x.id===candidate.approachId&&x.wayId===candidate.approachWayId&&x.nodeId===junction.id&&x.connected===true),b=junction.arms.filter(x=>x.id===candidate.departureId&&x.wayId===candidate.departureWayId&&x.nodeId===junction.id&&x.connected===true&&['out','both'].includes(x.direction));
 if(a.length!==1||b.length!==1||a[0]===b[0])return empty('approach-unverified');
 const p=parseArm(a[0],vehicle),r=restrictions(junction,candidate,vehicle);p.issues.forEach(x=>issues.add(x));r.issues.forEach(x=>issues.add(x));
 if(!['left','right','through'].includes(candidate.maneuver))issues.add('maneuver-unknown');
 if(vehicle==='moped'&&candidate.maneuver==='right')issues.add('moped-right-turn-unresolved');
 // JARTIC raw records are never direction-matched or interpreted by proximity alone.
 if(jartic.length)issues.add('jartic-not-interpreted');
 const family=v=>v==='through'?'through':['left','slight_left','sharp_left'].includes(v)?'left':['right','slight_right','sharp_right'].includes(v)?'right':null;
 const compatible=p.lanes.filter(l=>l.turns?.some(v=>family(v)===candidate.maneuver)&&!['restricted','special-use'].includes(l.access)).map(l=>l.index);
 const unsafe=p.issues.some(x=>x!=='turn-indication-unknown')||issues.has('maneuver-unknown')||issues.has('moped-right-turn-unresolved')||r.prohibited||r.issues.some(x=>x!=='restriction-coverage-incomplete')||jartic.length>0;
 // Only map compatibility hints, never a lane command or assertion of legal access.
 const hints=unsafe?[]:compatible;
 return {...p,state:r.prohibited?'restricted':!p.count?'unknown':hints.length?'reference':'partial',issues:[...issues],compatible:hints,recommended:[],legalPermission:r.prohibited?'mapped-prohibition':'unknown',restrictions:r.findings,jarticState:jartic.length?'uninterpreted':'unknown'};
}
const api={oneWay,parseArm,restrictions,analyze};root.BNaviLaneRules=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
