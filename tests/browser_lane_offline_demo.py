"""Real Chromium OPFS + network-disabled synthetic demo; no actual speech or GPS."""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT)))
Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
  context=browser.new_context(service_workers='block')
  page=context.new_page()
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(f'http://127.0.0.1:{server.server_port}/lane-offline-demo.html')
  page.wait_for_function("typeof BNaviLaneOffline !== 'undefined' && !document.getElementById('start').disabled")
  requests=[];context.on('request',lambda r:requests.append(r.url))
  context.set_offline(True)
  page.click('#install')
  page.wait_for_function("document.querySelector('#status').textContent.startsWith('保存済み')")
  page.click('#start')
  page.wait_for_function("document.querySelector('#status').textContent.startsWith('デモ判定済み')")
  panel=page.locator('#lane-guidance-panel')
  assert not panel.is_visible()
  def move(d):
   page.evaluate("(d)=>{const e=document.querySelector('#distance');e.value=d;e.dispatchEvent(new Event('change'))}",d)
   page.wait_for_timeout(100)
  move(400)
  assert panel.is_visible()
  assert page.locator('.lane-match').count()==2
  page.check('#busy')
  move(250)
  assert page.locator('#voice-log li').count()==0
  page.uncheck('#busy')
  page.click('#tick')
  page.wait_for_function("document.querySelectorAll('#voice-log li').length===1")
  page.click('#tick')
  assert page.locator('#voice-log li').count()==1
  move(-20)
  assert not panel.is_visible()
  page.click('#stop')
  page.select_option('#vehicle','moped')
  page.select_option('#maneuver','right')
  page.click('#start')
  page.wait_for_function("document.querySelector('#status').textContent.startsWith('デモ判定済み')")
  move(250)
  assert '原付' in panel.inner_text()
  assert page.locator('.lane-match').count()==0
  assert '原付の右折方法' in page.locator('#voice-log').inner_text()
  page.click('#stop')
  assert not panel.is_visible()
  assert requests==[],requests
  assert errors==[],errors
  print('PASS real OPFS install/read, offline HUD, voice callback, moped and priority, zero requests after initial page load')
  browser.close()
finally:
 server.shutdown()
