"""Chromium layout test for actual lane HUD markup/CSS, with synthetic lane records."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
html=(ROOT/'index.html').read_text()
html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S)
html=re.sub(r'<link\b[^>]*rel="stylesheet"[^>]*>','',html)
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for w in (320,360,390,1200):
  page=browser.new_page(viewport={'width':w,'height':850})
  page.set_content(html)
  page.add_style_tag(content=(ROOT/'style.css').read_text())
  for n in ['lane-junction-core','lane-data','lane-rules-core','lane-voice','lane-panel']:
   page.add_script_tag(content=(ROOT/(n+'.js')).read_text())
  page.evaluate("""() => {
   document.body.classList.add('navigation-active');
   document.getElementById('navigation-hud').hidden=false;
   document.getElementById('navigation-quickbar').hidden=false;
   document.getElementById('nav-start-quick').hidden=true;
   document.getElementById('nav-stop-quick').hidden=false;
   const panel=document.getElementById('lane-guidance-panel');
   const candidate={distanceMeters:300,maneuver:'through'};
   const lanes=[['left'],['through'],['through','right'],['right']].map((turns,i)=>({index:i+1,turns,access:'unknown'}));
   const rules={state:'reference',lanes,compatible:[2,3],boundaries:[{leftLane:1,rightLane:2,leftToRight:false,rightToLeft:false}]};
   BNaviLanePanel.render(panel,BNaviLanePanel.model(candidate,rules,{dataAt:'2026-12-13T00:00:00Z'}));
  }""")
  panel=page.locator('#lane-guidance-panel')
  assert panel.is_visible()
  assert page.locator('.lane-panel-cell').count()==4
  assert page.locator('.lane-match').count()==2
  assert page.locator('#map-weather-radar-toggle').is_visible()
  assert page.locator('#nav-detour').is_visible()
  b=panel.bounding_box();h=page.locator('#navigation-hud').bounding_box();quick=page.locator('#navigation-quickbar').bounding_box();controls=page.locator('#map-controls').bounding_box()
  assert b['x']>=0 and b['x']+b['width']<=w+1,(w,b)
  assert h['y']>=controls['y']+controls['height'] and h['y']+h['height']<=quick['y']+1,(w,h,quick,controls)
  page.evaluate("BNaviLanePanel.render(document.getElementById('lane-guidance-panel'),null)")
  assert not panel.is_visible()
  print('PASS real HUD layout + rain and detour controls',w)
  page.close()
 browser.close()
