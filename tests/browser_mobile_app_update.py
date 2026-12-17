"""Check the real B_Navi header and stylesheet at desktop and phone widths."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
markup=(ROOT/'index.html').read_text(encoding='utf-8')
css=(ROOT/'style.css').read_text(encoding='utf-8')
header=re.search(r'<header class="topbar">[\s\S]*?</header>',markup).group()
critical='\n'.join(re.findall(r'<style\b[^>]*>([\s\S]*?)</style>',markup))
with sync_playwright() as playwright:
    browser=playwright.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (320,360,390,720,1200):
        page=browser.new_page(viewport={'width':width,'height':850},locale='ja-JP')
        page.set_content('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'\n'+critical+'</style>'+header)
        for text in ('↻ 更新','↻ 新版あり'):
            page.locator('#bnavi-refresh-app').evaluate('(node,text)=>node.textContent=text',text)
            for selector in ('#bnavi-refresh-app','#weather-toggle','#journey-mode-toggle','#settings-btn'):
                button=page.locator(selector)
                box=button.bounding_box()
                assert box and box['width']>0 and box['x']>=0 and box['x']+box['width']<=width+1,(width,text,selector,box)
                assert button.is_visible(),(width,text,selector)
        print('PASS mobile update header',width)
        page.close()
    browser.close()
