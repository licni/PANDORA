#!/usr/bin/env python3
"""生物攝影棚（強制 WebGL2）：python3 tools/studio.py 物種,... [時段編號] [前綴]
地面生物放在海岸沙灘（平坦、少植物），其他生物放在海面上空 260 m（背景是天空）。
每個物種拍四個角度（左前、側面、右後高角度、頭部特寫），拼成一張 1280×720 存到 tools/shots/<前綴>_<物種>.png。
時段編號：1 日出 2 正午 3 黃昏 4 夜晚（預設 2）。"""
import sys, os, io
from playwright.sync_api import sync_playwright
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ids = sys.argv[1].split(','); mode = int(sys.argv[2]) if len(sys.argv) > 2 else 2; prefix = sys.argv[3] if len(sys.argv) > 3 else 'st'
VIEWS = [(.75, .18, 1.0), (1.57, .05, .9), (-2.3, .45, 1.0), (.35, .08, .42)]   # （相對方位角、俯角、距離倍率）
errs = []
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=['--use-gl=swiftshader', '--no-sandbox'])
    pg = b.new_page(viewport={'width': 960, 'height': 540})
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('file://' + os.path.join(ROOT, 'index.html') + '#gl2', wait_until='load', timeout=90000)
    pg.wait_for_selector('#go:not([disabled])', timeout=90000)
    pg.eval_on_selector('#go', 'el => el.click()'); pg.wait_for_timeout(3000); pg.keyboard.press('h')
    pg.evaluate('m => Sky.setMode(m)', mode)
    # 攝影棚個體：照常跑移動控制器與動畫（振翅、步態），但位置與朝向固定不動
    pg.evaluate('''() => { for (const k in LOCO) { const m = LOCO[k].move; LOCO[k].move = function (e, sp, dt) { const r = m.call(this, e, sp, dt); if (e.studio) { e.pos = e.studio.slice(); e.yaw = .4; e.pitch = 0; e.roll = 0; } return r; }; } }''')
    pg.wait_for_timeout(8000)
    for sid in ids:
        r = pg.evaluate('''id => { const sp = SPECIES[id]; let p;
          if (sp.loco === 'walk') { p = null; for (let k = 0; k < 400 && !p; k++) { const q = Fauna.habitatPoint('beach', POI.coast, 0, 500); if (q && q[1] > 1.2 && slopeAt(q[0], q[2]) < .12) p = q; } if (!p) p = [POI.coast[0], heightAt(POI.coast[0], POI.coast[2]), POI.coast[2]]; }
          else p = [POI.coast[0] - 300, 260, POI.coast[2]];
          for (const e of Fauna.ents.slice()) if (dist3(e.pos, p) < 60 + sp.size * 2) Fauna.remove(e);
          const e = Fauna.spawn(sp, p, { scale: 1, yaw: .4 }); e.ai = false; e.studio = p.slice(); window.__st = e;
          Cam.pos = [p[0] + 20, p[1] + 10, p[2] + 20]; return sp.loco + ' ' + p.map(x => x.toFixed(0)).join(','); }''', sid)
        tiles = []
        for k, (az, el, dm) in enumerate(VIEWS):
            pg.evaluate('''v => { const e = window.__st, sp = e.sp; e.pos = e.studio.slice(); if (sp.loco !== 'walk') { e.vel = scl(fwdOf(e.yaw), sp.mv.cruise || 1); e.spd = sp.mv.cruise || 1; }
              const s = Math.max(sp.size, sp.span || 0) * e.scale, d = (s * .85 + .9) * v[2], a = e.yaw + v[0];
              const c = [e.pos[0], e.pos[1] + sp.size * .22, e.pos[2]]; if (v[2] < .5) { const f = fwdOf(e.yaw); c[0] += f[0] * sp.size * .4; c[2] += f[2] * sp.size * .4; c[1] += sp.size * .1; }
              Cam.pos = [c[0] + Math.sin(a) * d * Math.cos(v[1]), c[1] + Math.sin(v[1]) * d, c[2] + Math.cos(a) * d * Math.cos(v[1])];
              const w = sub(c, Cam.pos); Cam.yaw = Math.atan2(-w[0], -w[2]); Cam.pitch = Math.atan2(w[1], Math.hypot(w[0], w[2])); Cam.vel = [0, 0, 0]; }''', [az, el, dm])
            pg.wait_for_timeout(6000 if k == 0 else 2500)
            pg.evaluate('''v => { const e = window.__st; e.pos = e.studio.slice(); }''', 0)
            tiles.append(Image.open(io.BytesIO(pg.screenshot(timeout=150000))).resize((640, 360)))
        im = Image.new('RGB', (1280, 720))
        for k, t in enumerate(tiles): im.paste(t, ((k % 2) * 640, (k // 2) * 360))
        out = os.path.join(ROOT, 'tools', 'shots', '%s_%s.png' % (prefix, sid)); im.save(out); print(sid, r, '->', out, flush=True)
        pg.evaluate('() => Fauna.remove(window.__st)')
    b.close()
print('ERRORS', len(errs)); [print(' -', e[:200]) for e in errs[:10]]
