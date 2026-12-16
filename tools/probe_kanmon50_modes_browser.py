import json
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
ROOT=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,locale='ja-JP',service_workers='block')
    errors=[]
    page.on('pageerror',lambda e: (errors.append(str(e)),print('PAGE ERROR',str(e),flush=True)))
    def assets(route):
        path=urlparse(route.request.url).path.removeprefix('/b_navi/').lstrip('/') or 'index.html'
        f=ROOT/path
        if f.is_file():
            mime={'js':'application/javascript','mjs':'application/javascript','html':'text/html','css':'text/css','json':'application/json','brf':'text/plain'}.get(f.suffix[1:])
            route.fulfill(path=f,content_type=mime)
        else: route.abort()
    page.route('https://penta2026.github.io/b_navi/**',assets)
    def response(r):
        if 'brouter.de/brouter' in r.url:
            print('HTTP',r.status,urlparse(r.url).path,flush=True)
            if r.status>=400:
                try: print('BODY',r.text()[:500],flush=True)
                except Exception: pass
    page.on('response',response)
    page.on('request',lambda r:print('BRF',r.url,flush=True) if '/profiles/' in r.url and r.url.endswith('.brf') else None)
    page.goto('https://penta2026.github.io/b_navi/',wait_until='domcontentloaded',timeout=45000)
    page.wait_for_function("document.querySelector('#bnavi-runtime-build')?.textContent.includes('15.6.20')",timeout=20000)
    page.evaluate("""() => {document.querySelector('#vehicle').value='0';document.querySelector('#vehicle').dispatchEvent(new Event('change'));document.querySelector('#mode').value='2';document.querySelector('#mode').dispatchEvent(new Event('change'));document.querySelector('#start').value='34.397,132.459';document.querySelector('#goal').value='33.883,130.875';state.via=[];}""")
    page.evaluate("document.querySelector('#calculate').click()")
    page.wait_for_function("!document.querySelector('#calculate').disabled",timeout=180000)
    result=page.evaluate("""() => ({message:document.querySelector('#message').textContent,routeType:state.routeType,sections:state.routes.map(s=>({type:s.type,points:s.points.length,gpx:!!s.gpx})),legs:state.islandLegs.map(s=>({points:s.points.length,cues:s.turnCues.length})),mainGpx:!!state.currentGpx})""")
    print('LIVE 50 KANMON',json.dumps(result,ensure_ascii=False),'ERRORS',errors,flush=True)
    assert result['routeType']=='kanmon50',result
    assert [s['type'] for s in result['sections']]==['road','walk','road'],result
    assert not result['sections'][1]['gpx'] and not result['mainGpx'],result
    assert len(result['legs'])==2 and all(s['points']>1 and s['cues']>0 for s in result['legs']),result
    assert not errors,errors
    browser.close()
