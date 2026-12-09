"""Browser smoke: calculate-result snapshots can be overlaid and selected for guidance.
No public BRouter calls: tests completed-route handoff, never assumes a road exists.
"""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
markup=(ROOT/'index.html').read_text(encoding='utf-8')
scripts=re.findall(r'<script src="\./([^"]+)" defer></script>',markup)
markup=re.sub(r'<script\s+src="\./[^"]+"\s+defer></script>','',markup)
markup=re.sub(r'<script\s+type="module"\s+src="\./[^"]+"\s*></script>','',markup)

with sync_playwright() as playwright:
 browser=playwright.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (390,1200):
  page=browser.new_page(viewport={'width':width,'height':900},locale='ja-JP')
  errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
  page.set_content(markup)
  page.evaluate("""() => {
   const saved={};window.__saved=saved;
   Object.defineProperty(window,'localStorage',{configurable:true,value:{
    getItem:key=>saved[key]||null,setItem:(key,value)=>saved[key]=String(value),removeItem:key=>delete saved[key]
   }});
   Object.defineProperty(navigator,'geolocation',{configurable:true,value:{watchPosition:()=>1,clearWatch:()=>{}}});
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
    cancel(){},speak(){},getVoices(){return []}
   }});
   window.SpeechSynthesisUtterance=class{constructor(value){this.text=value}};
   window.fetch=async()=>({ok:false,status:503,json:async()=>[],text:async()=>'',headers:{get:()=>''}});
  }""")
  for name in scripts:
   page.add_script_tag(content=(ROOT/name.split('?',1)[0]).read_text(encoding='utf-8'))
  assert page.locator('#bnavi-runtime-build').inner_text()=='v41',('startup failed',errors)
  page.evaluate("""() => {
    document.getElementById('start').value='34.40,132.45';
    document.getElementById('goal').value='33.92,132.07';
    state.via=[];
    state.activeRoutingVehicle=1;
    state.activeRoutingMode=1;
    state.activeRouteTuning=null;
    state.customRouting=false;
    const a=[[34.40,132.45],[34.20,132.27],[33.92,132.07]];
    const b=[[34.40,132.45],[34.11,132.19],[33.92,132.07]];
    const gpx='<gpx version="1.1"><trk><trkseg><trkpt lat="34.4" lon="132.45"/></trkseg></trk></gpx>';
    routeView('normal',[{type:'road',points:a,color:'#06799b',width:5}],gpx,'test A',{keepView:true});
    rememberComparedRoute();
    routePreferences=BNaviRouteTuning.normalizePreferences({coast:true});
    state.activeRouteTuning=BNaviRouteTuning.normalize({preferences:routePreferences},1);
    routeView('normal',[{type:'road',points:b,color:'#06799b',width:5}],gpx,'test B',{keepView:true});
    rememberComparedRoute();
  }""")
  assert page.locator('#route-compare-panel').is_visible()
  assert page.locator('.route-compare-item').count()==2
  panel=page.locator('#route-compare-panel')
  title=panel.locator('summary')
  assert not panel.evaluate('(el)=>el.open')
  assert '2件' in title.inner_text()
  assert page.locator('#route-compare-list').is_hidden()
  # Collapsing the comparison UI must not erase any route or map overlay.
  assert page.evaluate('map.paths.length')==2
  title.click()
  assert panel.evaluate('(el)=>el.open')
  assert page.locator('#route-compare-list').is_visible()
  title.click()
  assert not panel.evaluate('(el)=>el.open')
  assert page.evaluate('routeComparisonHistory.length')==2
  assert page.evaluate('map.paths.length')==2
  title.click()
  overlay=page.evaluate("""() => ({
   paths:map.paths.map(p=>({type:p.type,dash:p.dash,hasGpx:'gpx' in p,hasCues:'cues' in p})),
   active:routeComparisonActiveId,
   count:routeComparisonHistory.length
  })""")
  assert overlay['count']==2 and len(overlay['paths'])==2,overlay
  assert overlay['paths'][0]['type']=='compare'
  assert not overlay['paths'][0]['hasGpx'] and not overlay['paths'][0]['hasCues']
  assert overlay['paths'][1]['type']=='road'
  page.locator('#route-compare-overlay').uncheck()
  assert page.evaluate('map.paths.length')==1
  page.locator('#route-compare-overlay').check()
  assert page.evaluate('map.paths.length')==2
  page.locator('.route-compare-item button').first.click()
  chosen=page.evaluate("""() => ({
    lat:state.gpsPoints[1][0],prefs:currentPreferences(),
    via:state.via.length,count:routeComparisonHistory.length,
    roadSegments:state.routes.length,overlay:map.paths.length
  })""")
  assert chosen['lat']==34.20,chosen
  assert not chosen['prefs']['coast'],chosen
  assert chosen['count']==2 and chosen['overlay']==2,chosen
  # Changing options clears only the active calculation, not the 2 comparison routes.
  page.locator('#route-preference-toggle').click()
  page.locator('#route-backroad').check()
  assert page.evaluate('routeComparisonHistory.length')==2
  page.locator('#clear-route-plan').click()
  page.locator('#route-clear-dialog-confirm').click()
  assert page.evaluate('routeComparisonHistory.length')==2
  assert page.locator('#route-compare-panel').is_visible()
  assert page.locator('.route-compare-item').count()==2
  assert page.evaluate('state.routes.length')==0
  assert panel.evaluate('(el)=>el.open')
  page.locator('#route-compare-clear').click()
  assert page.evaluate('routeComparisonHistory.length')==0
  assert page.locator('#route-compare-panel').is_visible()
  assert 'まだ候補がありません' in page.locator('#route-compare-list').inner_text()
  title.click()
  assert not panel.evaluate('(el)=>el.open')
  assert '0件' in title.inner_text()
  title.click()
  # Large (unsampled) GPX geometry must be restored with original cue offsets.
  page.evaluate("""() => {
    document.querySelector('#start').value='34.40,132.45';
    document.querySelector('#goal').value='33.92,132.07';
    const large=Array.from({length:7200},(_,i)=>[34.4-i*.00005,132.45-i*.00004]);
    const small=[[34.4,132.45],[34.2,132.22],[33.92,132.07]];
    const gpx='<gpx xmlns="http://www.topografix.com/GPX/1/1"><rte><rtept lat="34.1" lon="132.1"><desc>右折</desc><extensions><offset>6500</offset></extensions></rtept></rte></gpx>';
    routeView('normal',[{type:'road',points:large,color:'#06799b',width:5}],gpx,'long',{keepView:true});
    rememberComparedRoute();
    routeView('normal',[{type:'road',points:small,color:'#06799b',width:5}],gpx,'short',{keepView:true});
    rememberComparedRoute();
  }""")
  checks=page.evaluate("""() => ({
    history:routeComparisonHistory.length,
    full:routeComparisonHistory[0].sections[0].points.length,
    map:state.routes[0].points.length,
    preview:map.paths.filter(x=>x.type==='compare').map(x=>x.points.length)
  })""")
  assert checks['history']==2 and checks['full']==7200,checks
  assert checks['preview'] and max(checks['preview'])<=1401,checks
  page.locator('.route-compare-item button').first.click()
  restored=page.evaluate("""() => ({
    gpsLength:state.gpsPoints.length,
    offset:state.turnCues[0]?.offset,
    storedLength:routeComparisonHistory[0].sections[0].points.length
  })""")
  assert restored=={'gpsLength':7200,'offset':6500,'storedLength':7200},restored
  assert not errors,('page JavaScript errors',width,errors)
  print('PASS route comparison and one-route guidance, viewport',width)
  page.close()
 browser.close()
