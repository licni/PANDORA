#!/usr/bin/env python3
"""生物特寫截圖（強制 WebGL2）：python3 tools/closeup.py 物種,... [時段編號] [前綴]
傳送到最近的個體，相機放在牠側前方約 2.2 倍體長處看向牠。存到 tools/shots/<前綴>_<物種>.png"""
import sys, os
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ids = sys.argv[1].split(','); mode = int(sys.argv[2]) if len(sys.argv) > 2 else -1; prefix = sys.argv[3] if len(sys.argv) > 3 else 'cu'
errs = []
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=['--use-gl=swiftshader', '--no-sandbox'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('file://' + os.path.join(ROOT, 'index.html') + '#gl2', wait_until='load', timeout=90000)
    pg.wait_for_selector('#go:not([disabled])', timeout=90000)
    pg.eval_on_selector('#go', 'el => el.click()'); pg.wait_for_timeout(3000); pg.keyboard.press('h')
    if mode >= 0: pg.evaluate('m => Sky.setMode(m)', mode)
    for sid in ids:
        r = pg.evaluate('''id => { const sp = SPECIES[id]; Player.findSpecies(sp, false);
          let best = null, bd = 1e9; for (const e of Fauna.ents) if (e.sp === sp) { const d = dist3(e.pos, Cam.pos); if (d < bd) { bd = d; best = e; } }
          if (!best) return 'none'; window.__cuE = best; return 'ok ' + bd.toFixed(0); }''', sid)
        for k in range(4):
            pg.wait_for_timeout(4000)
            pg.evaluate('''() => { const e = window.__cuE; if (!e) return; const s = e.sp.size * e.scale, f = fwdOf(e.yaw);
              const side = [f[2], 0, -f[0]]; const d = Math.max(s * 2.2, 1.2);
              Cam.pos = [e.pos[0] + f[0] * d * .7 + side[0] * d * .7, e.pos[1] + s * .45 + .3, e.pos[2] + f[2] * d * .7 + side[2] * d * .7];
              const v = sub([e.pos[0], e.pos[1] + s * .25, e.pos[2]], Cam.pos); Cam.yaw = Math.atan2(-v[0], -v[2]); Cam.pitch = Math.atan2(v[1], Math.hypot(v[0], v[2])); Cam.vel = [0, 0, 0]; }''')
        out = os.path.join(ROOT, 'tools', 'shots', '%s_%s.png' % (prefix, sid))
        pg.screenshot(path=out, timeout=150000); print(sid, r, '->', out, flush=True)
    b.close()
print('ERRORS', len(errs)); [print(' -', e[:200]) for e in errs[:10]]
