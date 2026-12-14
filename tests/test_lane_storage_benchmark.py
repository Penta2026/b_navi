import sys, unittest, tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from benchmark_lane_storage import measure
from build_lane_osm import build
from test_lane_osm_builder import XML
class BenchmarkTest(unittest.TestCase):
    def test_measure(self):
        a={'id':'n1','arms':[{'hasLaneData':True,'tags':{'turn:lanes':'left|through'}}]}
        b={'id':'n2','arms':[{'hasLaneData':False}]}
        r=measure({'1_1':[a,b],'1_2':[b]},'fixture','2026-12-13T00:00:00Z')['variants']
        self.assertEqual(r['all']['junctions'],3)
        self.assertEqual(r['lane_only']['junctions'],1)
        self.assertEqual(r['lane_only']['lane_approaches'],1)
        self.assertLess(r['lane_only']['raw_bytes'],r['all']['raw_bytes'])
    def test_real_builder_callback(self):
        with tempfile.TemporaryDirectory() as d:
            src=Path(d)/'fixture.osm';src.write_text(XML)
            reports=[]
            build(src,None,'fixture','2026-12-13T00:00:00Z',benchmark=lambda t,v,s:reports.append(measure(t,v,s)))
            self.assertEqual(reports[0]['variants']['lane_only']['junctions'],1)
if __name__=='__main__':unittest.main()
