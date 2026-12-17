"""Verify settings updates with current and stale HTML at phone and desktop widths."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
markup=(ROOT/'index.html').read_text(encoding='utf-8')
css=(ROOT/'style.css').read_text(encoding='utf-8')
app=(ROOT/'app.js').read_text(encoding='utf-8')
version=re.search(r"const BNAVI_RUNNING_VERSION='([^']+)'",app).group(1)
updater=app[app.index('function bindAppUpdater(){'):app.index('\nbindAppUpdater();')]
header=re.search(r'<header class="topbar">[\s\S]*?</header>',markup).group()
dialog=re.search(r'<dialog id="settings-dialog"[\s\S]*?</dialog>',markup).group()
critical='\n'.join(re.findall(r'<style\b[^>]*>([\s\S]*?)</style>',markup))
with sync_playwright() as playwright:
    browser=playwright.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (320,360,390,720,1200):
        for stale in ([False,True] if width==360 else [False]):
            page=browser.new_page(viewport={'width':width,'height':850},locale='ja-JP')
            shell_header=re.sub(r'<button[^>]*id="bnavi-refresh-app"[^>]*>.*?</button>','',header) if stale else header
            page.set_content('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'\n'+critical+'</style>'+shell_header+dialog)
            page.add_script_tag(content="const $=id=>document.getElementById(id);const BNAVI_RUNNING_VERSION="+repr(version)+";const state={navActive:false};function setMessage(){};Object.defineProperty(navigator,'onLine',{configurable:true,value:false});"+updater+'\nbindAppUpdater();')
            for selector in ('#weather-toggle','#journey-mode-toggle','#settings-btn'):
                control=page.locator(selector);box=control.bounding_box()
                assert control.is_visible() and box and box['x']>=0 and box['x']+box['width']<=width+1,(width,stale,selector,box)
            assert page.locator('#bnavi-refresh-app').is_visible()==(width>800 and not stale),(width,stale)
            page.locator('#settings-dialog').evaluate('(node)=>node.showModal()')
            button=page.locator('#bnavi-settings-refresh-app')
            assert button.is_visible(),(width,stale)
            box=button.bounding_box()
            assert box and box['height']>=44 and box['x']>=0 and box['x']+box['width']<=width+1,(width,stale,box)
            assert version in page.locator('#bnavi-settings-current-version').inner_text()
            button.click()
            assert 'オフライン' in page.locator('#bnavi-settings-update-status').inner_text()
            print('PASS settings update',width,'stale header' if stale else 'current header')
            page.close()
    browser.close()
