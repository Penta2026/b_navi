"""Local fuel build from Japan PBF or eight regional Geofabrik PBFs. No network calls."""
import argparse,tempfile
from pathlib import Path
from datetime import datetime,timezone
import osmium
from build_fuel_static import extract,write_regions,source_age,REGIONS

REQUIRED=('hokkaido','tohoku','kanto','chubu','kansai','chugoku','shikoku','kyushu')

def filter_fuel(src,dst):
    count=0
    with osmium.BackReferenceWriter(str(dst),ref_src=str(src),relation_depth=10) as writer:
        for obj in osmium.FileProcessor(str(src)).with_filter(osmium.filter.TagFilter(('amenity','fuel'))):
            writer.add(obj)
            count+=1
            if count%1000==0:print('Selected fuel objects:',count,flush=True)
    if not count:raise ValueError('No fuel objects')
    return count


def select_inputs(path):
    if path.is_file():
        return [(None,path)]
    if not path.is_dir():
        raise FileNotFoundError(path)
    files={r:path/(r+'-latest.osm.pbf') for r in REQUIRED}
    missing=[p.name for p in files.values() if not p.is_file()]
    if missing:
        raise ValueError('Missing regional PBF files: '+', '.join(missing))
    optional=path/'okinawa-latest.osm.pbf'
    if optional.is_file():
        files['okinawa']=optional
    return list(files.items())

def read_stamp(path):
    with osmium.io.Reader(str(path)) as reader:
        stamp=reader.header().get('osmosis_replication_timestamp')
    if not stamp:raise ValueError('Missing OSM replication timestamp: '+path.name)
    print('Source date (UTC):',stamp,flush=True)
    age=source_age(stamp,allow_old=True)
    if age>14*86400:
        print('WARNING: source is %.1f days old; continuing with original source date.'%(age/86400),flush=True)
    return stamp

def in_box(row,box):
    s,w,n,e=box
    return s<=row['lat']<=n and w<=row['lon']<=e

def merge_rows(merged,rows,stamp):
    for row in rows:
        prior=merged.get(row['id'])
        if prior is None or stamp>prior[0]:
            merged[row['id']]=(stamp,row)
        elif stamp==prior[0] and row!=prior[1]:
            raise ValueError('Conflicting geometry/name for same-date OSM ID: '+row['id'])

def publish_local(rows,stamp,out,note):
    # Okinawa's existing bbox includes Amami. Require at least one object on Okinawa
    # main island as an additional sanity check, not proof of comprehensive coverage.
    if not any(in_box(r,(26.08,127.65,26.88,128.35)) for r in rows):
        raise ValueError('Okinawa main-island fuel data not detected. Add an Okinawa-inclusive PBF; no output published.')
    counts={region:sum(in_box(r,box) for r in rows) for region,box in REGIONS.items()}
    print('Regional counts (overlapping boxes):',counts,flush=True)
    if any(not 1<=n<=40000 for n in counts.values()):
        raise ValueError('Missing or invalid regional counts; no output published')
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='fuel-stage-',dir=out.parent) as tmp:
        stage=Path(tmp)/'fuel'
        write_regions(rows,stamp,stage,source_note=note,allow_old=True)
        if out.exists():raise FileExistsError(out)
        stage.rename(out)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('input',type=Path,help='Japan PBF or directory containing eight regional PBFs')
    p.add_argument('output',type=Path)
    a=p.parse_args()
    if a.output.exists():raise FileExistsError(a.output)
    inputs=select_inputs(a.input)
    print('PC date (UTC):',datetime.now(timezone.utc).isoformat(),flush=True)
    merged={};sources=[];total=0
    for i,(region,path) in enumerate(inputs,1):
        print(f'[{i}/{len(inputs)}] {path.name}',flush=True)
        stamp=read_stamp(path)
        print('Filtering fuel and referenced geometry...',flush=True)
        with tempfile.TemporaryDirectory() as tmp:
            subset=Path(tmp)/'fuel.osm.pbf'
            count=filter_fuel(path,subset)
            print('Selected:',count,'filtered PBF bytes:',subset.stat().st_size,flush=True)
            rows=extract(subset)
        if region and not any(in_box(r,REGIONS[region]) for r in rows):
            raise ValueError('No matching fuel objects in '+path.name)
        total+=len(rows)
        merge_rows(merged,rows,stamp)
        sources.append((path.name,stamp,len(rows)))
        print('Merged unique objects:',len(merged),flush=True)
    rows=[v[1] for _,v in sorted(merged.items())]
    oldest=min(s[1] for s in sources)
    print('Total extracted:',total,'unique:',len(rows),'duplicate IDs:',total-len(rows),flush=True)
    print('Oldest source date:',oldest,flush=True)
    note='Geofabrik local PBF inputs; conservative timestamp (oldest input). Source files: '+ '; '.join(f'{n} ({t}, {c} resolved objects)' for n,t,c in sources)
    publish_local(rows,oldest,a.output,note)
    print('Done:',a.output.resolve(),flush=True)

if __name__=='__main__':main()
