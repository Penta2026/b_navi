"""Monthly fuel-only snapshot: bounded sequential queries, no full PBF."""
import argparse,json,math,time
from datetime import datetime,timezone
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.parse import urlencode
from urllib.error import HTTPError,URLError
from build_fuel_static import REGIONS,write_regions
API='https://overpass-api.de/api/interpreter'
LIMIT=10*1024*1024
MAX_REQUESTS=85
def boxes():
    s=min(b[0] for b in REGIONS.values());w=min(b[1] for b in REGIONS.values())
    n=max(b[2] for b in REGIONS.values());e=max(b[3] for b in REGIONS.values())
    result=[]
    for y in range(math.floor(s/2)*2,math.ceil(n/2)*2,2):
        for x in range(math.floor(w/2)*2,math.ceil(e/2)*2,2):
            b=(max(s,y),max(w,x),min(n,y+2),min(e,x+2))
            if any(b[0]<r[2] and b[2]>r[0] and b[1]<r[3] and b[3]>r[1] for r in REGIONS.values()):result.append(b)
    return result
def query(box):
    return '[out:json][timeout:25][maxsize:67108864];nwr["amenity"="fuel"]('+','.join(map(str,box))+');out center;'
def parse(data):
    if not isinstance(data,dict) or 'remark' in data or not isinstance(data.get('elements'),list):raise ValueError('Incomplete or malformed response')
    stamp=data.get('osm3s',{}).get('timestamp_osm_base')
    at=datetime.strptime(stamp,'%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
    if not -300<=(datetime.now(timezone.utc)-at).total_seconds()<=14*86400:raise ValueError('Invalid OSM timestamp')
    rows=[]
    for e in data['elements']:
        tags=e.get('tags',{})
        if tags.get('amenity')!='fuel' or e.get('type') not in ('node','way','relation') or type(e.get('id')) is not int or e['id']<=0:raise ValueError('Unexpected element')
        p=e if e['type']=='node' else e.get('center',{})
        lat,lon=p.get('lat'),p.get('lon')
        if not all(type(v) in (int,float) and math.isfinite(v) for v in (lat,lon)) or not -90<=lat<=90 or not -180<=lon<=180:raise ValueError('Invalid fuel coordinates')
        name=(tags.get('name') or tags.get('brand') or tags.get('operator') or 'ガソリンスタンド').strip()[:100] or 'ガソリンスタンド'
        rows.append(dict(id=e['type']+'/'+str(e['id']),lat=lat,lon=lon,name=name))
    return stamp,rows
def collect(out,opener=urlopen,sleep=time.sleep):
    parts=boxes();print('Fuel-only tiles:',len(parts),flush=True)
    if len(parts)>MAX_REQUESTS:raise ValueError('Request budget exceeded')
    received=0;requests=0;stamps=[];rows={};started=time.monotonic()
    for i,b in enumerate(parts):
        for attempt in range(2):
            if requests>=MAX_REQUESTS or time.monotonic()-started>1200:raise RuntimeError('Monthly request budget exhausted')
            if requests:sleep(4 if attempt==0 else 45)
            requests+=1
            req=Request(API,data=urlencode({'data':query(b)}).encode(),headers={'User-Agent':'B_Navi-fuel-monthly/1.0 (+https://github.com/Penta2026/b_navi)','Accept':'application/json'})
            try:
                with opener(req,timeout=50) as r:raw=r.read(LIMIT-received+1)
                received+=len(raw)
                if received>LIMIT:raise RuntimeError('Monthly response byte budget exceeded')
                stamp,records=parse(json.loads(raw))
                break
            except HTTPError as e:
                print('HTTP',e.code,'tile',i+1,flush=True)
                if e.code not in (502,503,504) or attempt:raise
            except (URLError,TimeoutError) as e:
                print('Transport error',type(e).__name__,'tile',i+1,flush=True)
                if attempt:raise
        stamps.append(stamp)
        for row in records:
            if row['id'] in rows and rows[row['id']]!=row:raise ValueError('Conflicting OSM object '+row['id'])
            rows[row['id']]=row
        print(f'{i+1}/{len(parts)} tiles; {len(records)} objects; {received} bytes received',flush=True)
    if not stamps or not rows:raise ValueError('Empty nationwide dataset')
    if (datetime.fromisoformat(max(stamps).replace('Z','+00:00'))-datetime.fromisoformat(min(stamps).replace('Z','+00:00'))).total_seconds()>86400:raise ValueError('Source timestamp spread exceeds one day')
    write_regions(sorted(rows.values(),key=lambda r:r['id']),min(stamps),out,source_note='Overpass API fuel-only monthly tiled queries; source timestamps '+min(stamps)+' to '+max(stamps))
    print('Fuel objects:',len(rows),'requests:',requests,'response bytes:',received,flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('output',type=Path);a=p.parse_args();collect(a.output)
