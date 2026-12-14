import sys,unittest,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from build_fuel_local import filter_fuel,select_inputs,merge_rows,publish_local,REQUIRED
from build_fuel_static import extract,write_regions,source_age,REGIONS
from datetime import datetime,timezone,timedelta
import json
class LocalFuel(unittest.TestCase):
 def test_reference_filter(self):
  xml='<osm version="0.6"><node id="1" lat="33" lon="130"><tag k="amenity" v="fuel"/></node><node id="2" lat="33.01" lon="130.01"/><node id="3" lat="33.03" lon="130.03"/><node id="6" lat="33.04" lon="130.04"><tag k="amenity" v="cafe"/></node><way id="4"><nd ref="2"/><nd ref="3"/><tag k="amenity" v="fuel"/></way><relation id="5"><member type="way" ref="4" role="outer"/><tag k="amenity" v="fuel"/></relation></osm>'
  with tempfile.TemporaryDirectory() as d:
   src=Path(d)/'input.osm';src.write_text(xml)
   dst=Path(d)/'fuel.osm.pbf'
   self.assertEqual(filter_fuel(src,dst),3)
   rows={r['id']:r for r in extract(dst)}
   self.assertEqual(set(rows),{'node/1','way/4','relation/5'})
   self.assertAlmostEqual(rows['way/4']['lat'],33.02)
 def test_old_snapshot_is_explicit_and_keeps_original_timestamp(self):
  stamp=(datetime.now(timezone.utc)-timedelta(days=180)).strftime('%Y-%m-%dT%H:%M:%SZ')
  future=(datetime.now(timezone.utc)+timedelta(days=1)).strftime('%Y-%m-%dT%H:%M:%SZ')
  rows=[dict(id='node/'+str(i+1),lat=(s+n)/2,lon=(w+e)/2,name='fixture') for i,(s,w,n,e) in enumerate(REGIONS.values())]
  with tempfile.TemporaryDirectory() as d:
   out=Path(d)/'fuel'
   with self.assertRaises(ValueError):write_regions(rows,stamp,out)
   self.assertFalse(out.exists())
   with self.assertRaises(ValueError):source_age(future,allow_old=True)
   write_regions(rows,stamp,out,allow_old=True)
   self.assertEqual(len(list(out.glob('*.json'))),9)
   for f in out.glob('*.json'):self.assertEqual(json.loads(f.read_text())['osmTimestamp'],stamp)
 def test_folder_and_missing_inputs(self):
  with tempfile.TemporaryDirectory() as d:
   folder=Path(d)
   with self.assertRaisesRegex(ValueError,'Missing regional'):
    select_inputs(folder)
   for r in REQUIRED:(folder/(r+'-latest.osm.pbf')).touch()
   self.assertEqual([r for r,p in select_inputs(folder)],list(REQUIRED))
   (folder/'okinawa-latest.osm.pbf').touch()
   self.assertEqual(len(select_inputs(folder)),9)
   self.assertEqual(select_inputs(folder/'kyushu-latest.osm.pbf')[0][0],None)
 def test_duplicate_ids_and_newer_snapshot(self):
  merged={};a=dict(id='node/1',lat=33,lon=130,name='old')
  b={**a,'name':'new'}
  merge_rows(merged,[a,a],'2026-01-01T00:00:00Z')
  merge_rows(merged,[b],'2026-02-01T00:00:00Z')
  merge_rows(merged,[a],'2026-01-01T00:00:00Z')
  self.assertEqual(len(merged),1)
  self.assertEqual(merged['node/1'][1],b)
  with self.assertRaisesRegex(ValueError,'Conflicting'):
   merge_rows(merged,[a],'2026-02-01T00:00:00Z')
 def test_atomic_output_and_okinawa_check(self):
  stamp=(datetime.now(timezone.utc)-timedelta(days=30)).strftime('%Y-%m-%dT%H:%M:%SZ')
  rows=[dict(id='node/'+str(i+1),lat=(s+n)/2,lon=(w+e)/2,name='fixture') for i,(s,w,n,e) in enumerate(REGIONS.values())]
  with tempfile.TemporaryDirectory() as d:
   out=Path(d)/'fuel'
   with self.assertRaisesRegex(ValueError,'Okinawa main-island'):
    publish_local(rows,stamp,out,'fixture')
   self.assertFalse(out.exists())
   rows.append(dict(id='node/999',lat=26.3,lon=127.8,name='Okinawa fixture'))
   publish_local(rows,stamp,out,'fixture')
   self.assertEqual(len(list(out.glob('*.json'))),9)
   self.assertTrue(all(json.loads(f.read_text())['osmTimestamp']==stamp for f in out.glob('*.json')))
if __name__=='__main__':unittest.main()
