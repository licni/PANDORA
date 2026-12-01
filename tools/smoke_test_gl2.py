#!/usr/bin/env python3
"""headless 煙霧測試（強制 WebGL2 備援，避開 headless SwiftShader 的 WebGPU 限制）"""
import sys, os
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
target = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'index.html')
wait_s = float(sys.argv[2]) if len(sys.argv) > 2 else 6.0
out_shot = sys.argv[3] if len(sys.argv) > 3 else os.path.join(ROOT, 'tools', 'shot_gl2.png')

errors = []
warnings = []
logs = []

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, args=[
        '--use-gl=swiftshader', '--no-sandbox',
    ])
    page = browser.new_page(viewport={'width': 1280, 'height': 720})

    def on_console(msg):
        t = msg.type
        txt = msg.text
        if t == 'error':
            errors.append(txt)
        elif t == 'warning':
            warnings.append(txt)
        else:
            logs.append(f'[{t}] {txt}')

    page.on('console', on_console)
    page.on('pageerror', lambda exc: errors.append(f'pageerror: {exc}'))

    url = 'file://' + os.path.abspath(target) + '#gl2'
    page.goto(url, wait_until='load', timeout=60000)
    page.wait_for_timeout(int(wait_s * 1000))

    try:
        page.wait_for_selector('#go:not([disabled])', timeout=60000)
        page.eval_on_selector('#go', 'el => el.click()')
        page.wait_for_timeout(5000)
        page.mouse.click(640, 360)
        page.wait_for_timeout(300)
        for k in ['w', 'a', 's', 'd', 'Space']:
            page.keyboard.down(k); page.wait_for_timeout(150); page.keyboard.up(k)
        page.wait_for_timeout(2000)
    except Exception as e:
        logs.append(f'[interact-skip] {e}')

    page.screenshot(path=out_shot, timeout=120000)
    browser.close()

print('=== ERRORS (%d) ===' % len(errors))
for e in errors[:60]:
    print(' -', e[:400])
print('=== WARNINGS (%d, 前20) ===' % len(warnings))
for w in warnings[:20]:
    print(' -', w[:300])
print('=== LOGS (後20) ===')
for l in logs[-20:]:
    print(' -', l[:300])
print('screenshot ->', out_shot)
sys.exit(1 if errors else 0)
