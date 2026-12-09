"""Live GitHub Pages smoke: HTTP response, actual running build and basic UI.
This is an unauthenticated fresh-client test; cannot inspect an existing user's PWA cache.
"""
import re
from urllib.request import Request,urlopen
from playwright.sync_api import sync_playwright

ROOT='https://penta2026.github.io/b_navi/'
EXPECTED='v37'
UA='B_Navi-live-health/1.0'
def get(url):
 with urlopen(Request(url,headers={'User-Agent':UA,'Cache-Control':'no-cache'}),timeout=25) as r:
  data=r.read().decode('utf-8','replace')
  print('HTTP',r.status,r.geturl(),len(data))
  return data
index=get(ROOT+'?live_health=20261209')
assert 'id="bnavi-runtime-build"' in index
match=re.search(r'./app.js\?v=([^"]+)',index)
assert match, 'app.js script missing from live HTML'
js=get(ROOT+'app.js?v='+match.group(1))
assert "BNAVI_RUNNING_VERSION='"+EXPECTED+"'" in js,'GitHub Pages serves unexpected app build'
assert "bindAppUpdater();" in js,'Runtime updater binding missing'
assert "function bindRoutePreferenceToggle()" in js
print('PASS public Pages HTTP and app JS version',EXPECTED)
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (390,1200):
  context=browser.new_context(viewport={'width':width,'height':850},locale='ja-JP')
  page=context.new_page()
  errors=[]
  page.on('pageerror',lambda error:errors.append(str(error)))
  page.goto(ROOT+'?live_health=20261209',wait_until='domcontentloaded',timeout=40000)
  page.locator('#bnavi-runtime-build').wait_for(state='visible',timeout=15000)
  page.wait_for_function("document.getElementById('bnavi-runtime-build').textContent==='v37'",timeout=15000)
  toggle=page.locator('#route-preference-toggle')
  toggle.click(timeout=10000)
  assert page.locator('#route-preference-body').is_visible()
  page.locator('#route-coast').check(timeout=10000)
  assert page.locator('#route-coast').is_checked()
  page.locator('#route-signal-ultra').check(timeout=10000)
  assert page.locator('#route-signal-ultra').is_checked()
  page.locator('#clear-route-plan').click(timeout=10000)
  d=page.locator('#route-clear-confirm-dialog')
  assert d.evaluate('(node)=>node.open')
  page.locator('#route-clear-dialog-confirm').click(timeout=10000)
  page.wait_for_function("!document.getElementById('route-coast').checked",timeout=10000)
  assert not page.locator('#route-signal-ultra').is_checked()
  print('PASS LIVE browser',width,'runtime=',page.locator('#bnavi-runtime-build').inner_text(),
   'map=',page.locator('#map-container').count(),'script errors=',errors[:4])
  assert not errors,'page scripts threw: '+str(errors)
  context.close()
 browser.close()
