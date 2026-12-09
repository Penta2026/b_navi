"""Regression: complete the REAL 'calculate()' path multiple times in a browser.
Substitute a synthetic legal-shaped BRouter *response*, not the app's calculation.
This catches cases where routeView succeeds but the comparison history is lost.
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
 page=browser.new_page(viewport={'width':1200,'height':900},locale='ja-JP')
 errors=[]; page.on('pageerror',lambda error:errors.append(str(error)))
 page.set_content(markup)
 page.evaluate("""() => {
  let store={};Object.defineProperty(window,'localStorage',{configurable:true,value:{
   getItem:k=>store[k]??null,setItem:(k,v)=>store[k]=String(v),removeItem:k=>delete store[k]
  }});
  window.fetch=async()=>({ok:false,status:503,text:async()=>'',json:async()=>[]});
 }""")
 for src in scripts:
  page.add_script_tag(content=(ROOT/src.split('?',1)[0]).read_text(encoding='utf-8'))
 page.evaluate("""() => {
  hostedOnPages=()=>true;
  const gpx='<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>'+
    '<trkpt lat="34.4" lon="132.45"/><trkpt lat="34.2" lon="132.25"/>'+
    '<trkpt lat="33.92" lon="132.07"/></trkseg></trk></gpx>';
  BNaviPublicBrouter.query=async (points,vehicle,mode)=>{
   const mid=[[34.4,132.45],[34.2-mode*.003,132.25-mode*.002],[33.92,132.07]];
   return {track:{points:mid,cues:[],meters:80000},gpx,profile:'mock-profile',elapsedMs:100,arrivalReview:null};
  };
  document.querySelector('#start').value='34.40000,132.45000';
  document.querySelector('#goal').value='33.92000,132.07000';
  document.querySelector('#vehicle').value='2';
  updateModes();
 }""")
 for n in range(3):
  if n:
   page.locator('#clear-route-plan').click()
   page.locator('#route-clear-dialog-confirm').click()
   assert page.evaluate('routeComparisonHistory.length')==n, 'route clear discarded comparisons'
   page.evaluate("""() => {
    document.querySelector('#start').value='34.40000,132.45000';
    document.querySelector('#goal').value='33.92000,132.07000';
   }""")
  page.evaluate(f"""() => {{document.querySelector('#mode').value=String({n});updatePolicy();}}""")
  page.evaluate("calculate()")
  obs=page.evaluate("""() => ({
   result:state.routeType,routeCount:state.routes.length,gpx:!!state.currentGpx,
   comparing:routeComparisonHistory.length,version:routePlanVersion,
   panelHidden:document.querySelector('#route-compare-panel').hidden,
   message:document.querySelector('#message')?.textContent,
   mode:state.activeRoutingMode
  })""")
  print('AFTER search',n,obs,flush=True)
  assert obs['comparing']==n+1,obs
  assert not obs['panelHidden'],obs
 assert not errors,errors
 browser.close()
