/* Phase 3 option/profile matrix. Run: node tools/probe_regional_profile_matrix.cjs
 * No HTTP requests. Text transformation checks, not a BRouter parser or route test.
 */
const fs=require('node:fs'),path=require('node:path');
const t=require('../route-tuning.js'),c=require('../public-brouter-client.js'),p=require('../regional-route-plan.js');
const specs=[];
for(const [v,stem] of ['50','125','big'].entries()){
 for(const [mode,style] of ['beginner','general','explore',...(v===2?['fasttravel_priority']:[])].entries())specs.push({v,mode,style,j:'guide',name:'bn_'+stem+'_'+style});
 for(const style of ['smart','adventure','luxury'])specs.push({v,mode:1,style,j:'dig',name:'bn_'+stem+'_dig_'+style});
}
const gates=['switch access=no|private 10000','switch motorcycle=no|private 10000','switch toll=yes 10000','switch motorroad=yes 10000','switch route=ferry 10000','assign considerTurnRestrictions = true','switch oneway=-1 10000 0'];
const results=[];
for(const x of specs){
 const base=fs.readFileSync(path.join(__dirname,'../profiles',x.name+'.brf'),'utf8');
 const errors={};let n=0,ok=0,identity=0,tune=0,road=0,tunnel=0;
 const error=(label,e)=>{const msg=label+e.message;errors[msg]=(errors[msg]||0)+1;};
 for(const view of t.PREFERENCE_CHOICES.view)
 for(const ride of t.PREFERENCE_CHOICES.ride)
 for(const cruiseWidth of ride==='cruise'?t.PREFERENCE_CHOICES.cruiseWidth:['standard'])
 for(let mask=0;mask<8;mask++)
 for(const terrain of x.j==='dig'?['auto','mountain','coast','river']:['auto']){
  n++;
  try{
   const prefs={view,ride,cruiseWidth,backroad:!!(mask&1),coast:!!(mask&2),signalUltra:!!(mask&4),terrain};
   if(p.profileFor(x.v,x.j,x.style)!==x.name||(x.j==='dig'?c.digProfileName(x.v,x.style):c.profileName(x.v,x.mode))!==x.name)throw Error('profile mismatch');
   identity++;
   const b=x.j==='dig'?t.tuneDigPreferences(base,prefs,x.v,x.style):t.tuneProfile(base,{preferences:prefs},x.v,x.mode);
   tune++;
   if(x.mode!==3)for(const gate of gates)if(!b.includes(gate))throw Error('missing '+gate);
   let pass=true;
   try{c.longGeneralProfile(b);road++}catch(e){error('road: ',e);pass=false}
   if(x.v>0)try{c.longGeneralProfile(c.kanmon125Profile(b));tunnel++}catch(e){error('tunnel: ',e);pass=false}
   if(pass)ok++;
  }catch(e){error('',e)}
 }
 results.push({name:x.name,n,ok,identity,tune,road,tunnel:x.v===0?null:tunnel,errors});
}
const total=results.reduce((s,r)=>s+r.n,0),passed=results.reduce((s,r)=>s+r.ok,0);
console.log(JSON.stringify({scope:'text-only matrix; not real route calculation',total,passed,failed:total-passed,results},null,2));
if(total!==passed)process.exitCode=1;
