"""Chromium integration: static fuel GET, existing OPFS format and offline overlay."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
from datetime import datetime,timezone
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT)))
Thread(target=server.serve_forever,daemon=True).start()
html="""<!doctype html><meta charset=utf-8>
<select id="offline-fuel-region"><option value="kyushu">九州</option></select>
<button id="offline-fuel-download">保存</button><button id="offline-fuel-cancel" disabled>中断</button>
<progress id="offline-fuel-progress" max="1" value="0"></progress><p id="offline-fuel-status"></p>
<input type="checkbox" data-offline-poi="fuel" checked>
<div id="map" style="width:400px;height:400px"><svg width="400" height="400"></svg></div>
<script>
localStorage.setItem('bnavi.offlinePoiOptions.v2',JSON.stringify({fuel:true}));
let icon=false;
window.__bikeMap={on(){},isStyleLoaded(){return true},hasImage(){return icon},addImage(){icon=true},getLayer(){return null},getSource(){return null}};
window.__bnaviMapCore={el:document.querySelector('#map'),svg:document.querySelector('svg'),zoom:14,bearing:0,screenPos(){return [100,100]}};
</script><script type=module src="/offline-fuel.mjs"></script>"""
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
  context=browser.new_context(service_workers='block')
  page=context.new_page()
  url=f'http://127.0.0.1:{server.server_port}/fuel-test.html'
  page.route(url,lambda r:r.fulfill(status=200,content_type='text/html',body=html))
  stamp=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
  dataset=dict(version=1,region='kyushu',source='OpenStreetMap',license='ODbL-1.0',osmTimestamp=stamp,stations=[dict(id='node/1',lat=33.1,lon=130.1,name='試験スタンド')])
  calls=[];mode=['ok']
  def handle(r):
   calls.append((r.request.method,r.request.url))
   if mode[0]=='ok':r.fulfill(json=dataset,headers={'Access-Control-Allow-Origin':'*'})
   else:r.fulfill(status=502,body='bad gateway',headers={'Access-Control-Allow-Origin':'*'})
  page.route('https://raw.githubusercontent.com/Penta2026/b_navi/fuel-data/data/fuel/kyushu.json',handle)
  page.goto(url)
  expect(page.locator('#offline-fuel-status')).to_contain_text('未保存')
  assert not calls
  page.click('#offline-fuel-download')
  expect(page.locator('#offline-fuel-status')).to_contain_text('端末に保存')
  expect(page.locator('#offline-fuel-region option')).to_contain_text('【済】')
  assert len(calls)==1 and calls[0][0]=='GET',calls
  read="""async()=>{const root=await navigator.storage.getDirectory();const app=await root.getDirectoryHandle('BikeNavigator');const d=await(await app.getDirectoryHandle('fuel-stations')).getDirectoryHandle('kyushu');return (await(await d.getFileHandle('stations.json')).getFile()).text()}"""
  before=page.evaluate(read)
  assert '試験スタンド' in before
  expect(page.locator('#bnavi-fuel-foreground image')).to_have_count(1)
  mode[0]='fail'
  page.click('#offline-fuel-download')
  expect(page.locator('#offline-fuel-status')).to_contain_text('502')
  assert page.evaluate(read)==before
  assert len(calls)==2
  # Disable real networking and exercise the saved overlay again.
  context.set_offline(True)
  requests=[];context.on('request',lambda r:requests.append(r.url))
  page.evaluate("document.querySelector('[data-offline-poi=fuel]').dispatchEvent(new Event('change'));window.dispatchEvent(new Event('bnavi:offline-fuel-changed'))")
  expect(page.locator('#bnavi-fuel-foreground image')).to_have_count(1)
  assert page.evaluate(read)==before
  assert requests==[],requests
  print('PASS one static GET, real OPFS save, 502 preserves bytes, offline SVG overlay')
  browser.close()
finally:server.shutdown()
