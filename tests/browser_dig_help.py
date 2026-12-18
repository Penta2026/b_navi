"""Exercise the real DIG mode switch and its accessible info dialog at phone/PC widths."""
from pathlib import Path
import re, os
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
html=(ROOT/'index.html').read_text()
scripts=re.findall(r'<script src="\./([^"]+)" defer></script>',html)
html=re.sub(r'<script\b[^>]*>[\s\S]*?</script>','',html)
html=re.sub(r'<link rel="stylesheet" href="[^"]+"\s*>','',html)
html=html.replace('</head>','<style>'+(ROOT/'style.css').read_text()+'</style></head>')
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,executable_path=os.environ.get('BNAVI_CHROMIUM') or None,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (320,390,720,1200):
  page=browser.new_page(viewport={'width':width,'height':850},locale='ja-JP')
  errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(html)
  page.evaluate("""() => {
   const saved={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>saved[k]||null,setItem:(k,v)=>saved[k]=String(v),removeItem:k=>delete saved[k]}});
   Object.defineProperty(navigator,'geolocation',{configurable:true,value:{watchPosition:()=>1,clearWatch:()=>{}}});
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{cancel(){},speak(){},getVoices(){return []}}});
   window.SpeechSynthesisUtterance=class{constructor(t){this.text=t}};
   window.fetch=async()=>({ok:false,status:503,json:async()=>[],text:async()=>'',headers:{get:()=>''}});
  }""")
  for script in scripts: page.add_script_tag(content=(ROOT/script.split('?',1)[0]).read_text())
  icon=page.locator('#dig-development-note')
  dlg=page.locator('#dig-help-dialog')
  assert icon.is_hidden() and dlg.is_hidden()
  page.locator('#journey-mode-toggle').click()
  assert icon.is_visible() and dlg.is_hidden(),(width,errors)
  assert '拠点へ帰着する周遊計画を準備できます' not in page.locator('body').inner_text()
  style=page.locator('#dig-style').input_value()
  icon.scroll_into_view_if_needed()
  box=icon.bounding_box()
  assert box and box['height']>=44 and box['x']>=0 and box['x']+box['width']<=width+1,(width,box)
  icon.click()
  assert dlg.is_visible() and '同じ拠点へ戻る' in dlg.inner_text()
  assert dlg.bounding_box()['width']<=width
  page.locator('#dig-help-close').click()
  assert dlg.is_hidden() and page.locator('#dig-style').input_value()==style
  icon.click();page.keyboard.press('Escape')
  assert dlg.is_hidden()
  page.locator('#journey-mode-toggle').click()
  assert icon.is_hidden()
  assert not errors,(width,errors)
  print('PASS DIG info dialog, mode switching, 44px touch target:',width)
  page.close()
 browser.close()
