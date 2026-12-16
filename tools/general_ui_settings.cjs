// Execute the actual app.js route-setting block (not a hand-written approximation).
const fs=require('node:fs'),path=require('node:path'),tuner=require('../route-tuning.js');
function uiGeneralSettings(raw=null,custom=false,vehicle=2){
 const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 const start=app.indexOf(' const wantsOptions=preferencesActive();',app.indexOf('async function calculate(){'));
 const stop=app.indexOf(' persist();',start);
 if(start<0||stop<0)throw Error('UI route setting block not found');
 const state={activeRoutingVehicle:vehicle,activeRoutingMode:1};
 const fn=new Function('state','preferencesActive','currentPreferences','usePublicBrouter','customEnabled','tuningNow','BNaviRouteTuning','biwakoBridgeSelected',app.slice(start,stop)+'\nreturn state.activeRouteTuning;');
 return fn(state,()=>!custom,()=>tuner.normalizePreferences(raw),()=>true,custom,()=>tuner.normalize(null,vehicle),tuner,false);
}
module.exports={uiGeneralSettings};
