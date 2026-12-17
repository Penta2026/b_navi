"""Actual Chromium modal test. Local source/data only, no route or sailing calls."""
from pathlib import Path
import json,re
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
markup=(ROOT/'index.html').read_text(encoding='utf-8')
markup=re.sub(r'<script\b[^>]*>.*?</script>','',markup,flags=re.S)
assets=['regional-shikoku.js','regional-route-plan.js','regional-gateways.js','regional-seto.js','regional-akashi.js','regional-e76.js','regional-crossing-choice.js','regional-ferry.js','regional-ferry-national-region.js','regional-ferry-port-road.js','regional-ferry-choice.js']
data={n:json.loads((ROOT/'data'/f'{n}.json').read_text(encoding='utf-8')) for n in ['regional_gateways','ferry_catalogue','ferry_national_catalogue','ferry_port_road_reference','ferry_port_road_audit','ferry_national_port_reference','ferry_national_port_audit','seto_ic_reference','akashi_ic_reference','e76_ic_reference']}
with sync_playwright() as pw:
 browser=pw.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in [390,1200]:
  page=browser.new_page(viewport={'width':width,'height':850},locale='ja-JP')
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content(markup)
  for name in assets:page.add_script_tag(content=(ROOT/name).read_text(encoding='utf-8'))
  page.evaluate("""data=>{window.data=data;window.BNaviRegionalPreview={enabled:()=>true,recordData:async()=>({catalogue:BNaviRegionalGateways.createCatalogue(data.regional_gateways),seto:data.seto_ic_reference,akashi:data.akashi_ic_reference,e76:data.e76_ic_reference})};window.localFetch=async url=>({ok:true,json:async()=>data[url.split('/').at(-1).replace('.json','')]});}""",data)
  page.evaluate("""()=>{window.pending=BNaviFerryChoice.request({points:[[40.8,140.75],[41.79,140.76]],vehicle:1,journey:'guide',style:'general'},{netFetch:localFetch});}""")
  dialog=page.locator('#ferry-confirm-dialog')
  dialog.wait_for(state='visible')
  assert page.locator('#ferry-confirm-normal').is_hidden()
  select=dialog.locator('select').first
  options=select.locator('option').evaluate_all('(nodes)=>nodes.map(n=>({value:n.value,text:n.textContent}))')
  seikan=next(x for x in options if 'aomori-hakodate-seikan' in x['value'])
  select.select_option(seikan['value'])
  assert page.locator('#ferry-confirm-accept').is_enabled(),options
  assert '青函' in dialog.inner_text()
  pending=next((x for x in options if '港接続未検証' in x['text']),None)
  if pending:
   select.select_option(pending['value']);assert page.locator('#ferry-confirm-accept').is_disabled()
  select.select_option(seikan['value']);page.locator('#ferry-confirm-accept').click()
  result=page.evaluate('()=>window.pending');assert result['kind']=='ferry-pending'
  assert result['choices'][0]['candidate']['legs'][0]['routeId']=='aomori-hakodate-seikan'
  assert dialog.is_hidden()
  page.evaluate("""()=>{window.pending=BNaviFerryChoice.request({points:[[38.03,138.4],[38.05,138.41]],vehicle:1,journey:'guide',style:'general'},{netFetch:localFetch});}""")
  assert page.evaluate('()=>window.pending')['kind']=='road'
  assert dialog.is_hidden()
  # Direct Kanmon: no dialog, and no irrelevant ferry choices.
  page.evaluate("""()=>{window.pending=BNaviFerryChoice.request({points:[[34.397,132.459],[33.883,130.875],[34.397,132.459]],vehicle:1,journey:'dig',style:'luxury'},{netFetch:localFetch});}""")
  assert page.evaluate('()=>window.pending')['kind']=='road'
  assert dialog.is_hidden()
  # Osaka waypoint: select the ferry only for Osaka -> Kitakyushu.
  page.evaluate("""()=>{window.pending=BNaviFerryChoice.request({points:[[34.397,132.459],[34.69,135.5],[33.883,130.875],[34.397,132.459]],vehicle:1,journey:'dig',style:'luxury'},{netFetch:localFetch});}""")
  dialog.wait_for(state='visible')
  selects=dialog.locator('select')
  assert selects.count()==2
  first=selects.nth(0)
  options=first.locator('option').evaluate_all('(nodes)=>nodes.map(n=>n.value)')
  ferry_id=next(v for v in options if 'osaka-shinmoji-cityline' in v)
  assert not any('yokosuka-shinmoji' in v for v in options)
  assert first.input_value()=='road'
  assert selects.nth(1).input_value()=='road'
  assert 'この区間はフェリーを使わない' in selects.nth(1).inner_text()
  assert page.locator('#ferry-confirm-normal').inner_text()=='全区間フェリーなし'
  assert page.locator('#ferry-confirm-accept').inner_text()=='区間ごとの選択で計算'
  first.select_option(ferry_id)
  assert selects.nth(1).input_value()=='road'
  assert page.locator('#ferry-confirm-accept').is_enabled()
  page.locator('#ferry-confirm-accept').click()
  result=page.evaluate('()=>window.pending')
  assert result['choices'][0]['index']==2 and result['choices'][0]['kind']=='ferry'
  assert result['choices'][1]['index']==3 and result['choices'][1]['kind']=='road'
  assert dialog.is_hidden()
  print('ROUTE_FIRST_FERRY_FILTER_PASS',width)
  assert not errors,(width,errors)
  print('NATIONAL_MODAL_PASS',width)
  page.close()
 browser.close()
