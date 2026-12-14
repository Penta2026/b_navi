"""Measurement only: never publish or change the runtime schema."""
import argparse, gzip, json, hashlib
from pathlib import Path
from build_lane_osm import build, ATTRIBUTION

def encode(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode('utf-8')

def measure(tiles,version,data_at):
    result={}
    for mode in ('all','lane_only'):
        keys=[]; stats=dict(junctions=0,raw_bytes=0,gzip_bytes=0,max_tile_bytes=0,oversize_tiles=0,lane_approaches=0)
        for key,rows in sorted(tiles.items()):
            if mode=='lane_only':
                rows=[r for r in rows if any(a.get('hasLaneData') for a in r['arms'])]
            if not rows:continue
            keys.append(key)
            raw=encode(dict(schema=1,source='osm',version=version,dataAt=data_at,key=key,records=rows))
            packed=gzip.compress(raw,compresslevel=6,mtime=0)
            assert gzip.decompress(packed)==raw
            stats['junctions']+=len(rows)
            stats['lane_approaches']+=sum(bool(a.get('hasLaneData')) for r in rows for a in r['arms'])
            stats['raw_bytes']+=len(raw)
            stats['gzip_bytes']+=len(packed)
            stats['max_tile_bytes']=max(stats['max_tile_bytes'],len(raw))
            stats['oversize_tiles']+=int(len(raw)>4*1024*1024)
        manifest=encode(dict(schema=1,source='osm',version=version,dataAt=data_at,attribution=ATTRIBUTION,tiles=keys,coverage='listed tiles only; unlisted unknown'))
        stats['tiles']=len(keys)
        stats['manifest_bytes']=len(manifest)
        stats['raw_bytes']+=len(manifest)
        stats['gzip_bytes']+=len(gzip.compress(manifest,compresslevel=6,mtime=0))
        result[mode]=stats
    assert result['all']['lane_approaches']==result['lane_only']['lane_approaches']
    return dict(version=version,dataAt=data_at,variants=result,warning='Compression roundtrip only; no routing equivalence or nationwide coverage established. No data published.')

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('input',type=Path);p.add_argument('report',type=Path)
    p.add_argument('--version',required=True);p.add_argument('--data-at',required=True)
    a=p.parse_args()
    def report(tiles,version,data_at):
        r=measure(tiles,version,data_at)
        a.report.write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps(r,ensure_ascii=False))
    build(a.input,None,a.version,a.data_at,benchmark=report)
