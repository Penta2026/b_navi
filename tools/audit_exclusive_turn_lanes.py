"""Stage 1: inventory explicitly exclusive turn lanes from the existing lane audit.
No PBF scan, network, or guidance. Standard library only.
"""
import argparse,csv,gzip,json,tempfile
from collections import Counter
from pathlib import Path

KEYS=('turn:lanes','turn:lanes:forward','turn:lanes:backward')
ROAD={'motorway','motorway_link','trunk','trunk_link','primary','primary_link','secondary','secondary_link','tertiary','tertiary_link','unclassified','residential','living_street','service','road'}
REGIONS=('hokkaido','tohoku','kanto','chubu','kansai','chugoku','shikoku','kyushu')
METRICS=('turn_tag_ways','left_only_ways','right_only_ways','both_exclusive_ways','any_exclusive_ways','shared_left_ways','shared_right_ways','no_exact_exclusive_ways','direction_resolved_ways','direction_resolved_approaches','direction_unresolved_ways','conditional_ways','unsupported_road_ways')
def parse_lanes(value):
    if not isinstance(value,str) or not value.strip():return None
    lanes=[s.strip() for s in value.split('|')]
    # An empty lane is unknown, not through. Only a single exact token is exclusive.
    left=sum(s=='left' for s in lanes);right=sum(s=='right' for s in lanes)
    def shared(side):
        return sum(side in [v.strip() for v in s.split(';')] and len(s.split(';'))>1 for s in lanes)
    return dict(left=left,right=right,shared_left=shared('left'),shared_right=shared('right'),lane_count=len(lanes))
def classify(obj):
    tags=obj['tags']
    if not any(k=='turn:lanes' or k.startswith('turn:lanes:') for k in tags):return None
    patterns={k:p for k in KEYS if (p:=parse_lanes(tags.get(k))) is not None}
    left=any(p['left'] for p in patterns.values());right=any(p['right'] for p in patterns.values())
    conditional=any(k.startswith(('turn:lanes:','lanes:','oneway:')) and 'conditional' in k.split(':') for k in tags)
    road=tags.get('highway') in ROAD
    one=tags.get('oneway')
    one_dir={'yes':'forward','1':'forward','true':'forward','-1':'backward'}.get(one)
    known_oneway=one is None or one in ('yes','1','true','-1','no','0','false')
    eligible=[];unresolved=False
    for k,p in patterns.items():
        if not(p['left'] or p['right']):continue
        direction=one_dir if k==KEYS[0] else k.rsplit(':',1)[1]
        reasons=[]
        if not road:reasons.append('unsupported_road')
        if conditional:reasons.append('conditional_tag')
        if not known_oneway:reasons.append('unknown_oneway')
        if not direction:reasons.append('plain_without_explicit_oneway')
        if one_dir and direction!=one_dir:reasons.append('opposes_oneway')
        if KEYS[0] in patterns and any(k2 in patterns for k2 in KEYS[1:]):reasons.append('mixed_plain_and_directional')
        # If explicit count is present it must be consistent. Missing count is not inferred.
        count=tags.get('lanes:'+str(direction))
        if count is None and one_dir==direction and one_dir:count=tags.get('lanes')
        if count is not None and (not count.isdecimal() or int(count)!=p['lane_count']):reasons.append('lane_count_mismatch')
        if reasons:unresolved=True
        else:eligible.append({'direction':direction,'tag':k,'left':p['left'],'right':p['right']})
    flags=['turn_tag_ways']
    if left:flags.append('left_only_ways')
    if right:flags.append('right_only_ways')
    if left and right:flags.append('both_exclusive_ways')
    if left or right:flags.append('any_exclusive_ways')
    else:flags.append('no_exact_exclusive_ways')
    if any(p['shared_left'] for p in patterns.values()):flags.append('shared_left_ways')
    if any(p['shared_right'] for p in patterns.values()):flags.append('shared_right_ways')
    if eligible:flags.append('direction_resolved_ways')
    if unresolved:flags.append('direction_unresolved_ways')
    if conditional:flags.append('conditional_ways')
    if not road:flags.append('unsupported_road_ways')
    return {'way':obj['id'],'nodes':obj['nodes'],'tags':tags,'patterns':patterns,'flags':flags,'direction_candidates':eligible}
def tally(rows):
    c=Counter()
    for r in rows:
        c.update(r['flags']);c['direction_resolved_approaches']+=len(r['direction_candidates'])
    return {k:c[k] for k in METRICS}
def audit(src,dst):
    source=json.loads((src/'summary.json').read_text(encoding='utf-8'))
    regions=source['regions']
    if not set(REGIONS)<=set(regions) or set(regions)-set(REGIONS)-{'okinawa'}:raise ValueError('Use the completed eight-region lane-audit-output folder')
    if dst.exists():raise FileExistsError(dst)
    dst.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='turn-lanes-',dir=dst.parent) as tmp:
        stage=Path(tmp)/'report';stage.mkdir()
        nationwide={};conflicts=set();reports={}
        for i,(region,meta) in enumerate(regions.items(),1):
            print(f'[{i}/{len(regions)}] {region}: reading extracted tags...',flush=True)
            rows={}
            with gzip.open(src/region/'tagged-objects.jsonl.gz','rt',encoding='utf-8') as f:
                for line in f:
                    obj=json.loads(line)
                    if obj.get('type')!='way':continue
                    r=classify(obj)
                    if r is None:continue
                    id=r['way']
                    if id in rows:raise ValueError('Duplicate way inside '+region)
                    rows[id]=r
                    if id in nationwide and nationwide[id]!=r:conflicts.add(id)
                    else:nationwide[id]=r
            expected=meta['counts']['turn_lanes']
            if len(rows)!=expected:raise ValueError(f'{region}: turn-tag count mismatch {len(rows)} != {expected}')
            out=stage/(region+'-turn-lanes.jsonl.gz')
            with gzip.open(out,'wt',encoding='utf-8') as f:
                for id,r in sorted(rows.items()):
                    f.write(json.dumps(r,ensure_ascii=False,separators=(',',':'))+'\n')
            reports[region]={'osmTimestamp':meta.get('osmTimestamp'),'counts':tally(rows.values()),'gzip_bytes':out.stat().st_size}
            print(json.dumps(reports[region]['counts']),flush=True)
        if len(nationwide)!=source['national_unique_ids']['turn_lanes']:raise ValueError('National unique turn-tag count mismatch')
        clean={k:r for k,r in nationwide.items() if k not in conflicts}
        result={'purpose':'stage 1 raw exclusive-turn lane inventory; not navigation guidance','attribution':'© OpenStreetMap contributors, ODbL 1.0','unique_turn_tag_ways_including_conflicts':len(nationwide),'conflicting_way_ids_excluded_from_national_counts':sorted(conflicts),'national_unique_counts':tally(clean.values()),'regions':reports,'note':'left_only_ways/right_only_ways mean at least one exact exclusive lane of that side, not exclusive road. Both sides may occur in different travel directions. Counts overlap. Direction candidates are tag-based only; source audit did not retain all access/oneway conditional tags or geometry. Not verified intersections or dedicated turn pockets.'}
        (stage/'summary.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        with (stage/'summary.csv').open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.writer(f);w.writerow(['region','osmTimestamp',*METRICS,'gzip_bytes'])
            for region,r in reports.items():w.writerow([region,r['osmTimestamp'],*[r['counts'][k] for k in METRICS],r['gzip_bytes']])
            w.writerow(['national_unique_nonconflicting','',*[result['national_unique_counts'][k] for k in METRICS],''])
        if dst.exists():raise FileExistsError(dst)
        stage.rename(dst)
    print('National counts:',json.dumps(result['national_unique_counts']),flush=True)
    print('Conflicting way IDs:',len(conflicts),flush=True)
    print('Done:',dst.resolve(),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('input',type=Path);p.add_argument('output',type=Path);a=p.parse_args();audit(a.input,a.output)
