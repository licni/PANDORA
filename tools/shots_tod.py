#!/usr/bin/env python3
"""依時段截圖（強制 WebGL2）：python3 tools/shots_tod.py [index.html] [時段編號,...] [前綴]
時段編號對應 TIME_MODES：0 自動 1 日出 2 正午 3 黃昏 4 夜晚 5 清晨。截圖存到 tools/shots/<前綴>_<編號>.png"""
import sys, os
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
target = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'index.html')
modes = [int(x) for x in (sys.argv[2] if len(sys.argv) > 2 else '0,3,4,2').split(',')]
prefix = sys.argv[3] if len(sys.argv) > 3 else 'tod'
setup = sys.argv[4] if len(sys.argv) > 4 else ''
os.makedirs(os.path.join(ROOT, 'tools', 'shots'), exist_ok=True)
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=['--use-gl=swiftshader', '--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append('pageerror: %s' % e))
    pg.goto('file://' + os.path.abspath(target) + '#gl2', wait_until='load', timeout=90000)
    pg.wait_for_selector('#go:not([disabled])', timeout=90000)
    pg.eval_on_selector('#go', 'el => el.click()')
    pg.wait_for_timeout(5000)
    pg.keyboard.press('h')
    if setup:
        pg.evaluate(setup)
    for m in modes:
        pg.evaluate('m => Sky.setMode(m)', m)
        pg.wait_for_timeout(7000)
        info = pg.evaluate('() => [Sky.timeStr(), Sky.glow.toFixed(2), Sky.expo.toFixed(2)]')
        out = os.path.join(ROOT, 'tools', 'shots', '%s_%d.png' % (prefix, m))
        pg.screenshot(path=out, timeout=120000)
        print(m, info, '->', out, flush=True)
    b.close()
print('ERRORS', len(errors))
for e in errors[:20]:
    print(' -', e[:300])
