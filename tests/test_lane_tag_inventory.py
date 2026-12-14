import sys,tempfile,unittest,json,gzip
from pathlib import Path
from collections import defaultdict
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from audit_lane_tags import classify,inventory,inputs,run,REGIONS
XML='''<osm version="0.6"><node id="1" lat="34" lon="132"/><node id="2" lat="34.001" lon="132"><tag k="highway" v="traffic_signals"/></node><node id="3" lat="34.002" lon="132"/><node id="4" lat="34.001" lon="132.001"/><way id="10"><nd ref="1"/><nd ref="2"/><nd ref="3"/><tag k="highway" v="primary"/><tag k="lanes" v="2"/><tag k="turn:lanes:forward" v="left|through"/><tag k="change:lanes" v="yes|no"/></way><way id="11"><nd ref="2"/><nd ref="4"/><tag k="highway" v="primary_link"/></way><relation id="20"><member type="way" ref="10" role="from"/><member type="node" ref="2" role="via"/><member type="way" ref="11" role="to"/><tag k="type" v="restriction"/><tag k="restriction" v="no_right_turn"/></relation><relation id="21"><member type="way" ref="10" role="from"/><tag k="type" v="connectivity"/></relation></osm>'''
class Audit(unittest.TestCase):
 def test_tags(self):
  c,k=classify({'turn:lanes:conditional':'left @ (Mo-Fr)','lanes:backward':'1','destination:ref:lanes':'A','bus:lanes':'yes','highway':'motorway'})
  self.assertEqual(c,{'turn_lanes','lanes','destination_lanes','other_lane_tags'})
 def test_extract_and_global_dedupe(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d);src=p/'test.osm';src.write_text(XML);ids=defaultdict(set)
   for name in ['a','b']:
    out=p/name;out.mkdir();r=inventory(src,out,ids)
    self.assertEqual(r['counts']['turn_lanes'],1)
    self.assertEqual(r['counts']['turn_directional'],1)
    self.assertEqual(r['counts']['turn_touching_junction'],1)
    self.assertEqual(r['counts']['turn_touching_old_road_junction'],0)
    self.assertEqual(r['counts']['signals'],1)
    self.assertEqual(r['counts']['restriction'],1)
    self.assertEqual(r['counts']['connectivity'],1)
    with gzip.open(out/'tagged-objects.jsonl.gz','rt',encoding='utf8') as f:
     self.assertEqual(len([json.loads(l) for l in f]),4)
   self.assertEqual(len(ids['turn_lanes']),1)
   run(src,p/'complete')
   self.assertEqual(json.loads((p/'complete'/'summary.json').read_text())['national_unique_ids']['turn_lanes'],1)
 def test_inputs(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)
   with self.assertRaises(ValueError):inputs(p)
   for r in REGIONS:(p/(r+'-latest.osm.pbf')).touch()
   self.assertEqual(len(inputs(p)),8)
if __name__=='__main__':unittest.main()
