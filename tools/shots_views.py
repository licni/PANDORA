#!/usr/bin/env python3
"""景觀視點 × 時段截圖（強制 WebGL2）：python3 tools/shots_views.py 視點編號,... 時段編號,... 前綴
視點編號為 VIEWPOINTS 索引（0 起算）；時段編號見 TIME_MODES。存到 tools/shots/<前綴>_v<視點>_<時段>.png"""
import sys, os
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
views = [int(x) for x in sys.argv[1].split(',')]
modes = [int(x) for x in sys.argv[2].split(',')]
prefix = sys.argv[3] if len(sys.argv) > 3 else 'view'
CAM = [float(x) for x in sys.argv[4].split(',')] if len(sys.argv) > 4 else None  # 選用：覆寫 yaw,pitch
os.makedirs(os.path.join(ROOT, 'tools', 'shots'), exist_ok=True)
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=['--use-gl=swiftshader', '--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append('pageerror: %s' % e))
    pg.goto('file://' + os.path.join(ROOT, 'index.html') + '#gl2', wait_until='load', timeout=90000)
    pg.wait_for_selector('#go:not([disabled])', timeout=90000)
    pg.eval_on_selector('#go', 'el => el.click()')
    pg.wait_for_timeout(4000)
    pg.keyboard.press('h')
    for v in views:
        pg.evaluate("v => { Player.goView(v); }", v)
        if CAM: pg.evaluate("c => { Cam.yaw = c[0]; Cam.pitch = c[1]; }", CAM)
        pg.wait_for_timeout(14000)
        for m in modes:
            pg.evaluate('m => Sky.setMode(m)', m)
            pg.wait_for_timeout(5000)
            out = os.path.join(ROOT, 'tools', 'shots', '%s_v%d_%d.png' % (prefix, v, m))
            pg.screenshot(path=out, timeout=150000)
            print(v, m, pg.evaluate('() => Sky.timeStr()'), '->', out, flush=True)
    b.close()
print('ERRORS', len(errors))
for e in errors[:20]: print(' -', e[:300])
