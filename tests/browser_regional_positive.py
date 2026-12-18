"""Real Chromium + native IndexedDB, with archived routing and emulated GPS.
No public routing or map tile requests; no claim of physical device testing."""
from pathlib import Path
import json, threading, http.server, functools, sys, re
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
folder=Path(sys.argv[1])
def read(name): return json.loads((folder/(name+'.json')).read_text())
snapshot=read('dig-125-luxury-compact-snapshot')
snapshot['regionalPlan']=read('dig-125-luxury-compact-compiled')
record={'version':4,'kind':'regional-dig-planning','navigable':False,'crossing':'kanmon-road','snapshot':snapshot}
baseline={'snapshot':read('general-125-compact-snapshot')}
start=snapshot['results'][0]['result']['points'][0]
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}'
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
  for mobile in (False,True):
   context=browser.new_context(viewport={'width':390,'height':844} if mobile else {'width':1280,'height':800},is_mobile=mobile,has_touch=mobile,locale='ja-JP',service_workers='block',permissions=['geolocation'],geolocation={'latitude':start[0],'longitude':start[1],'accuracy':5})
   context.route('**/*',lambda route:route.continue_() if route.request.url.startswith(origin+'/') else route.abort())
   page=context.new_page()
   errors=[]
   page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(origin+'/index.html',wait_until='domcontentloaded')
   page.wait_for_function("window.BNaviJourneyMode && window.BNaviRegionalDigAdoption && window.BNaviMyRouteLibrary")
   assert page.evaluate('BNaviRegionalPreview.enabled()')
   version=re.search(r"const BNAVI_RUNNING_VERSION='([^']+)'",(ROOT/'app.js').read_text()).group(1)
   assert page.locator('#bnavi-runtime-build').inner_text()==version
   # Verify the public DIG help in the same real desktop/mobile browser.
   page.locator('#journey-mode-toggle').click()
   help_icon=page.locator('#dig-development-note')
   assert help_icon.is_visible() and page.locator('#dig-help-dialog').is_hidden()
   help_icon.click()
   assert page.locator('#dig-help-dialog').is_visible()
   page.locator('#dig-help-close').click()
   assert page.locator('#dig-help-dialog').is_hidden()
   page.locator('#journey-mode-toggle').click()
   assert help_icon.is_hidden()
   print('DIG_INFO_PASS='+str(mobile),flush=True)
   payload={'plan':record,'baseline':baseline['snapshot']}
   saved=page.evaluate("""async x=>{
    const deps=await BNaviRegionalPreview.recordData(),v=BNaviRegionalDigAdoption.adopt(x.plan,x.baseline,deps);
    const s=await BNaviMyRouteLibrary.save({name:'広域試験',vehicle:v.plan.vehicle,start:v.plan.stops[0].join(','),goal:v.plan.stops[0].join(','),via:v.plan.stops.slice(1,-1).map(p=>p.join(',')),route:{type:'dig-regional',sections:v.plan.sections.filter(s=>s.type==='road').map(s=>({type:'road',points:s.points})),regionalRecord:v.record}});
    localStorage.setItem('bnavi.regional-dig.adopted.v5',BNaviRegionalDigAdoption.encode(v.record,deps));return s.id;
   }""",payload)
   page.reload(wait_until='domcontentloaded')
   page.wait_for_function("window.BNaviJourneyMode && window.BNaviRegionalDigAdoption")
   result=page.evaluate("""async id=>{
    const deps=await BNaviRegionalPreview.recordData(),item=await BNaviMyRouteLibrary.get(id),v=BNaviRegionalDigAdoption.validate(item.route.regionalRecord,deps),local=BNaviRegionalDigAdoption.decode(localStorage.getItem('bnavi.regional-dig.adopted.v5'),deps);
    const session=BNaviRegionalDigAdoption.createSession(v.record,deps);
    const fix=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:8000,maximumAge:0}));
    session.observe(fix);const ready=session.snapshot().fixReady;
    session.action(true);const started=session.snapshot().status;session.stop();
    return {meters:v.plan.meters,localMeters:local.plan.meters,sections:item.route.sections.length,baseline:v.baseline.meters,ready,started,stopped:!session.snapshot().active};
   }""",saved)
   assert result=={'meters':47058,'localMeters':47058,'sections':6,'baseline':48207,'ready':True,'started':'road','stopped':True},result
   page.on('dialog',lambda d:d.accept())
   page.locator('#journey-mode-toggle').evaluate('(e)=>e.click()')
   page.locator('#dig-library').evaluate('(e)=>e.open=true')
   page.wait_for_function("(id)=>Array.from(document.querySelector('#dig-named-select').options).some(o=>o.value===id)",arg=saved)
   page.locator('#dig-named-select').select_option(saved)
   page.locator('#dig-named-load').evaluate('(e)=>e.click()')
   page.wait_for_function("document.getElementById('dig-adopt-status').textContent.includes('広域ルートを復元しました')")
   assert page.locator('#dig-vehicle').input_value()=='1'
   assert page.locator('#dig-style').input_value()=='luxury'
   # Record the real controller transition, not transient Japanese HUD text.
   page.evaluate("""()=>{
    const api=window.BNaviRegionalDigAdoption,create=api.createSession;
    window.__regionalStates=[];window.__regionalFixes=[];
    api.createSession=(record,deps,opts)=>{const s=create(record,deps,{...opts,onState:s=>{window.__regionalStates.push({status:s.status,notice:s.notice,fixReady:s.fixReady,active:s.active});opts.onState?.(s)}});const observe=s.observe;s.observe=p=>{window.__regionalFixes.push({timestamp:p.timestamp,latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy,speed:p.coords.speed,now:Date.now()});return observe(p)};return s};
   }""")
   page.get_by_role('button',name='区間別案内を開始',exact=True).evaluate('(e)=>e.click()')
   page.wait_for_function("window.BNaviRegionalRideSession?.active?.() && !document.getElementById('dig-regional-ride-next').disabled")
   page.locator('#dig-regional-ride-next').evaluate('(e)=>e.click()')
   try:
    page.wait_for_function("window.__regionalStates.some(s=>s.status==='road'&&s.active)",timeout=5000)
   except Exception:
    print('START_DIAGNOSTIC='+json.dumps(page.evaluate("""()=>({states:window.__regionalStates.slice(-20),fixes:window.__regionalFixes.slice(-20),hud:document.getElementById('dig-regional-ride-status').textContent,location:state.location,accuracy:state.gpsAccuracy,watch:state.watchId})""")),flush=True)
    raise
   page.locator('#dig-regional-ride-stop').evaluate('(e)=>e.click()')
   page.wait_for_function("!window.BNaviRegionalRideSession?.active?.() && state.watchId==null")
   page.locator('#dig-name').fill('広域125保存再試験')
   page.locator('#dig-named-save').evaluate('(e)=>e.click()')
   page.wait_for_function("document.getElementById('dig-adopt-status').textContent.includes('マイルート集に保存しました')")
   new_id=page.locator('#dig-named-select').input_value()
   assert new_id and new_id!=saved
   page.locator('#dig-named-delete').evaluate('(e)=>e.click()')
   page.wait_for_function("async id=>!(await BNaviMyRouteLibrary.get(id))",arg=new_id)
   assert not errors,errors
   print('BROWSER_ACCEPTANCE='+json.dumps({'viewport':'mobile' if mobile else 'desktop','nativeIndexedDB':True,'reload':True,'emulatedGPS':True,'positiveUIRestore':True,'UIStartStop':True,'UIResave':True,'deleted':True,**result}),flush=True)
   context.close()
  browser.close()
finally:
 server.shutdown()
