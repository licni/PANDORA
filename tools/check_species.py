#!/usr/bin/env python3
"""進入世界後，對指定物種逐一呼叫 Player.findSpecies 傳送到附近個體並截圖，
用來肉眼檢查 GLB 資產物種的模型、縮放與座騎掛點是否正常。
用法：python3 -I tools/check_species.py [index.html路徑] [物種id,物種id,...]"""
import sys, os, json
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
target = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'index.html') + '#gl2'
ids = sys.argv[2].split(',') if len(sys.argv) > 2 else ['hexsteed', 'tharel', 'sarnex', 'vaerun', 'veltharon']
outdir = os.path.join(ROOT, 'tools', 'shots')
os.makedirs(outdir, exist_ok=True)

errors = []
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    page.goto('file://' + os.path.abspath(target.split('#')[0]) + ('#' + target.split('#')[1] if '#' in target else ''), wait_until='load', timeout=60000)
    page.wait_for_selector('#go:not([disabled])', timeout=90000)
    page.eval_on_selector('#go', 'el => el.click()')
    page.wait_for_timeout(4000)
    page.keyboard.press('h')

    for sid in ids:
        res = page.evaluate('''(sid) => {
            const sp = SPECIES_LIST.find(s => s.id === sid);
            if (!sp) return { ok:false, msg:'找不到物種:' + sid };
            try {
                Player.findSpecies(sp, false);
                const cnt = Fauna.ents.filter(e => e.sp === sp).length;
                return { ok:true, cnt, name: sp.name, mode: Player.mode };
            } catch (e) { return { ok:false, msg: String(e && e.stack || e) }; }
        }''', sid)
        # 遠距傳送後地形串流在此沙箱軟體渲染下很慢（與資產無關的既有引擎特性），多等待幾秒
        page.wait_for_timeout(9000)
        print(sid, '->', json.dumps(res, ensure_ascii=False), flush=True)
        page.screenshot(path=os.path.join(outdir, sid + '.png'), timeout=60000)

    browser.close()

print('=== ERRORS (%d) ===' % len(errors))
for e in errors[:40]:
    print(' -', e[:400])
sys.exit(1 if errors else 0)
