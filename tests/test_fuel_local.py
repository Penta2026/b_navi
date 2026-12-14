import sys,unittest,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from build_fuel_local import filter_fuel
from build_fuel_static import extract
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
if __name__=='__main__':unittest.main()
