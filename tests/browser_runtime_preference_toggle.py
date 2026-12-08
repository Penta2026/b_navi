"""Browser smoke: app initializes, build label resolves and preference fold works."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
markup=(ROOT/'index.html').read_text(encoding='utf-8')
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
  assert page.locator('#bnavi-runtime-build').inner_text()=='v36',('runtime version did not initialize',width,errors)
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
  assert not errors,('JavaScript errors',width,errors)
  print('PASS v36 app initialized and preference panel opened/closed/restored:',width)
  page.close()
 browser.close()
