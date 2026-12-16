// Extract and execute the actual ordinary DIG preview callback from app.js.
const fs=require('node:fs'),path=require('node:path');
function uiQuery(options,net,client,access,small,big){
 const a=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
 const start=a.indexOf('query:async(p,v,style,kind,alternative)=>{BNaviDigAccess.check(p,v,');
 const stop=a.indexOf('return r}});',start);
 if(start<0||stop<0)throw Error('DIG preview callback missing');
 const expression=a.slice(start+'query:'.length,stop+'return r}'.length);
 return new Function('options','fetch','BNaviPublicBrouter','BNaviDigAccess','BNaviShimanamiWebRouter','BNaviShimanamiBigRouter','return ('+expression+')')(options,net,client,access,small,big);
}
module.exports={uiQuery};
