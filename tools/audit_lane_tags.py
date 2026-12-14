"""Read-only OSM lane tag inventory; no navigation data or network requests."""
import argparse,csv,gzip,json,tempfile
from collections import Counter,defaultdict
from pathlib import Path
import osmium

REGIONS=('hokkaido','tohoku','kanto','chubu','kansai','chugoku','shikoku','kyushu')
OLD_ROADS={'trunk','primary','secondary','tertiary','unclassified','residential','living_street','service'}
ROAD=OLD_ROADS|{'motorway','motorway_link','trunk_link','primary_link','secondary_link','tertiary_link','road'}
CATS=('lanes','turn_lanes','turn_directional','turn_plain','change_lanes','destination_lanes','other_lane_tags','signals','restriction','connectivity','turn_touching_junction','turn_touching_old_road_junction')
def family(k,p):
    return k==p or k.startswith(p+':')
def relevant(k):
    return family(k,'lanes') or ':lanes' in k.split(':',1)[-1] or 'lanes' in k.split(':')
def classify(tags):
    keys=[k for k in tags if relevant(k)]
    c=set()
    for k in keys:
        if family(k,'lanes'):c.add('lanes')
        elif family(k,'turn:lanes'):
            c.add('turn_lanes')
            if k in ('turn:lanes:forward','turn:lanes:backward') and tags[k].strip():c.add('turn_directional')
            if k=='turn:lanes' and tags[k].strip():c.add('turn_plain')
        elif family(k,'change:lanes'):c.add('change_lanes')
        elif family(k,'destination:lanes') or (k.startswith('destination:') and 'lanes' in k.split(':')):c.add('destination_lanes')
        else:c.add('other_lane_tags')
    return c,keys
def inputs(path):
    if path.is_file():return [(path.stem,path)]
    if not path.is_dir():raise FileNotFoundError(path)
    found=[(r,path/(r+'-latest.osm.pbf')) for r in REGIONS]
    missing=[p.name for _,p in found if not p.is_file()]
    if missing:raise ValueError('Missing PBF: '+', '.join(missing))
    extra=path/'okinawa-latest.osm.pbf'
    if extra.is_file():found.append(('okinawa',extra))
    return found
def inventory(src,output,global_ids):
    counts=Counter();key_counts=Counter();turn_classes=Counter();targets=set()
    with osmium.io.Reader(str(src)) as reader:
        stamp=reader.header().get('osmosis_replication_timestamp') or None
    print('Source timestamp:',stamp,flush=True)
    def add(c,kind,id):
        counts[c]+=1;global_ids[c].add((kind,id))
    with gzip.open(output/'tagged-objects.jsonl.gz','wt',encoding='utf-8',newline='\n') as out:
        def emit(obj):
            out.write(json.dumps(obj,ensure_ascii=False,separators=(',',':'))+'\n')
        class Scan(osmium.SimpleHandler):
            def node(self,n):
                if n.tags.get('highway')=='traffic_signals':
                    add('signals','n',n.id)
                    emit({'type':'node','id':n.id,'tags':dict(n.tags),'point':[n.location.lat,n.location.lon] if n.location.valid() else None})
            def way(self,w):
                tags=dict(w.tags)
                if not tags.get('highway') or tags.get('area')=='yes':return
                c,keys=classify(tags)
                if not c:return
                for cat in c:add(cat,'w',w.id)
                key_counts.update(keys)
                refs=[n.ref for n in w.nodes]
                if 'turn_lanes' in c:
                    turn_classes[tags['highway']]+=1
                    if tags['highway'] in ROAD:targets.update(refs)
                emit({'type':'way','id':w.id,'tags':{k:v for k,v in tags.items() if k in keys or k in ('highway','oneway','junction','layer','bridge','tunnel','name','access','motor_vehicle','motorcycle','moped')},'nodes':refs})
            def relation(self,r):
                tags=dict(r.tags);kind=tags.get('type','')
                cat='connectivity' if kind=='connectivity' else 'restriction' if kind=='restriction' or kind.startswith('restriction:') else None
                if cat:
                    add(cat,'r',r.id)
                    emit({'type':'relation','id':r.id,'tags':tags,'members':[{'type':m.type,'ref':m.ref,'role':m.role} for m in r.members]})
        Scan().apply_file(str(src))
    # Count incident segments only at nodes on turn-tagged motor-road ways.
    # This is a raw candidate count, not the previous strict topology detector.
    degree=Counter();old_degree=Counter();points={}
    class Junctions(osmium.SimpleHandler):
        def node(self,n):
            if n.id in targets and n.location.valid():points[n.id]=[n.location.lat,n.location.lon]
        def way(self,w):
            h=w.tags.get('highway')
            if h not in ROAD or w.tags.get('area')=='yes':return
            refs=[n.ref for n in w.nodes]
            for i,id in enumerate(refs):
                if id not in targets:continue
                d=int(i>0)+int(i<len(refs)-1)
                degree[id]+=d
                if h in OLD_ROADS:old_degree[id]+=d
    if targets:Junctions().apply_file(str(src))
    with gzip.open(output/'junction-candidates.jsonl.gz','wt',encoding='utf-8',newline='\n') as out:
        for id,d in sorted(degree.items()):
            if d<3:continue
            add('turn_touching_junction','n',id)
            if old_degree[id]>=3:add('turn_touching_old_road_junction','n',id)
            out.write(json.dumps({'node':id,'point':points.get(id),'incident_segments':d,'old_road_incident_segments':old_degree[id]},separators=(',',':'))+'\n')
    result={'input':src.name,'osmTimestamp':stamp,'counts':{c:counts[c] for c in CATS},'tag_key_counts':dict(sorted(key_counts.items())),'turn_way_highways':dict(sorted(turn_classes.items())),'turn_target_nodes':len(targets),'raw_gzip_bytes':(output/'tagged-objects.jsonl.gz').stat().st_size,'candidate_gzip_bytes':(output/'junction-candidates.jsonl.gz').stat().st_size}
    (output/'summary.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(result['counts'],ensure_ascii=False),flush=True)
    return result
def run(src,dst):
    selected=inputs(src)
    if dst.exists():raise FileExistsError(dst)
    dst.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='lane-audit-',dir=dst.parent) as tmp:
        stage=Path(tmp)/'report';stage.mkdir()
        global_ids=defaultdict(set);reports={}
        for i,(region,path) in enumerate(selected,1):
            print(f'[{i}/{len(selected)}] {path.name}',flush=True)
            out=stage/region;out.mkdir()
            reports[region]=inventory(path,out,global_ids)
        totals={c:len(global_ids[c]) for c in CATS}
        result={'purpose':'raw tag inventory; not safe lane guidance','attribution':'© OpenStreetMap contributors, ODbL 1.0','national_unique_ids':totals,'regions':reports,'note':'Unique IDs are union across input snapshots. Counts overlap between categories. Way IDs are not intersections. Candidate nodes are incident-segment counts only, with no direction, grade, relation or boundary verification.'}
        (stage/'summary.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        with (stage/'summary.csv').open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.writer(f);w.writerow(['region','osmTimestamp',*CATS,'raw_gzip_bytes','candidate_gzip_bytes'])
            for region,r in reports.items():w.writerow([region,r['osmTimestamp'],*[r['counts'][c] for c in CATS],r['raw_gzip_bytes'],r['candidate_gzip_bytes']])
            w.writerow(['unique_ids_all_inputs','',*[totals[c] for c in CATS],'',''])
        if dst.exists():raise FileExistsError(dst)
        stage.rename(dst)
    print('Unique IDs across inputs:',json.dumps(totals),flush=True)
    print('Done:',dst.resolve(),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('input',type=Path);p.add_argument('output',type=Path);a=p.parse_args();run(a.input,a.output)
