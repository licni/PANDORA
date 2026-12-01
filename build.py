#!/usr/bin/env python3
"""PANDORA 打包工具：把 src/ 底下的模組化原始碼合併成單一 index.html。

用法：python3 build.py        只需要 Python 3，不需安裝任何套件。
順序：src/page/head.html → 所有 .js（依檔名開頭的數字排序，跨資料夾）→ src/page/tail.html
JS 檔共用同一個作用域（同一個 <script>），所以檔名的數字決定相依順序。
"""
import os, re, sys, json, base64
ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'src')
ASSET_DIR = os.path.join(ROOT, 'assets', 'pgb')

def collect_assets():
    """掃描 assets/pgb/{fauna,flora,terrain}/*.pgb，base64 編碼成一個 id→字串 的表。"""
    out = {}
    if not os.path.isdir(ASSET_DIR):
        return out
    for cat in sorted(os.listdir(ASSET_DIR)):
        cd = os.path.join(ASSET_DIR, cat)
        if not os.path.isdir(cd):
            continue
        for f in sorted(os.listdir(cd)):
            if not f.endswith('.pgb'):
                continue
            with open(os.path.join(cd, f), 'rb') as fh:
                out[f[:-4]] = base64.b64encode(fh.read()).decode('ascii')
    return out

def collect():
    files = []
    for d, _, fs in os.walk(SRC):
        for f in fs:
            if f.endswith('.js'):
                m = re.match(r'(\d+)_', f)
                if not m:
                    sys.exit('檔名需以數字開頭：' + os.path.join(d, f))
                files.append((int(m.group(1)), f, os.path.join(d, f)))
    files.sort()
    seen = {}
    for n, f, p in files:
        if n in seen:
            sys.exit('檔名編號重複：%s 與 %s' % (seen[n], p))
        seen[n] = p
    return [p for _, _, p in files]

def main():
    rd = lambda p: open(p, encoding='utf-8').read()
    parts = [rd(os.path.join(SRC, 'page', 'head.html'))]
    assets = collect_assets()
    asset_js = 'const PGB_DATA = {\n' + ',\n'.join('  %s: "%s"' % (json.dumps(k), v) for k, v in assets.items()) + '\n};\n'
    parts.append('\n/* ════════ assets/pgb（%d 個資產，base64 內嵌） ════════ */\n' % len(assets) + asset_js)
    js = collect()
    for p in js:
        rel = os.path.relpath(p, ROOT).replace(os.sep, '/')
        parts.append('\n/* ════════ %s ════════ */\n' % rel + rd(p))
    parts.append(rd(os.path.join(SRC, 'page', 'tail.html')))
    out = ''.join(parts)
    if '</script' in ''.join(rd(p) for p in js):
        sys.exit('JS 原始碼內不可出現 </script')
    open(os.path.join(ROOT, 'index.html'), 'w', encoding='utf-8').write(out)
    print('index.html  %d 位元組  %d 個模組  %d 個內嵌資產' % (len(out.encode('utf-8')), len(js), len(assets)))

if __name__ == '__main__':
    main()
