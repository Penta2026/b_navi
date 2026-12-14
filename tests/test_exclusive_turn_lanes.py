import sys,unittest,json,gzip,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from audit_exclusive_turn_lanes import classify,parse_lanes,tally,audit,REGIONS
def way(id,tags):return dict(type='way',id=id,nodes=[1,2],tags={'highway':'primary',**tags})
class Turns(unittest.TestCase):
 def test_exact_exclusive(self):
  self.assertEqual(parse_lanes('left|through;right|right|none|'),dict(left=1,right=1,shared_left=0,shared_right=1,lane_count=5))
  self.assertEqual(parse_lanes('slight_left|sharp_right|reverse')['left'],0)
  self.assertEqual(parse_lanes('left;through|right;through')['right'],0)
 def test_direction_guards(self):
  for tags,expected in [
   ({'turn:lanes':'left|through'},[]),
   ({'turn:lanes':'left|through','oneway':'-1'},['backward']),
   ({'turn:lanes:forward':'through|right','lanes:forward':'2'},['forward']),
   ({'turn:lanes:forward':'through|right','lanes:forward':'3'},[]),
   ({'turn:lanes:forward':'right','oneway':'-1'},[]),
   ({'turn:lanes:forward':'right','turn:lanes:forward:conditional':'left @ (Mo-Fr)'},[]),
   ({'turn:lanes':'right','turn:lanes:forward':'right','oneway':'yes'},[]),
   ({'turn:lanes:forward':'right','oneway':'reversible'},[]),
   ({'turn:lanes:forward':'right','highway':'construction'},[]),
   ({'turn:lanes:conditional':'right @ (Mo-Fr)'},[])]:
   self.assertEqual([x['direction'] for x in classify(way(1,tags))['direction_candidates']],expected,tags)
 def test_both_sides_and_shared(self):
  r=classify(way(1,{'turn:lanes:forward':'left|through;right','turn:lanes:backward':'right'}))
  c=tally([r]);self.assertEqual(c['both_exclusive_ways'],1);self.assertEqual(c['shared_right_ways'],1);self.assertEqual(c['direction_resolved_approaches'],2)
 def test_folder_dedup_and_conflicts(self):
  with tempfile.TemporaryDirectory() as tmp:
   p=Path(tmp);src=p/'audit';src.mkdir();regions={}
   for i,r in enumerate(REGIONS):
    folder=src/r;folder.mkdir()
    objs=[way(1,{'turn:lanes:forward':'left'}),way(2,{'turn:lanes:forward':'right' if i==0 else 'left'})]
    with gzip.open(folder/'tagged-objects.jsonl.gz','wt',encoding='utf8') as f:
     for o in objs:f.write(json.dumps(o)+'\n')
    regions[r]={'counts':{'turn_lanes':2},'osmTimestamp':'2026-11-14T21:20:41Z'}
   (src/'summary.json').write_text(json.dumps({'regions':regions,'national_unique_ids':{'turn_lanes':2}}))
   out=p/'out';audit(src,out);s=json.loads((out/'summary.json').read_text())
   self.assertEqual(s['unique_turn_tag_ways_including_conflicts'],2)
   self.assertEqual(s['conflicting_way_ids_excluded_from_national_counts'],[2])
   self.assertEqual(s['national_unique_counts']['any_exclusive_ways'],1)
   self.assertEqual(s['national_unique_counts']['direction_resolved_approaches'],1)
   (src/REGIONS[0]/'tagged-objects.jsonl.gz').unlink()
   with self.assertRaises(FileNotFoundError):audit(src,p/'broken')
   self.assertFalse((p/'broken').exists())
if __name__=='__main__':unittest.main()
