import sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from verify_turn_lane_topology import inspect,counts,travel,signed_turn,tangent
from audit_exclusive_turn_lanes import classify
def fixture(turn='through|right',branch='right',grade='0',access='yes',conditional=False,reverse=False):
    refs=[2,1] if reverse else [1,2]
    d='backward' if reverse else 'forward'
    tags={'highway':'primary','oneway':'-1' if reverse else 'yes','turn:lanes':turn}
    row=classify({'id':10,'tags':tags,'nodes':refs})
    c=row['direction_candidates'][0]
    def way(id,nodes,t):
        return '<way id="%d">'%id+''.join('<nd ref="%d"/>'%n for n in nodes)+''.join('<tag k="%s" v="%s"/>'%(k,v) for k,v in t.items())+'</way>'
    branch_lon='132.001' if branch=='right' else '131.999'
    xml='<osm version="0.6"><node id="1" lat="33.999" lon="132"/><node id="2" lat="34" lon="132"/><node id="3" lat="34.001" lon="132"/><node id="4" lat="34" lon="'+branch_lon+'"/>'
    actual=dict(tags)
    if conditional:actual['oneway:conditional']='no @ (Mo-Fr)'
    xml+=way(10,refs,actual)+way(11,[2,3],{'highway':'primary'})+way(12,[2,4],{'highway':'primary','layer':grade,'access':access})+'</osm>'
    return xml,{(10,d):(row,c)}
class Stage2(unittest.TestCase):
 def check(self,expected,**kwargs):
    xml,c=fixture(**kwargs)
    with tempfile.TemporaryDirectory() as d:
     path=Path(d)/'test.osm';path.write_text(xml)
     rows=inspect(path,c,False);r=next(iter(rows.values()));self.assertEqual(r['reason'],expected);return r
 def test_right_and_reverse(self):
    for reverse in (False,True):
     r=self.check('accepted',reverse=reverse)
     self.assertEqual(r['node'],2);self.assertEqual(r['right'],1)
     self.assertAlmostEqual(r['incomingBearing'],0,places=1)
 def test_left(self):
    r=self.check('accepted',turn='left|through',branch='left');self.assertEqual(r['left'],1)
 def test_reject(self):
    self.check('no_matching_outgoing_branch',branch='left')
    self.check('no_matching_outgoing_branch',grade='1')
    self.check('no_matching_outgoing_branch',access='private')
    self.check('changed_or_ambiguous_tags',conditional=True)
    self.check('no_separate_lane_choice',turn='right')
 def test_travel_and_angle(self):
    self.assertFalse(travel({'highway':'motorway'},'backward'))
    self.assertFalse(travel({'highway':'primary','motorcycle':'no'},'forward'))
    self.assertEqual(signed_turn(350,80),90)
if __name__=='__main__':unittest.main()
