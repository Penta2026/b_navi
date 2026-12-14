import sys,unittest,tempfile
from datetime import datetime,timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import fetch_fuel_overpass as f
class FuelOnly(unittest.TestCase):
 def test_grid(self):
  boxes=f.boxes()
  self.assertLessEqual(len(boxes),f.MAX_REQUESTS)
  self.assertEqual(len(boxes),len(set(boxes)))
  for s,w,n,e in f.REGIONS.values():
   for y in (s,(s+n)/2,n):
    for x in (w,(w+e)/2,e):
     self.assertTrue(any(a<=y<=c and b<=x<=d for a,b,c,d in boxes))
  self.assertIn('nwr["amenity"="fuel"]',f.query(boxes[0]))
 def test_response(self):
  stamp=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
  data={'osm3s':{'timestamp_osm_base':stamp},'elements':[{'type':'node','id':1,'lat':33,'lon':130,'tags':{'amenity':'fuel','brand':'A'}},{'type':'way','id':2,'center':{'lat':33,'lon':130},'tags':{'amenity':'fuel'}}]}
  at,rows=f.parse(data)
  self.assertEqual(at,stamp);self.assertEqual([r['id'] for r in rows],['node/1','way/2'])
  with self.assertRaises(ValueError):f.parse({**data,'remark':'runtime error'})
  with self.assertRaises(ValueError):f.parse({**data,'elements':[{'type':'way','id':1,'tags':{'amenity':'fuel'}}]})
 def test_publication_format(self):
  stamp=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
  rows=[dict(id='node/'+str(i+1),lat=(s+n)/2,lon=(w+e)/2,name='fixture') for i,(s,w,n,e) in enumerate(f.REGIONS.values())]
  with tempfile.TemporaryDirectory() as tmp:
   out=Path(tmp)/'fuel';f.write_regions(rows,stamp,out,source_note='Overpass test')
   self.assertEqual(len(list(out.glob('*.json'))),9)
   self.assertIn('Overpass test',(out/'README.md').read_text())
if __name__=='__main__':unittest.main()
