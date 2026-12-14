"""Real Chromium, real bundled national files, actual service worker and offline reload."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
HTML="""<!doctype html><meta charset=utf-8>
<p id="offline-fuel-status"></p><input type="checkbox" data-offline-poi="fuel"><button id="offline-poi-clear">clear</button>
<div id="map" style="width:400px;height:400px"><svg width="400" height="400"></svg></div>
<script>
window.__bnaviMapCore={el:document.querySelector('#map'),svg:document.querySelector('svg'),zoom:14,bearing:0,screenPos(p){return p[0]>32&&p[0]<35&&p[1]>129&&p[1]<132?[100,100]:[-100,-100]}};
navigator.serviceWorker.register('/sw.js');
</script><script type="module" src="/offline-fuel.mjs?v=20261214-fuel-bundled-v1"></script>"""
class Handler(SimpleHTTPRequestHandler):
 def do_GET(self):
  if self.path in ('/','/index.html'):
   raw=HTML.encode();self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
  else:super().do_GET()
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT)))
Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
  context=browser.new_context()
  page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  url=f'http://127.0.0.1:{server.server_port}/'
  page.goto(url)
  page.wait_for_function("window.__bnaviFuelSnapshot?.mode==='bundled'",timeout=30000)
  assert page.evaluate('window.__bnaviOfflineFuelCount')==16496
  page.wait_for_function("!!navigator.serviceWorker.controller",timeout=60000)
  toggle=page.locator('[data-offline-poi=fuel]');toggle.check()
  page.wait_for_function('window.__bnaviOfflineFuelRendered>0')
  page.evaluate("""async()=>{const r=await navigator.storage.getDirectory();const app=await r.getDirectoryHandle('BikeNavigator',{create:true});const fuel=await app.getDirectoryHandle('fuel-stations',{create:true});const d=await fuel.getDirectoryHandle('kyushu',{create:true});const f=await d.getFileHandle('stations.json',{create:true});const w=await f.createWritable();await w.write('legacy sentinel');await w.close()}""")
  context.set_offline(True)
  page.reload()
  page.wait_for_function("window.__bnaviFuelSnapshot?.mode==='bundled'")
  assert page.evaluate('window.__bnaviOfflineFuelCount')==16496
  assert toggle.is_checked()
  page.wait_for_function('window.__bnaviOfflineFuelRendered>0')
  page.click('#offline-poi-clear')
  expect(toggle).not_to_be_checked()
  expect(page.locator('#bnavi-fuel-foreground image')).to_have_count(0)
  toggle.check()
  page.wait_for_function('window.__bnaviOfflineFuelRendered>0')
  assert page.evaluate("""async()=>{const r=await navigator.storage.getDirectory();return (await(await(await(await(await r.getDirectoryHandle('BikeNavigator')).getDirectoryHandle('fuel-stations')).getDirectoryHandle('kyushu')).getFileHandle('stations.json')).getFile()).text()}""")=='legacy sentinel'
  assert errors==[],errors
  print('PASS actual national snapshot, real service worker offline reload, visibility toggle, legacy OPFS untouched')
  browser.close()
finally:server.shutdown()
