"""Chromium: 126cc fasttravel resets all preferred options to standard.
The BRouter route is a mock; this does not certify real sea views or motorway access.
"""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
html=(ROOT/'index.html').read_text()
scripts=re.findall(r'<script src="\./([^"]+)" defer></script>',html)
html=re.sub(r'<script\s+src="\./[^"]+"\s+defer></script>','',html)
html=re.sub(r'<script\s+type="module"\s+src="\./[^"]+"\s*></script>','',html)
html=html.replace('<link rel="stylesheet" href="./style.css">','<style>'+(ROOT/'style.css').read_text()+'</style>')
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (390,1200):
  page=browser.new_page(viewport={'width':width,'height':850},locale='ja-JP')
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(html)
  page.evaluate('''() => {
   const storage={};window.__saved=storage;
   Object.defineProperty(window,'localStorage',{configurable:true,value:{
    getItem:k=>storage[k]||null,setItem:(k,v)=>storage[k]=String(v),removeItem:k=>delete storage[k]
   }});
   Object.defineProperty(window,'isSecureContext',{configurable:true,value:true});
   Object.defineProperty(navigator,'geolocation',{configurable:true,value:{watchPosition:()=>1,clearWatch:()=>{}}});
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{cancel(){},speak(){},getVoices(){return []}}});
   window.SpeechSynthesisUtterance=class{constructor(t){this.text=t}};
   window.fetch=async()=>({ok:false,status:503,json:async()=>[],text:async()=>'',headers:{get:()=>''}});
  }''')
  for filename in scripts:page.add_script_tag(content=(ROOT/filename.split('?',1)[0]).read_text())
  page.locator('#vehicle').select_option('2')
  page.locator('#mode').select_option('1')
  panel=page.locator('#custom-route-panel')
  assert panel.is_visible(),width
  page.locator('#route-preference-toggle').click()
  page.locator('#route-coast').check()
  page.locator('#route-backroad').check()
  page.locator('input[name="route-view"][value="scenic"]').check()
  page.locator('input[name="route-ride"][value="cruise"]').check()
  page.locator('#cruise-width-select').select_option('two')
  page.locator('#route-signal-ultra').check()
  chosen=page.evaluate('currentPreferences()')
  assert chosen['backroad'] and chosen['coast'] and chosen['signalUltra'],chosen
  page.locator('#mode').select_option('3')
  assert panel.is_hidden(),width
  assert page.locator('#fasttravel-standard-note').is_visible(),width
  policy=page.locator('#route-policy').text_content()
  assert '高速' in policy,policy
  defaults={'view':'normal','ride':'normal','cruiseWidth':'standard',
            'backroad':False,'coast':False,'signalUltra':False}
  assert page.evaluate('currentPreferences()')==defaults
  assert page.evaluate("JSON.parse(localStorage.getItem('bnavi.pc.v1')).routePreferences")==defaults
  page.evaluate('''() => {
   window.hostedOnPages=()=>true; // Test as a public GitHub Pages PWA, not about:blank.
   BNaviFerryChoice.request=async()=>({kind:'road'});
   BNaviRegionalPreview.enabled=()=>false;
   const start=document.querySelector('#start'),goal=document.querySelector('#goal');
   start.value='34.39734,132.45939';goal.value='34.40631,132.47600';
   window.__queries=[];
   BNaviPublicBrouter.query=async(points,vehicle,mode,net,progress,custom)=>{
    window.__queries.push({vehicle,mode,custom,points});
    return {
     profile:'fast-travel-mock',elapsedMs:100,
     track:{points:points.map(x=>x.slice()),cues:[],meters:2500},
     gpx:BNaviPublicBrouter.gpxFromTrack({points:points.map(x=>x.slice()),cues:[]},'test')
    };
   };
  }''')
  page.locator('#calculate').click()
  page.wait_for_function('window.__queries.length===1 && !document.querySelector("#calculate").disabled')
  query=page.evaluate('''() => ({
    calls:window.__queries,
    mode:state.activeRoutingMode,
    setting:state.activeRouteTuning,
    status:document.querySelector('#message').textContent
  })''')
  assert len(query['calls'])==1,('query not performed',width,query)
  assert query['calls'][0]['mode']==3 and str(query['calls'][0]['vehicle'])=='2',query
  assert query['calls'][0]['custom'] is None,query
  assert query['setting'] is None,query
  page.locator('#mode').select_option('1')
  assert panel.is_visible(),width
  assert page.evaluate('currentPreferences()')==defaults
  page.locator('#route-backroad').check()
  assert page.evaluate('currentPreferences()')['backroad']
  page.locator('#vehicle').select_option('1')
  assert all(x.get_attribute('value')!='3' for x in page.locator('#mode option').all()),width
  assert not errors,('page script errors',width,errors)
  print('PASS FAST 126cc standard-only query and ordinary options restored to defaults:',width)
  page.close()
 browser.close()
