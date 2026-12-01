#!/usr/bin/env python3
"""PANDORA 打包工具：把 src/ 底下的模組化原始碼合併成單一 index.html。

用法：python3 build.py        只需要 Python 3，不需安裝任何套件。
順序：src/page/head.html → 所有 .js（依檔名開頭的數字排序，跨資料夾）→ src/page/tail.html
JS 檔共用同一個作用域（同一個 <script>），所以檔名的數字決定相依順序。
"""
import os, re, sys
ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'src')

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
    js = collect()
    for p in js:
        rel = os.path.relpath(p, ROOT).replace(os.sep, '/')
        parts.append('\n/* ════════ %s ════════ */\n' % rel + rd(p))
    parts.append(rd(os.path.join(SRC, 'page', 'tail.html')))
    out = ''.join(parts)
    if '</script' in ''.join(rd(p) for p in js):
        sys.exit('JS 原始碼內不可出現 </script')
    open(os.path.join(ROOT, 'index.html'), 'w', encoding='utf-8').write(out)
    print('index.html  %d 位元組  %d 個模組' % (len(out.encode('utf-8')), len(js)))

if __name__ == '__main__':
    main()
