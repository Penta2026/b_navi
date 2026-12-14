"""Test OSM node, way and relation geometry with actual pyosmium."""
import sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from build_fuel_static import extract
class FuelExtract(unittest.TestCase):
 def test_geometry(self):
  xml='''<osm version="0.6"><node id="1" lat="33" lon="130"><tag k="amenity" v="fuel"/><tag k="brand" v="Node"/></node><node id="2" lat="33.01" lon="130.01"/><node id="3" lat="33.03" lon="130.03"/><way id="4"><nd ref="2"/><nd ref="3"/><tag k="amenity" v="fuel"/></way><relation id="5"><member type="way" ref="4" role="outer"/><tag k="amenity" v="fuel"/><tag k="name" v="Relation"/></relation></osm>'''
  with tempfile.TemporaryDirectory() as d:
   f=Path(d)/'fixture.osm';f.write_text(xml)
   rows={r['id']:r for r in extract(f)}
   self.assertEqual(set(rows),{'node/1','way/4','relation/5'})
   self.assertEqual(rows['node/1']['name'],'Node')
   self.assertAlmostEqual(rows['way/4']['lat'],33.02)
   self.assertAlmostEqual(rows['relation/5']['lon'],130.02)
if __name__=='__main__':unittest.main()
