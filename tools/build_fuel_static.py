"""Build static B_Navi regional fuel JSON from an osmium tags-filter extract."""
import argparse, json, math
from pathlib import Path
from datetime import datetime, timezone
REGIONS={
'chugoku':[33.2,130.35,36.1,134.8],'shikoku':[32.5,131.8,34.75,134.95],
'kyushu':[27.0,128.0,34.6,132.35],'okinawa':[24.0,122.0,28.05,131.3],
'kansai':[33.3,134.0,36.7,137.15],'chubu':[34.3,136.15,38.85,140.2],
'kanto':[34.65,138.2,37.5,141.3],'tohoku':[36.65,139.0,41.75,142.45],
'hokkaido':[41.2,139.1,45.75,146.15]}
def union(boxes):
    if not boxes or any(b is None for b in boxes):return None
    return min(b[0] for b in boxes),min(b[1] for b in boxes),max(b[2] for b in boxes),max(b[3] for b in boxes)
def extract(src):
    import osmium
    bounds={};relations={};fuel={}
    class Scan(osmium.SimpleHandler):
        def mark(self,kind,obj):
            if obj.tags.get('amenity')=='fuel':
                fuel[(kind,obj.id)]=(obj.tags.get('name') or obj.tags.get('brand') or obj.tags.get('operator') or 'ガソリンスタンド').strip()[:100] or 'ガソリンスタンド'
        def node(self,n):
            self.mark('n',n)
            if n.location.valid():bounds[('n',n.id)]=(n.location.lat,n.location.lon,n.location.lat,n.location.lon)
        def way(self,w):
            self.mark('w',w)
            bounds[('w',w.id)]=union([bounds.get(('n',n.ref)) for n in w.nodes])
        def relation(self,r):
            self.mark('r',r)
            relations[('r',r.id)]=[(m.type,m.ref) for m in r.members]
    Scan().apply_file(str(src))
    def bbox(key,trail=frozenset()):
        if key in bounds:return bounds[key]
        if key in trail or len(trail)>32 or key not in relations:return None
        b=union([bbox(k,trail|{key}) for k in relations[key]])
        bounds[key]=b
        return b
    rows=[];missing=[]
    for key,name in sorted(fuel.items()):
        b=bbox(key)
        if b is None:missing.append(key);continue
        lat,lon=round((b[0]+b[2])/2,7),round((b[1]+b[3])/2,7)
        rows.append(dict(id={'n':'node','w':'way','r':'relation'}[key[0]]+'/'+str(key[1]),lat=lat,lon=lon,name=name))
    if not rows or len(missing)>max(3,len(fuel)*.005):raise ValueError('Too many missing geometries: '+str(len(missing)))
    print('Fuel objects:',len(fuel),'unresolved geometries:',len(missing))
    return rows
def source_age(stamp,*,allow_old=False):
    at=datetime.strptime(stamp,'%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
    age=(datetime.now(timezone.utc)-at).total_seconds()
    if age < -300 or (age>14*86400 and not allow_old):raise ValueError('Invalid source freshness')
    return age
def write_regions(rows,stamp,out,source_note='Geofabrik Japan PBF',*,allow_old=False):
    source_age(stamp,allow_old=allow_old)
    out.mkdir(parents=True,exist_ok=False)
    for region,(s,w,n,e) in REGIONS.items():
        stations=[r for r in rows if s<=r['lat']<=n and w<=r['lon']<=e]
        if not 1<=len(stations)<=40000:raise ValueError('Invalid count '+region)
        data=dict(version=1,region=region,source='OpenStreetMap',license='ODbL-1.0',attribution='© OpenStreetMap contributors',osmTimestamp=stamp,stations=stations)
        raw=json.dumps(data,ensure_ascii=False,separators=(',',':'))
        if len(raw.encode())>8*1024*1024:raise ValueError('Oversize '+region)
        (out/(region+'.json')).write_text(raw,encoding='utf-8')
        print(region,len(stations),len(raw.encode()))
    (out/'README.md').write_text('Data: © OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright\\nSource: '+source_note+'. Regional bounding boxes overlap; counts are not administrative totals. Derived database: ODbL 1.0.\\n'.replace('\\n','\n'),encoding='utf-8')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('input',type=Path);p.add_argument('output',type=Path);p.add_argument('--data-at',required=True);a=p.parse_args()
    write_regions(extract(a.input),a.data_at,a.output)
