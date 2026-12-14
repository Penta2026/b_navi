// Static, user-initiated regional fuel data only.
export const REGIONS={
 chugoku:{name:'中国',box:[33.2,130.35,36.1,134.8]},
 shikoku:{name:'四国',box:[32.5,131.8,34.75,134.95]},
 kyushu:{name:'九州・奄美',box:[27.0,128.0,34.6,132.35]},
 okinawa:{name:'沖縄',box:[24.0,122.0,28.05,131.3]},
 kansai:{name:'関西',box:[33.3,134.0,36.7,137.15]},
 chubu:{name:'中部',box:[34.3,136.15,38.85,140.2]},
 kanto:{name:'関東',box:[34.65,138.2,37.5,141.3]},
 tohoku:{name:'東北',box:[36.65,139.0,41.75,142.45]},
 hokkaido:{name:'北海道',box:[41.2,139.1,45.75,146.15]}
};

const BASE='https://raw.githubusercontent.com/Penta2026/b_navi/fuel-data/data/fuel/';
const LIMIT=8*1024*1024;
export function validateFuel(data,region,now=Date.now()){
 const box=REGIONS[region]?.box;
 if(!box||data?.version!==1||data.region!==region||data.source!=='OpenStreetMap'||data.license!=='ODbL-1.0'||typeof data.osmTimestamp!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(data.osmTimestamp)||!Number.isFinite(Date.parse(data.osmTimestamp))||Date.parse(data.osmTimestamp)>now+300000||!Array.isArray(data.stations)||!data.stations.length||data.stations.length>40000)throw Error('配信データの形式が不正です');
 const ids=new Set(),[s,w,n,e]=box;
 for(const v of data.stations){
  if(!v||typeof v.id!=='string'||!/^(node|way|relation)\/[1-9]\d*$/.test(v.id)||ids.has(v.id)||!Number.isFinite(v.lat)||!Number.isFinite(v.lon)||v.lat<s||v.lat>n||v.lon<w||v.lon>e||typeof v.name!=='string'||!v.name.trim()||v.name.length>200)throw Error('ガソスタデータが不正です');
  ids.add(v.id);
 }
 return {stations:data.stations,osmTimestamp:data.osmTimestamp};
}
export async function downloadFuel(region,{signal,onProgress=()=>{},fetcher=globalThis.fetch}={}){
 if(!Object.hasOwn(REGIONS,region))throw Error('地方が不正です');
 const r=await fetcher(BASE+region+'.json',{signal,cache:'no-store',credentials:'omit'});
 if(!r.ok)throw Error('ガソスタ配信 HTTP '+r.status);
 const total=Number(r.headers.get('content-length'))||0;
 if(total>LIMIT||!r.body)throw Error('配信容量または応答が不正です');
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{
  while(true){if(signal?.aborted)throw new DOMException('中断しました','AbortError');const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>LIMIT)throw Error('配信容量上限');chunks.push(value);onProgress(total?Math.min(.95,size/total):.5)}
 }finally{try{await reader.cancel()}catch{}}
 const payload=validateFuel(JSON.parse(await new Blob(chunks).text()),region);
 if(signal?.aborted)throw new DOMException('中断しました','AbortError');
 return payload;
}
