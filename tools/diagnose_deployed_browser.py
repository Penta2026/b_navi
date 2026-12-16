import json
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1200,'height':900},locale='ja-JP')
    errors=[]
    page.on('pageerror',lambda e: (errors.append(str(e)),print('PAGE ERROR',str(e),flush=True)))
    def response(r):
        if 'brouter.de/brouter' in r.url or 'routing.openstreetmap.de' in r.url:
            print('BROWSER ROUTING HTTP',r.status,r.url.split('?')[0],flush=True)
            if r.status>=400:
                try: print('BROWSER ERROR BODY',r.text()[:300],flush=True)
                except Exception: pass
    page.on('response',response)
    page.on('requestfailed',lambda r: print('BROWSER REQUEST FAILED',r.url.split('?')[0],r.failure,flush=True) if 'brouter.de/brouter' in r.url else None)
    page.goto('https://penta2026.github.io/b_navi/',wait_until='domcontentloaded',timeout=45000)
    page.wait_for_function("document.querySelector('#bnavi-runtime-build')?.textContent.includes('15.6.')",timeout=20000)
    print('BROWSER VERSION',page.locator('#bnavi-runtime-build').inner_text(),flush=True)
    page.locator('#vehicle').select_option('2')
    page.locator('#mode').select_option('1')
    page.evaluate("""() => {document.querySelector('#start').value='34.397,132.459';document.querySelector('#goal').value='34.40631,132.476';state.via=[];}""")
    print('BROWSER BEFORE',page.evaluate("""() => ({mode:window.BNaviJourneyMode?.getMode(),publicRouter:usePublicBrouter(),disabled:document.querySelector('#calculate').disabled})"""),flush=True)
    page.locator('#calculate').click(timeout=5000)
    page.wait_for_function("!document.querySelector('#calculate').disabled",timeout=90000)
    result=page.evaluate("""() => ({message:document.querySelector('#message').textContent,routeType:state.routeType,points:state.gpsPoints.length,sections:state.routes.length})""")
    print('BROWSER RESULT',json.dumps(result,ensure_ascii=False),flush=True)
    print('BROWSER ERRORS',errors,flush=True)
    assert result['points']>1 and result['sections']>0, result
    browser.close()
