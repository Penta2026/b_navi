"""Find named ferry terminal features in a regional OSM extract, then extract nearby road
evidence. Search rectangles identify cities only, not routing endpoints. Uncertain matches
are emitted for review, never installed as port gates automatically."""
import sys,json,subprocess,hashlib,math,pathlib,xml.etree.ElementTree as ET
region=sys.argv[1]
src=pathlib.Path(sys.argv[2])
out=pathlib.Path('national-port-evidence');out.mkdir(exist_ok=True)
def run(*args):subprocess.run(args,check=True)
def tags(e):return {t.attrib['k']:t.attrib['v'] for t in e.findall('tag')}
# Coordinates are coarse city search windows, not terminal coordinates.
cities={
'hokkaido':{'hakodate':[41.74,140.65,41.85,140.80],'muroran':[42.28,140.90,42.40,141.02],'tomakomai':[42.58,141.55,42.70,141.87],'otaru':[43.13,140.98,43.24,141.08]},
'tohoku':{'aomori':[40.79,140.66,40.88,140.78],'oma':[41.48,140.87,41.57,141.00],'hachinohe':[40.50,141.43,40.59,141.57],'akita':[39.69,140.00,39.82,140.12],'sendai':[38.24,140.95,38.32,141.07]},
'chubu':{'niigata':[37.89,139.00,37.99,139.15],'ryotsu':[37.98,138.37,38.14,138.48],'tsuruga':[35.60,136.03,35.70,136.13],'nagoya':[35.02,136.80,35.12,136.93]},
'kanto':{'oarai':[36.26,140.54,36.35,140.64],'yokosuka':[35.22,139.62,35.32,139.73]},
'kansai':{'maizuru':[35.43,135.27,35.51,135.43],'osaka':[34.59,135.38,34.66,135.45],'kobe':[34.66,135.22,34.73,135.32],'izumiotsu':[34.48,135.37,34.55,135.43]},
'shikoku':{'yawatahama':[33.43,132.39,33.49,132.45]},
'kyushu':{'beppu':[33.26,131.47,33.34,131.54],'usuki':[33.10,131.79,33.15,131.86],'oita':[33.22,131.55,33.28,131.65],'shibushi':[31.43,131.06,31.50,131.14],'shinmoji':[33.85,130.96,33.96,131.04],'kagoshima':[31.54,130.52,31.62,130.59],'naha':[26.18,127.64,26.25,127.71],'naze':[28.35,129.46,28.40,129.53]}
}[region]
run('osmium','tags-filter',str(src),'nwr/amenity=ferry_terminal','nwr/building=ferry_terminal','nwr/name=*フェリー*','-o',str(out/'terminals.pbf'),'--overwrite')
run('osmium','cat',str(out/'terminals.pbf'),'-f','osm','-o',str(out/'terminals.osm'),'--overwrite')
root=ET.parse(out/'terminals.osm').getroot()
nodes={int(e.attrib['id']):[float(e.attrib['lat']),float(e.attrib['lon'])] for e in root.findall('node')}
def coords(e):
 if e.tag=='node':return [nodes[int(e.attrib['id'])]]
 if e.tag=='way':return [nodes[int(n.attrib['ref'])] for n in e.findall('nd') if int(n.attrib['ref']) in nodes]
 return []
def center(pts):return [sum(p[i] for p in pts)/len(pts) for i in [0,1]]
matches=[]
for e in root:
 t=tags(e);name=t.get('name','')
 if e.tag not in ['node','way'] or t.get('highway') or t.get('route') or (t.get('amenity')!='ferry_terminal' and t.get('building')!='ferry_terminal' and not ('フェリー' in name and 'ターミナル' in name)):continue
 pts=coords(e)
 if not pts:continue
 p=center(pts)
 for city,(y,x,Y,X) in cities.items():
  if y<=p[0]<=Y and x<=p[1]<=X:matches.append({'city':city,'id':int(e.attrib['id']),'type':e.tag,'name':name,'tags':t,'point':p,'outline':pts})
def dist(a,b):return math.hypot((a[0]-b[0])*111195,(a[1]-b[1])*111195*math.cos(math.radians((a[0]+b[0])/2)))
def bad(t):return any(t.get(k) in ('no','private','customers','destination') for k in ('access','vehicle','motor_vehicle','motorcycle','moped','mofa')) or t.get('motorroad')=='yes' or t.get('toll')=='yes' or t.get('route')=='ferry' or t.get('bridge')=='yes' or t.get('tunnel')=='yes' or any(k.endswith(':conditional') for k in t)
def ordinary(t):return t.get('highway','') in ('trunk','primary','secondary','tertiary','unclassified','residential') and not bad(t)
# City-level extracts collected in one pass; bounded data, no public map API bulk requests.
cfg={'extracts':[{'bbox':[x,y,X,Y],'output':city+'.pbf'} for city,(y,x,Y,X) in cities.items()],'directory':str(out)}
(out/'extracts.json').write_text(json.dumps(cfg))
run('osmium','extract','-c',str(out/'extracts.json'),'-s','complete_ways',str(src),'--overwrite')
for city in cities:
 subset=out/(city+'.pbf');roads=out/(city+'-roads.pbf');xml=out/(city+'-roads.osm')
 run('osmium','tags-filter',str(subset),'w/highway','-o',str(roads),'--overwrite')
 run('osmium','cat',str(roads),'-f','osm','-o',str(xml),'--overwrite')
 digest=hashlib.sha256(xml.read_bytes()).hexdigest()
 rr=ET.parse(xml).getroot();nn={int(e.attrib['id']):([float(e.attrib['lat']),float(e.attrib['lon'])],tags(e)) for e in rr.findall('node')}
 # Include exact way/node identifiers; choose only public road nodes shared by ways
 # or adjacent to unrestricted service roads. Never make a routing point from building centroid.
 refs={};allways={};connect={}
 for e in rr.findall('way'):
  t=tags(e);wid=int(e.attrib['id']);ids=[int(n.attrib['ref']) for n in e.findall('nd')]
  if not ordinary(t) and not (t.get('highway')=='service' and not bad(t) and not t.get('service')):continue
  allways[wid]=(t,ids)
  for n in ids:
   if n not in nn or bad(nn[n][1]) or nn[n][1].get('barrier') not in (None,'no'):continue
   connect.setdefault(n,[]).append(wid)
   if ordinary(t):refs.setdefault(n,[]).append(wid)
 for f in [f for f in matches if f['city']==city]:
  def gap(n):return min(dist(nn[n][0],p) for p in f['outline'])
  nearby=sorted((n for n in refs if dist(nn[n][0],f['point'])<400 and gap(n)<220),key=lambda n:(gap(n),n))
  # Only junctions, prefer a real adjoining service access. Road pairing remains
  # a research candidate pending name/terminal review and BRouter audit.
  def mk(n,w):return {'node':n,'way':w,'point':nn[n][0],'tags':allways[w][0]}
  candidates=[]
  for n in nearby:
   if len(set(connect[n]))<2:continue
   # avoid nodes at which one-way layout might make the probe unreachable;
   # BRouter remains the definitive two-direction audit.
   ws=sorted(refs[n],key=lambda w:(allways[w][0].get('oneway') in ('yes','1','-1'),w))
   probes=sorted((m for m in refs if 100<=dist(nn[m][0],nn[n][0])<=600),key=lambda m:(abs(dist(nn[m][0],nn[n][0])-250),m))
   if not probes:continue
   # Prefer a probe on the same ordinary way or an adjacent junction.
   same=[m for m in probes if set(refs[m])&set(ws)]
   m=(same or probes)[0];pw=next((w for w in refs[m] if w in ws),refs[m][0])
   candidates.append({'gate':mk(n,ws[0]),'probe':mk(m,pw),'facilityGap':round(gap(n),1),'serviceJunction':any(allways[w][0].get('highway')=='service' for w in connect[n])})
   if len(candidates)>=3:break
  rec={k:v for k,v in f.items() if k!='outline'};rec['sourceSha256']=digest;rec['candidates']=candidates
  print('NATIONAL_TERMINAL='+json.dumps(rec,ensure_ascii=False,separators=(',',':')),flush=True)
  (out/(city+'-'+f['type']+str(f['id'])+'.json')).write_text(json.dumps(rec,ensure_ascii=False))
print('NATIONAL_REGION='+json.dumps({'region':region,'terminals':len(matches)}),flush=True)
