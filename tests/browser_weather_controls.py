"""Diagnostic: actual browser on current public release; no private device cache access."""
from urllib.request import Request,urlopen
from pathlib import Path
from playwright.sync_api import sync_playwright
import re
URL='https://penta2026.github.io/b_navi/?weather_controls_check=20261213'
ROOT=Path(__file__).resolve().parents[1]
html=(ROOT/'index.html').read_text()
scripts=re.findall(r'<script src="\./([^"]+)" defer></script>',html)
offline=re.sub(r'<script\s+src="\./[^"]+"\s+defer></script>','',html)
offline=re.sub(r'<script\s+type="module"\s+src="\./[^"]+"\s*></script>','',offline)
offline=re.sub(r'<link rel="stylesheet" href="\./style\.css[^"]*">','',offline)
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (320,360,390,1200):
  page=browser.new_page(viewport={'width':width,'height':850},locale='ja-JP')
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(offline)
  page.add_style_tag(content=(ROOT/'style.css').read_text())
  page.evaluate("""() => {
   const storage={};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>storage[k]||null,setItem:(k,v)=>storage[k]=String(v),removeItem:k=>delete storage[k]}});
   window.fetch=async()=>({ok:false,status:503,json:async()=>[],text:async()=>'',headers:{get:()=>''}});
  }""")
  for name in scripts:page.add_script_tag(content=(ROOT/name.split('?')[0]).read_text())
  def check(id):
   loc=page.locator('#'+id);rect=loc.bounding_box()
   assert loc.is_visible() and rect and rect['x']>=0 and rect['x']+rect['width']<=width+1,(width,id,rect)
   return rect
  print('LOCAL',width,'weather',check('weather-toggle'),'umbrella',check('map-weather-radar-toggle'),'errors',errors)
  page.locator('#weather-toggle').click();assert page.locator('#weather-panel').is_visible()
  page.locator('#weather-close').click()
  page.locator('#map-weather-radar-toggle').click();assert page.locator('#map-rain-avoid').is_visible()
  page.locator('#map-weather-radar-toggle').click();assert not page.locator('#map-rain-avoid').is_visible()
  page.locator('#journey-mode-toggle').click();check('weather-toggle');check('map-weather-radar-toggle')
  assert not errors,errors
  assert page.locator('#bnavi-runtime-build').inner_text()=='v56-dev15.6.8'
  print('PASS buttons and actual click, guide/DIG',width)
  page.close()
 # Public delivery check is independent of existing PWA caches.
 try:
  with urlopen(Request(URL,headers={'Cache-Control':'no-cache'}),timeout=20) as r:
   text=r.read().decode('utf-8','replace')
   print('PUBLIC HTTP',r.status,'weather=', 'id="weather-toggle"' in text,'umbrella=', 'id="map-weather-radar-toggle"' in text,'version=',re.findall(r'id="bnavi-runtime-build">([^<]+)',text))
   assert 'id="weather-toggle"' in text and 'id="map-weather-radar-toggle"' in text
  page=browser.new_page(viewport={'width':360,'height':850},locale='ja-JP')
  page.goto(URL,wait_until='domcontentloaded',timeout=25000)
  for id in ('weather-toggle','map-weather-radar-toggle'):
   assert page.locator('#'+id).is_visible(),id
  print('PASS public 360px fresh browser buttons',page.locator('#bnavi-runtime-build').inner_text())
 except Exception as e:
  print('PUBLIC CHECK NOT VERIFIED:',repr(e));raise
 browser.close()
