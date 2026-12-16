import json
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse,parse_qs
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,locale='ja-JP')
    errors=[]
    page.on('pageerror',lambda e: (errors.append(str(e)),print('PAGE ERROR',str(e),flush=True)))
    def response(r):
        if 'brouter.de/brouter' in r.url:
            print('HTTP',r.status,urlparse(r.url).path,flush=True)
            if r.status>=400:
                try: print('BODY',r.text()[:500],flush=True)
                except Exception: pass
    page.on('response',response)
    page.on('request',lambda r:print('PROFILE',r.url,flush=True) if '/profiles/' in r.url and r.url.endswith('.brf') else None)
    page.on('requestfailed',lambda r:print('FAILED',r.url.split('?')[0],r.failure,flush=True) if 'brouter.de/brouter' in r.url else None)
    page.goto('https://penta2026.github.io/b_navi/',wait_until='domcontentloaded',timeout=45000)
    page.wait_for_function("document.querySelector('#bnavi-runtime-build')?.textContent.includes('15.6.19')",timeout=20000)
    page.evaluate("""() => {document.querySelector('#vehicle').value='0';document.querySelector('#vehicle').dispatchEvent(new Event('change'));document.querySelector('#mode').value='1';document.querySelector('#mode').dispatchEvent(new Event('change'));document.querySelector('#start').value='34.397,132.459';document.querySelector('#goal').value='34.40631,132.476';state.via=[];}""")
    print('BEFORE',page.evaluate("""() => ({version:document.querySelector('#bnavi-runtime-build').textContent,vehicle:document.querySelector('#vehicle').value,mode:document.querySelector('#mode').value,publicRouter:usePublicBrouter(),journey:window.BNaviJourneyMode?.getMode(),preferences:currentPreferences()})"""),flush=True)
    page.evaluate("document.querySelector('#calculate').click()")
    page.wait_for_function("!document.querySelector('#calculate').disabled",timeout=90000)
    result=page.evaluate("""() => ({message:document.querySelector('#message').textContent,routeType:state.routeType,points:state.gpsPoints.length,sections:state.routes.length})""")
    print('RESULT',json.dumps(result,ensure_ascii=False),'ERRORS',errors,flush=True)
    assert result['points']>1 and result['sections']>0,result
    browser.close()
