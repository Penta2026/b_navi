/* Session-only comparison of DIG routes with identical non-style conditions. */
(function(root){'use strict';
const styles=['smart','adventure','luxury'];
const colors={smart:'#2585ba',adventure:'#d48a26',luxury:'#9661c1'};
const labels={smart:'SMART — 快走',adventure:'ADVENTURE — 探検',luxury:'LUXURY — 景観'};
function key(stops,vehicle,preferences){return JSON.stringify([stops,Number(vehicle),preferences])}
function create(){let context=null;const records=new Map(),shown=new Set();let enabled=false;
 function reset(){context=null;records.clear();shown.clear();enabled=false}
 function sync(k){if(context!==k){reset();context=k}}
 function put(k,style,result,index=0){sync(k);if(!styles.includes(style)||!result?.candidates?.[index])return false;records.set(style,{result,index});shown.add(style);return true}
 function select(k,style,index){if(k!==context)return false;const r=records.get(style);if(!r?.result.candidates[index])return false;r.index=index;return true}
 function rows(k){return k===context?styles.filter(s=>records.has(s)).map(style=>{const r=records.get(style),c=r.result.candidates[r.index];return {style,label:labels[style],color:colors[style],index:r.index,result:r.result,candidate:c,visible:shown.has(style)}}):[]}
 function visible(style,on){if(records.has(style)){if(on)shown.add(style);else shown.delete(style)}}
 function paths(k){if(!enabled)return [];const out=[],bridges=new Set();for(const r of rows(k))if(r.visible){const sections=r.candidate.sections||[{type:'road',points:r.candidate.track.points}];for(const s of sections){if(s.type==='bridge'){const direct=JSON.stringify(s.points),reverse=JSON.stringify(s.points.slice().reverse());const id=direct<reverse?direct:reverse;if(bridges.has(id))continue;bridges.add(id);out.push({...s});}else out.push({...s,type:'road',color:colors[r.style],width:5});}}return out}
 return {reset,sync,put,select,rows,visible,paths,isEnabled:()=>enabled,setEnabled:v=>{enabled=!!v}};
}
const api={key,create,styles,colors,labels};root.BNaviDigCompare=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
