"""Local PC fuel build from a downloaded Geofabrik Japan PBF. No network calls."""
import argparse,tempfile
from pathlib import Path
from datetime import datetime,timezone
import osmium
from build_fuel_static import extract,write_regions,source_age

def filter_fuel(src,dst):
    count=0
    with osmium.BackReferenceWriter(str(dst),ref_src=str(src),relation_depth=10) as writer:
        for obj in osmium.FileProcessor(str(src)).with_filter(osmium.filter.TagFilter(('amenity','fuel'))):
            writer.add(obj)
            count+=1
            if count%1000==0:print('Selected fuel objects:',count,flush=True)
    if not count:raise ValueError('No fuel objects')
    return count

def main():
    p=argparse.ArgumentParser()
    p.add_argument('input',type=Path)
    p.add_argument('output',type=Path)
    a=p.parse_args()
    if not a.input.is_file():raise FileNotFoundError(a.input)
    if a.output.exists():raise FileExistsError(a.output)
    with osmium.io.Reader(str(a.input)) as reader:
        stamp=reader.header().get('osmosis_replication_timestamp')
    if not stamp:raise ValueError('Missing OSM replication timestamp')
    print('Source date (UTC):',stamp,flush=True)
    print('PC date (UTC):',datetime.now(timezone.utc).isoformat(),flush=True)
    age=source_age(stamp,allow_old=True)
    if age>14*86400:print('WARNING: source is %.1f days old; continuing with original source date.'%(age/86400),flush=True)
    print('Filtering fuel and referenced geometry...',flush=True)
    with tempfile.TemporaryDirectory() as tmp:
        subset=Path(tmp)/'fuel.osm.pbf'
        count=filter_fuel(a.input,subset)
        print('Selected:',count,'filtered PBF bytes:',subset.stat().st_size,flush=True)
        rows=extract(subset)
        write_regions(rows,stamp,a.output,allow_old=True)
    print('Done:',a.output.resolve(),flush=True)

if __name__=='__main__':main()
