"""Stage 2: check stage-1 approach candidates against original OSM topology.
Research only: does not determine legal turns, route matching or lane guidance.
"""
import argparse,csv,gzip,json,math,tempfile,time
from collections import Counter,defaultdict
from pathlib import Path
import osmium
from audit_exclusive_turn_lanes import ROAD,REGIONS,classify

ACCESS={'access','vehicle','motor_vehicle','motorcycle','moped','mofa'}
ALLOWED={'yes','permissive','designated'}
MAX_REFS=256

def travel(tags,direction):
    if tags.get('highway') not in ROAD or tags.get('area')=='yes':return False
    if tags.get('junction') in ('roundabout','circular'):return False
    one=tags.get('oneway')
    if one in ('yes','1','true') and direction!='forward':return False
    if one=='-1' and direction!='backward':return False
    if one not in (None,'yes','1','true','-1','no','0','false'):return False
    if one is None and tags.get('highway') in ('motorway','motorway_link'):return False
    for k,v in tags.items():
        parts=k.split(':')
        if parts[0] in ACCESS and v not in ALLOWED:return False
        if 'conditional' in parts and (parts[0] in ACCESS|{'oneway','lanes','turn'}):return False
        if parts[0]=='oneway' and k!='oneway':return False
    return True

def grade(tags):
    try:
        v=int(tags.get('layer','0'))
        return v if -10<=v<=10 else None
    except (TypeError,ValueError):return None

def xy(a,b):
    return ((b[1]-a[1])*111320*math.cos(math.radians(a[0])),(b[0]-a[0])*111195)

def tangent(refs,points,limit=25):
    """Local tangent away from endpoint, by polyline arc distance."""
    if not refs or refs[0] not in points:return None
    a=points[refs[0]];prev=a;total=0;end=a;path=[a]
    for id in refs[1:]:
        if id not in points:return None
        p=points[id];dx,dy=xy(prev,p);d=math.hypot(dx,dy)
        if d<0.01:continue
        if total+d>=limit:
            t=(limit-total)/d
            end=(prev[0]+t*(p[0]-prev[0]),prev[1]+t*(p[1]-prev[1]))
            path.append(end);total=limit;break
        total+=d;prev=p;end=p;path.append(p)
    dx,dy=xy(a,end)
    if total<12 or math.hypot(dx,dy)<10:return None
    return math.degrees(math.atan2(dx,dy))%360,path,total

def signed_turn(incoming,outgoing):
    return (outgoing-incoming+180)%360-180

def read_candidates(folder,region,meta):
    result={}
    with gzip.open(folder/(region+'-turn-lanes.jsonl.gz'),'rt',encoding='utf-8') as f:
        for line in f:
            row=json.loads(line)
            for c in row['direction_candidates']:
                k=(row['way'],c['direction'])
                if k in result:raise ValueError('Duplicate approach in '+region)
                result[k]=(row,c)
    if len(result)!=meta['counts']['direction_resolved_approaches']:raise ValueError('Stage 1 count mismatch: '+region)
    return result

def inspect(src,candidates,progress=True):
    target_ids={k[0] for k in candidates}
    endpoints={row['nodes'][-1 if d=='forward' else 0] for (_,d),(row,c) in candidates.items() if len(row['nodes'])>=2}
    ways={};branches=defaultdict(list);needed=set(endpoints);points={};seen=0;start=time.monotonic()
    def tick(label,n):
        if progress and n%500000==0:print(f'  {label}: {n:,} ({time.monotonic()-start:.0f}s)',flush=True)
    class Ways(osmium.SimpleHandler):
        def way(self,w):
            nonlocal seen
            seen+=1;tick('ways scanned',seen)
            tags=dict(w.tags)
            if w.id not in target_ids and tags.get('highway') not in ROAD:return
            refs=[n.ref for n in w.nodes]
            if w.id in target_ids:
                ways[w.id]=(tags,refs)
                needed.update(refs[:MAX_REFS]);needed.update(refs[-MAX_REFS:])
            if tags.get('highway') not in ROAD or tags.get('area')=='yes':return
            for i,n in enumerate(refs):
                if n not in endpoints:continue
                for step in (-1,1):
                    if not 0<=i+step<len(refs):continue
                    path=refs[i:i+MAX_REFS] if step==1 else refs[max(0,i-MAX_REFS+1):i+1][::-1]
                    branches[n].append((w.id,tags,'forward' if step==1 else 'backward',path))
                    needed.update(path)
    if progress:print('  Pass 1/2: road connections',flush=True)
    Ways().apply_file(str(src))
    seen=0
    class Nodes(osmium.SimpleHandler):
        def node(self,n):
            nonlocal seen
            seen+=1;tick('nodes scanned',seen)
            if n.id in needed and n.location.valid():points[n.id]=(n.location.lat,n.location.lon)
    if progress:print(f'  Pass 2/2: {len(needed):,} required node coordinates',flush=True)
    Nodes().apply_file(str(src))
    result={}
    for k,(row,c) in candidates.items():
        id,d=k
        def reject(reason):result[k]={'way':id,'direction':d,'reason':reason}
        if id not in ways:reject('way_missing');continue
        tags,refs=ways[id]
        if refs!=row['nodes'] or len(refs)<2 or len(refs)!=len(set(refs)):reject('changed_or_loop_way');continue
        current=classify({'id':id,'nodes':refs,'tags':tags})
        if not current or c not in current['direction_candidates']:reject('changed_or_ambiguous_tags');continue
        if not travel(tags,d):reject('access_or_oneway_uncertain');continue
        pattern=current['patterns'][c['tag']]
        # Exclude single-lane or all-same-turn approaches. A separate lane choice
        # is required; do not infer a physical turn pocket from a single arrow.
        if pattern['lane_count']<2 or c['left']==pattern['lane_count'] or c['right']==pattern['lane_count']:
            reject('no_separate_lane_choice');continue
        g=grade(tags)
        if g is None:reject('unknown_grade');continue
        rev=refs[-MAX_REFS:][::-1] if d=='forward' else refs[:MAX_REFS]
        node=rev[0];t=tangent(rev,points)
        if t is None:reject('approach_geometry_missing_or_short');continue
        incoming=(t[0]+180)%360
        if len({(w,tuple(p[:2])) for w,_,_,p in branches[node]})<3:
            reject('endpoint_not_junction');continue
        matched={'left':[],'right':[]}
        for wid,btag,bd,path in branches[node]:
            if wid==id or not travel(btag,bd) or grade(btag)!=g:continue
            bt=tangent(path,points)
            if bt is None:continue
            angle=signed_turn(incoming,bt[0])
            side='right' if 30<=angle<=150 else 'left' if -150<=angle<=-30 else None
            if side:matched[side].append({'way':wid,'direction':bd,'angle':round(angle,1),'nextNode':path[1]})
        if (c['left'] and not matched['left']) or (c['right'] and not matched['right']):
            reject('no_matching_outgoing_branch');continue
        result[k]={'way':id,'direction':d,'node':node,'point':list(points[node]),'incomingBearing':round(incoming,1)%360,
                   'left':c['left'],'right':c['right'],'approachPath':[list(x) for x in reversed(t[1])],
                   'approachNodeIds':list(reversed(rev)),'matchingBranches':{s:sorted(v,key=lambda x:(x['way'],x['nextNode'])) for s,v in matched.items() if c[s]},
                   'reason':'accepted'}
    return result

def counts(rows):
    c=Counter(r['reason'] for r in rows)
    accepted=[r for r in rows if r['reason']=='accepted']
    return {'total':sum(c.values()),'accepted_approaches':len(accepted),
            'accepted_unique_nodes':len({r['node'] for r in accepted}),
            'left':sum(bool(r['left']) for r in accepted),'right':sum(bool(r['right']) for r in accepted),
            'both_same_direction':sum(bool(r['left'] and r['right']) for r in accepted),
            'reasons':dict(sorted(c.items()))}

def write_rows(path,rows):
    with gzip.open(path,'wt',encoding='utf-8') as f:
        for r in rows:f.write(json.dumps(r,ensure_ascii=False,separators=(',',':'))+'\n')

def run(stage1,pbf,dst):
    meta=json.loads((stage1/'summary.json').read_text(encoding='utf-8'))
    regions=meta['regions'];conflicting=set(meta['conflicting_way_ids_excluded_from_national_counts'])
    if not set(REGIONS)<=set(regions) or set(regions)-set(REGIONS)-{'okinawa'}:raise ValueError('Stage 1 regional folders required')
    if dst.exists():raise FileExistsError(dst)
    # Reject changed source snapshots before doing expensive work.
    inputs={}
    for region,r in regions.items():
        path=pbf/(region+'-latest.osm.pbf')
        if not path.is_file():raise FileNotFoundError(path)
        with osmium.io.Reader(str(path)) as reader:stamp=reader.header().get('osmosis_replication_timestamp')
        if not stamp or stamp!=r['osmTimestamp']:raise ValueError('PBF timestamp mismatch: '+region)
        inputs[region]=path
    dst.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='lane-stage2-',dir=dst.parent) as tmp:
        stage=Path(tmp)/'report';stage.mkdir()
        allrows={};conflicts=set();reports={}
        for i,(region,path) in enumerate(inputs.items(),1):
            print(f'[{i}/{len(inputs)}] {region}',flush=True)
            candidates=read_candidates(stage1,region,regions[region])
            rows=inspect(path,candidates)
            reports[region]=counts(list(rows.values()))
            write_rows(stage/(region+'-results.jsonl.gz'),[v for _,v in sorted(rows.items())])
            for k,v in rows.items():
                if k[0] in conflicting:continue
                if k in allrows and allrows[k]!=v:conflicts.add(k)
                else:allrows[k]=v
            print(json.dumps(reports[region]),flush=True)
        expected=meta['national_unique_counts']['direction_resolved_approaches']
        if len(allrows)!=expected:raise ValueError(f'National approach count mismatch {len(allrows)} != {expected}')
        merged=[dict(way=k[0],direction=k[1],reason='cross_region_conflict') if k in conflicts else v for k,v in sorted(allrows.items())]
        accepted=[r for r in merged if r['reason']=='accepted']
        write_rows(stage/'national-accepted.jsonl.gz',accepted)
        write_rows(stage/'national-results.jsonl.gz',merged)
        result={'purpose':'stage 2 topology research, not validated guidance','attribution':'© OpenStreetMap contributors, ODbL 1.0',
                'source_timestamps':{r:v['osmTimestamp'] for r,v in regions.items()},'national':counts(merged),'regions':reports,
                'accepted_gzip_bytes':(stage/'national-accepted.jsonl.gz').stat().st_size,
                'note':'Exact shared endpoint, local geometry and branch side verified against same-dated PBF. Access screening is conservative but does not establish legal turn permissions, route match, physical lane width or current traffic conditions. Counts are OSM nodes and directional ways, not physical junctions. Cross-region differences excluded.'}
        (stage/'summary.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        if dst.exists():raise FileExistsError(dst)
        stage.rename(dst)
    print('National:',json.dumps(result['national']),flush=True)
    print('Done:',dst.resolve(),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('stage1',type=Path);p.add_argument('pbf',type=Path);p.add_argument('output',type=Path)
    a=p.parse_args();run(a.stage1,a.pbf,a.output)
