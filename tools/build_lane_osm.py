#!/usr/bin/env python3
"""Build OSM lane topology tiles from a dated OSM PBF/XML extract.
Requires pyosmium (pip install osmium). Run on a build machine, not the phone.
Use extracts with complete ways and a buffer at the boundary. Missing tiles are
unknown, never a statement that an area has no junctions or restrictions.
"""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re

ROAD = {'trunk','primary','secondary','tertiary','unclassified','residential','living_street','service'}
ATTRIBUTION = '© OpenStreetMap contributors (ODbL 1.0); extract: Geofabrik where applicable'
def tile_key(point):
    return f'{math.floor((point[0]+90)*20+1e-9)}_{math.floor((point[1]+180)*20+1e-9)}'
def distance(a,b):
    return math.hypot((b[0]-a[0])*111195,(b[1]-a[1])*111320*math.cos(math.radians(a[0])))
def road(tags):
    return tags.get('highway') in ROAD and tags.get('area')!='yes'
def one_way(tags):
    v=tags.get('oneway')
    if v in ('yes','1','true'): return 1
    if v=='-1': return -1
    if v in ('no','0','false'): return 0
    if v is None: return 1 if tags.get('junction') in ('roundabout','circular') else 0
    return None
def grade(tags):
    v=tags.get('layer','0')
    if not re.fullmatch(r'-?\d{1,2}',v): return None
    return int(v)
def count(tags,travel,one):
    raw=tags.get('lanes:'+travel)
    if raw is None and one in (-1,1): raw=tags.get('lanes')
    return int(raw) if raw and re.fullmatch(r'[1-9]|1[0-9]|20',raw) else None
def arm(way_id,node_id,index,step,pts,tags):
    one=one_way(tags);g=grade(tags)
    if one is None or g is None: return None
    incoming='forward' if step==-1 else 'backward'
    direction='both' if one==0 else ('in' if (one==1)==(step==-1) else 'out')
    travel=incoming if direction!='out' else ('backward' if incoming=='forward' else 'forward')
    path=[pts[index]];length=0;i=index+step
    while 0<=i<len(pts) and len(path)<256:
        length+=distance(path[-1],pts[i]);path.append(pts[i]);i+=step
        if length>=35: break
    if length<12: return None
    # Keep raw tags, including conditions, for 16.4; do not infer permission.
    lane=tags.get('turn:lanes:'+travel) or (tags.get('turn:lanes') if one in (-1,1) else None)
    result={'id':f'w{way_id}:{index}:{step}', 'nodeId':f'n{node_id}', 'wayId':f'w{way_id}',
            'connected':True,'highway':tags['highway'],'direction':direction,'travelDirection':travel,
            'grade':g,'points':path,'tags':tags,'hasLaneData':bool(lane) and direction!='out'}
    n=count(tags,travel,one)
    if n is not None and direction!='out':result['lanes']=n
    return result
def build(input_path,output,version,data_at,location_index='flex_mem',benchmark=None):
    import osmium
    if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}',version):raise ValueError('Invalid version')
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z',data_at):raise ValueError('Use UTC source timestamp')
    datetime.strptime(data_at,'%Y-%m-%dT%H:%M:%SZ')
    # First pass: count road incidence, not coordinate intersections.
    degree=Counter();signals=set()
    class Count(osmium.SimpleHandler):
        def node(self,n):
            if n.tags.get('highway')=='traffic_signals':signals.add(n.id)
        def way(self,w):
            if not road(dict(w.tags)):return
            ids=[n.ref for n in w.nodes]
            for i,n in enumerate(ids):
                degree[n]+=(i>0)+(i<len(ids)-1)
    Count().apply_file(str(input_path))
    candidates={n for n,d in degree.items() if d>=3}
    del degree
    arms=defaultdict(list);bad=set();restrictions=defaultdict(list)
    class Collect(osmium.SimpleHandler):
        def way(self,w):
            tags=dict(w.tags)
            if not road(tags):return
            refs=list(w.nodes);ids=[n.ref for n in refs]
            if not any(n in candidates for n in ids):return
            if not all(n.location.valid() for n in refs):
                bad.update(n for n in ids if n in candidates);return
            pts=[[n.location.lat,n.location.lon] for n in refs]
            for i,n in enumerate(ids):
                if n not in candidates:continue
                for step in (-1,1):
                    if not 0<=i+step<len(ids):continue
                    a=arm(w.id,n,i,step,pts,tags)
                    if a is None:bad.add(n)
                    else:arms[n].append(a)
        def relation(self,r):
            tags=dict(r.tags)
            if tags.get('type') not in ('restriction','connectivity') and not tags.get('type','').startswith('restriction:'):return
            members=[{'type':m.type,'ref':str(m.ref),'role':m.role} for m in r.members]
            for m in r.members:
                if m.type=='n' and m.role=='via' and m.ref in candidates:
                    restrictions[m.ref].append({'id':f'r{r.id}','tags':tags,'members':members})
    Collect().apply_file(str(input_path),locations=True,idx=location_index)
    tiles=defaultdict(list)
    for n in sorted(candidates):
        a=arms[n]
        if n in bad or not 3<=len(a)<=32 or len({x['grade'] for x in a})!=1:continue
        point=a[0]['points'][0]
        if any(distance(point,x['points'][0])>0.5 for x in a):continue
        record={'id':f'n{n}','point':point,'source':'OSM','topologyVerified':True,'signal':n in signals,
                'grade':a[0]['grade'],'arms':a,'relations':restrictions[n],
                'restrictionCoverage':'partial'}
        tiles[tile_key(point)].append(record)
    if benchmark is not None:
        benchmark(tiles,version,data_at)
        return
    out=Path(output)/'osm';folder=out/version
    if folder.exists() or (out/'manifest.json').exists():raise ValueError('Use a new output folder; do not overwrite published versions')
    folder.mkdir(parents=True)
    def write(path,obj):
        raw=json.dumps(obj,ensure_ascii=False,separators=(',',':'))
        if len(raw.encode('utf-8'))>4*1024*1024:raise ValueError(f'Tile too large: {path}')
        path.write_text(raw,encoding='utf-8')
    for k,rows in sorted(tiles.items()):
        write(folder/(k+'.json'),{'schema':1,'source':'osm','version':version,'dataAt':data_at,'key':k,'records':rows})
    write(out/'manifest.json',{'schema':1,'source':'osm','version':version,'dataAt':data_at,'attribution':ATTRIBUTION,
                              'tiles':sorted(tiles),'coverage':'listed tiles only; unlisted unknown'})
    print(f'OSM: {sum(map(len,tiles.values()))} junctions, {len(tiles)} tiles; skipped {len(bad)} incomplete junctions')
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('input',type=Path);p.add_argument('output',type=Path)
    p.add_argument('--version',required=True);p.add_argument('--data-at',required=True,help='Actual extract timestamp UTC YYYY-MM-DDTHH:MM:SSZ')
    p.add_argument('--location-index',default='flex_mem',help='pyosmium index specification; use sparse_file_array,/path/to/new-index for disk-backed coordinates')
    a=p.parse_args();build(a.input,a.output,a.version,a.data_at,a.location_index)
