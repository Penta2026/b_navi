"""Browser smoke: app initializes, build label resolves and preference fold works."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
markup=(ROOT/'index.html').read_text(encoding='utf-8')
version=re.search(r"const BNAVI_RUNNING_VERSION='([^']+)'",(ROOT/'app.js').read_text(encoding='utf-8')).group(1)
scripts=re.findall(r'<script src="\./([^"]+)" defer></script>',markup)
markup=re.sub(r'<script\s+src="\./[^"]+"\s+defer></script>','',markup)
markup=re.sub(r'<script\s+type="module"\s+src="\./[^"]+"\s*></script>','',markup)
# This is a DOM interaction test, not a network route test. Mock online resources.
with sync_playwright() as playwright:
 browser=playwright.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (390,1200):
  page=browser.new_page(viewport={'width':width,'height':850},locale='ja-JP')
  errors=[]
  page.on('pageerror',lambda error:errors.append(str(error)))
  page.set_content(markup)
  page.evaluate("""() => {
   const saved={};window.__bnaviSaved=saved;
   Object.defineProperty(window,'localStorage',{configurable:true,value:{
    getItem:key=>saved[key]||null,
    setItem:(key,value)=>saved[key]=String(value),
    removeItem:key=>delete saved[key]
   }});
   Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
    watchPosition:()=>1,clearWatch:()=>{}
   }});
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
    cancel(){},speak(){},getVoices(){return []}
   }});
   window.SpeechSynthesisUtterance=class{constructor(value){this.text=value}};
   window.fetch=async()=>({ok:false,status:503,json:async()=>[],text:async()=>'',headers:{get:()=>''}});
  }""")
  for script in scripts:
   page.add_script_tag(content=(ROOT/script.split('?',1)[0]).read_text(encoding='utf-8'))
  assert page.locator('#bnavi-runtime-build').inner_text()==version,('runtime version did not initialize',width,errors)
  assert page.locator('#journey-mode-description').is_hidden(),('obsolete header text visible',width)
  assert page.locator('.brand small').inner_text()==version,('header version not isolated',width)
  toggle=page.locator('#route-preference-toggle')
  panel=page.locator('#route-preference-body')
  assert toggle.get_attribute('aria-expanded')=='false',(width,errors)
  assert panel.is_hidden()
  toggle.click()
  assert toggle.get_attribute('aria-expanded')=='true',(width,errors)
  assert panel.is_visible(),('panel failed to open',width,errors)
  coast=page.locator('#route-coast')
  assert coast.is_visible()
  coast.check()
  assert coast.is_checked()
  toggle.click()
  assert panel.is_hidden()
  toggle.click()
  assert panel.is_visible() and coast.is_checked()
  # Full route clear must reset preferences even before any destination is set.
  page.locator('#vehicle').select_option('2')
  page.locator('#mode').select_option('1')
  page.locator('input[name="route-view"][value="distance"]').check()
  page.locator('input[name="route-ride"][value="cruise"]').check()
  page.locator('#cruise-width-select').select_option('onehalf')
  page.locator('#route-backroad').check()
  page.locator('#route-signal-ultra').check()
  assert page.locator('#route-coast').is_checked()
  prior=page.evaluate("currentPreferences()")
  assert prior['coast'] and prior['signalUltra'] and prior['backroad'] and prior['view']=='distance',prior
  page.locator('#clear-route-plan').click()
  dialog=page.locator('#route-clear-confirm-dialog')
  assert dialog.evaluate('(node)=>node.open'),('clear confirmation missing',width,errors)
  assert '追加オプション' in dialog.inner_text()
  page.locator('#route-clear-dialog-cancel').click()
  assert page.evaluate('currentPreferences()')==prior,('cancel mutated options',width,errors)
  page.locator('#clear-route-plan').click()
  page.locator('#route-clear-dialog-confirm').click()
  page.wait_for_function("""() => {
    const value=JSON.parse(localStorage.getItem('bnavi.pc.v1')||'null');
    return !!value && value.routePreferences && !value.routePreferences.coast
      && !value.routePreferences.signalUltra && !value.routePreferences.backroad
      && value.routePreferences.view==='normal' && value.routePreferences.ride==='normal';
  }""")
  value=page.evaluate('currentPreferences()')
  assert value=={'view':'normal','ride':'normal','cruiseWidth':'standard',
                'backroad':False,'coast':False,'signalUltra':False},value
  assert page.locator('#vehicle').input_value()=='2'
  assert page.locator('#mode').input_value()=='1'
  assert page.locator('#route-preference-body').is_hidden()
  assert '追加オプションなし' in page.locator('#route-preference-collapsed-summary').inner_text()
  toggle.click()
  assert page.locator('#route-preference-body').is_visible()
  assert not page.locator('#route-coast').is_checked()
  assert not page.locator('#route-backroad').is_checked()
  assert not page.locator('#route-signal-ultra').is_checked()
  assert page.locator('input[name="route-view"][value="normal"]').is_checked()
  assert page.locator('input[name="route-ride"][value="normal"]').is_checked()
  assert page.locator('#cruise-width-select').input_value()=='standard'
  assert not errors,('JavaScript errors',width,errors)
  print('PASS',version,'preference toggle and confirmed full-clear reset:',width)
  page.close()
 browser.close()
