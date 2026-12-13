"""Exercise the actual pyosmium extractor using a tiny, explicitly synthetic OSM XML file."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
ROOT=Path(__file__).resolve().parents[1]
XML="""<osm version="0.6" generator="fixture">
<node id="1" lat="34.525" lon="133.025"><tag k="highway" v="traffic_signals"/></node>
<node id="2" lat="34.524" lon="133.025"/><node id="3" lat="34.526" lon="133.025"/>
<node id="4" lat="34.525" lon="133.026"/><node id="5" lat="34.525" lon="133.024"/>
<node id="6" lat="34.535" lon="133.035"/><node id="7" lat="34.534" lon="133.035"/>
<node id="8" lat="34.536" lon="133.035"/><node id="9" lat="34.535" lon="133.036"/>
<way id="10"><nd ref="2"/><nd ref="1"/><nd ref="3"/><tag k="highway" v="primary"/><tag k="lanes" v="4"/><tag k="lanes:forward" v="2"/><tag k="turn:lanes:forward" v="left|through"/><tag k="turn:lanes:backward" v="through|right"/></way>
<way id="11"><nd ref="1"/><nd ref="4"/><tag k="highway" v="secondary"/><tag k="oneway" v="-1"/><tag k="lanes" v="2"/><tag k="turn:lanes" v="left|right"/></way>
<way id="12"><nd ref="1"/><nd ref="5"/><tag k="highway" v="secondary"/><tag k="oneway" v="yes"/></way>
<way id="13"><nd ref="7"/><nd ref="6"/><nd ref="8"/><tag k="highway" v="primary"/></way>
<way id="14"><nd ref="6"/><nd ref="9"/><tag k="highway" v="secondary"/><tag k="layer" v="1"/></way>
<relation id="20"><member type="way" ref="10" role="from"/><member type="node" ref="1" role="via"/><member type="way" ref="12" role="to"/><tag k="type" v="restriction"/><tag k="restriction" v="no_left_turn"/></relation>
</osm>"""
class BuildTest(unittest.TestCase):
 def test_shared_node_direction_and_source_version(self):
  with tempfile.TemporaryDirectory() as d:
   base=Path(d);src=base/'fixture.osm';src.write_text(XML)
   subprocess.run([sys.executable,str(ROOT/'tools/build_lane_osm.py'),str(src),str(base/'tiles'),'--version','fixture','--data-at','2026-12-13T00:00:00Z'],check=True)
   folder=base/'tiles/osm';m=json.loads((folder/'manifest.json').read_text());self.assertEqual(len(m['tiles']),1)
   t=json.loads((folder/'fixture'/f"{m['tiles'][0]}.json").read_text());self.assertEqual(t['version'],'fixture');self.assertEqual(t['dataAt'],m['dataAt'])
   self.assertEqual(len(t['records']),1);j=t['records'][0];self.assertEqual(j['id'],'n1');self.assertTrue(j['signal'])
   self.assertEqual(j['restrictionCoverage'],'partial');self.assertEqual(j['relations'][0]['tags']['restriction'],'no_left_turn')
   a={x['id']:x for x in j['arms']}
   self.assertEqual(a['w10:1:-1']['travelDirection'],'forward');self.assertEqual(a['w10:1:-1']['lanes'],2)
   self.assertEqual(a['w10:1:1']['travelDirection'],'backward');self.assertNotIn('lanes',a['w10:1:1'])
   self.assertEqual(a['w11:0:1']['direction'],'in');self.assertEqual(a['w11:0:1']['travelDirection'],'backward')
   self.assertEqual(a['w11:0:1']['lanes'],2);self.assertEqual(a['w12:0:1']['direction'],'out')
if __name__=='__main__':unittest.main()
