/* Versioned, same-origin fuel snapshot. One load per app session. */
import {REGIONS,validateFuel} from './fuel-static.mjs?v=20261214-static-v1';
export const SNAPSHOT='20261114';
export const DATA_AT='2026-11-14T21:20:41Z';
export const PATHS=Object.keys(REGIONS).map(r=>'./data/fuel/'+SNAPSHOT+'/'+r+'.json');
export async function loadBundledFuel({fetcher=globalThis.fetch}={}){
 const records=await Promise.all(Object.keys(REGIONS).map(async region=>{
  const url=new URL('./data/fuel/'+SNAPSHOT+'/'+region+'.json',import.meta.url);
  const r=await fetcher(url,{cache:'force-cache',credentials:'same-origin',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('Fuel snapshot '+region+' HTTP '+r.status);
  const text=await r.text();
  if(new TextEncoder().encode(text).length>8*1024*1024)throw Error('Fuel snapshot too large');
  const data=JSON.parse(text);
  if(data.osmTimestamp!==DATA_AT)throw Error('Unexpected fuel snapshot version');
  return validateFuel(data,region);
 }));
 const seen=new Map();
 for(const record of records)for(const s of record.stations){
  const prior=seen.get(s.id);
  if(prior&&(prior.lat!==s.lat||prior.lon!==s.lon||prior.name!==s.name))throw Error('Conflicting fuel ID '+s.id);
  seen.set(s.id,s);
 }
 return {records,uniqueCount:seen.size,dataAt:DATA_AT};
}
