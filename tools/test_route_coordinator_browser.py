import json,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse,parse_qs
ROOT=Path(__file__).resolve().parents[1]
LIVE='live' in sys.argv
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1200,'height':900},locale='ja-JP',service_workers='block')
    errors=[]; calls=[]
    page.on('pageerror',lambda e: (errors.append(str(e)),print('PAGE ERROR',str(e),flush=True)))
    def assets(route):
        path=urlparse(route.request.url).path.removeprefix('/b_navi/').lstrip('/') or 'index.html'
        f=ROOT/path
        if f.is_file():
            mime={'js':'application/javascript','mjs':'application/javascript','html':'text/html','css':'text/css','json':'application/json','brf':'text/plain'}.get(f.suffix[1:])
            route.fulfill(path=f,content_type=mime)
        else: route.abort()
    def remote(route):
        u=urlparse(route.request.url);calls.append(u.path)
        if LIVE: return route.continue_()
        if u.path.endswith('/profile'): return route.fulfill(json={'id':'custom_browser_fixture'},headers={'Access-Control-Allow-Origin':'*'})
        points=[list(map(float,x.split(','))) for x in parse_qs(u.query)['lonlats'][0].split('|')]
        alt=int(parse_qs(u.query).get('alternativeidx',['0'])[0])
        # Pure test fixture; no real roads claimed. Fail optional candidate 2.
        if alt==1: return route.fulfill(status=400,body='operation killed by thread-priority-watchdog after 0 seconds',headers={'Access-Control-Allow-Origin':'*'})
        coords=points
        return route.fulfill(json={'type':'FeatureCollection','features':[{'geometry':{'type':'LineString','coordinates':coords},'properties':{'track-length':'3000','voicehints':[[1,2,0,0,0]]}}]},headers={'Access-Control-Allow-Origin':'*'})
    page.route('https://penta2026.github.io/b_navi/**',assets)
    page.route('https://brouter.de/brouter**',remote)
    page.on('response',lambda r:print('ROUTING HTTP',r.status,r.url.split('?')[0],flush=True) if 'brouter.de/brouter' in r.url else None)
    page.goto('https://penta2026.github.io/b_navi/',wait_until='domcontentloaded',timeout=45000)
    page.wait_for_function("document.querySelector('#bnavi-runtime-build')?.textContent.includes('15.6.19')",timeout=20000)
    page.locator('#vehicle').select_option('2');page.locator('#mode').select_option('1')
    page.evaluate("""() => {document.querySelector('#start').value='34.397,132.459';document.querySelector('#goal').value='34.40631,132.476';state.via=[];}""")
    page.locator('#calculate').click(timeout=5000)
    page.wait_for_function("!document.querySelector('#calculate').disabled",timeout=90000)
    guide=page.evaluate("""() => ({message:document.querySelector('#message').textContent,points:state.gpsPoints.length,sections:state.routes.length})""")
    print('GUIDE',json.dumps(guide,ensure_ascii=False),flush=True)
    assert guide['points']>1 and guide['sections']>0,guide
    if not LIVE:
        page.locator('#journey-mode-toggle').click()
        page.locator('#dig-vehicle').select_option('2');page.locator('#dig-style').select_option('smart')
        page.evaluate("""() => {document.querySelector('#start').value='34.397,132.459';state.via=['34.40631,132.476'];}""")
        page.locator('#dig-calculate').click()
        page.wait_for_function("!document.querySelector('#dig-calculate').disabled",timeout=90000)
        status=page.locator('#dig-candidate-status').inner_text()
        print('DIG',status,flush=True)
        assert page.locator('#dig-candidate-list button').count()==1,status
        assert '一部の追加計算は中断' in status,status
        page.locator('#journey-mode-toggle').click()
        assert page.evaluate('state.gpsPoints.length')==guide['points']
        print('GUIDE RESTORED; total router requests',len(calls),flush=True)
    assert not errors,errors
    browser.close()
