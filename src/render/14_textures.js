/* ───────── render：程序化貼圖 ─────────
   tNoise：256² 可平鋪數值噪聲（四通道不同頻率）
   tRock ：512² 岩石細節（rg 坡度、b 高度、a 色斑）——沿用 Ocean 的做法
   tCaus ：128×128×24 可循環的折射焦散（沿用 Ocean 的 makeCaustics）
   tAtlas：1024² 植物圖集（4×4 格，r 亮度細節、g 葉脈／發光遮罩、b 厚度、a 透明度） */
function tileNoise(period, seed) {
  const r = mulberry(seed), g = new Float32Array(period * period); for (let i = 0; i < g.length; i++) g[i] = r();
  return function (u, v) {
    const x = u * period, y = v * period; let xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; xi = ((xi % period) + period) % period; yi = ((yi % period) + period) % period;
    const x1 = (xi + 1) % period, y1 = (yi + 1) % period; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = g[yi * period + xi], b = g[yi * period + x1], c = g[y1 * period + xi], d = g[y1 * period + x1]; return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}
function makeCaustics(S, F, D, NW, seed) {
  const SS = 2, M = S * SS, TB = 4096, ct = new Float32Array(TB);
  for (let i = 0; i < TB; i++) ct[i] = Math.cos(i / TB * TAU);
  const r = mulberry(seed), W = [];
  while (W.length < NW) {
    const kx = Math.round((r() * 2 - 1) * 7), ky = Math.round((r() * 2 - 1) * 7), k = Math.hypot(kx, ky); if (k < 1.9 || k > 7.5) continue;
    const a = Math.pow(k, -1.15); W.push({ kx, ky, ax: a * kx / k, ay: a * ky / k, w: (r() < .5 ? -1 : 1) * Math.max(1, Math.round(Math.sqrt(k) * .8)), ph: r() });
  }
  const out = new Uint8Array(S * S * F), acc = new Float32Array(S * S), gx = new Float32Array(M * M), gy = new Float32Array(M * M), st = TB / M;
  for (let f = 0; f < F; f++) {
    gx.fill(0); gy.fill(0);
    for (const w of W) {
      const off = Math.round((.5 * (w.kx + w.ky) / M + w.w * f / F + w.ph) * TB), dk = (w.kx * st) & 4095;
      for (let j = 0; j < M; j++) { let idx = (w.ky * j * st + off) & 4095; const o = j * M; for (let i = 0; i < M; i++) { const c = ct[idx]; gx[o + i] += w.ax * c; gy[o + i] += w.ay * c; idx = (idx + dk) & 4095; } }
    }
    acc.fill(0);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const o = j * M + i, x = (i + .5) / SS + gx[o] * D * S - .5, y = (j + .5) / SS + gy[o] * D * S - .5;
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, x0 = ((xi % S) + S) % S, y0 = ((yi % S) + S) % S, x1 = (x0 + 1) % S, y1 = (y0 + 1) % S;
      acc[y0 * S + x0] += (1 - fx) * (1 - fy); acc[y0 * S + x1] += fx * (1 - fy); acc[y1 * S + x0] += (1 - fx) * fy; acc[y1 * S + x1] += fx * fy;
    }
    const k = 255 * .25 / (SS * SS), b = f * S * S; for (let i = 0; i < S * S; i++) { const v = acc[i] * k; out[b + i] = v > 255 ? 255 : v; }
  }
  return out;
}
function makeNoiseTex() {
  const S = 256, d = new Uint8Array(S * S * 4);
  const ch = [[8, 16, 32, 64], [4, 8, 16, 32], [16, 32, 64, 128], [32, 64, 128, 256]].map((ps, c) => ps.map((p, k) => tileNoise(p, 31 + c * 10 + k)));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, o = (y * S + x) * 4;
    for (let c = 0; c < 4; c++) { const n = ch[c]; d[o + c] = clamp((n[0](u, v) * .5 + n[1](u, v) * .26 + n[2](u, v) * .15 + n[3](u, v) * .09) * 255, 0, 255); }
  }
  return d;
}
function makeRockTex() {
  const S = 512, h = new Float32Array(S * S), d = new Uint8Array(S * S * 4);
  const oc = [tileNoise(4, 61), tileNoise(8, 62), tileNoise(16, 63), tileNoise(32, 64), tileNoise(64, 65), tileNoise(128, 66)], am = [.38, .26, .17, .10, .06, .03], mo = [tileNoise(3, 71), tileNoise(7, 72), tileNoise(15, 73)];
  let lo = 9, hi = -9;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x / S, v = y / S; let s = 0; for (let k = 0; k < 6; k++) { const n = oc[k](u, v); s += am[k] * (k < 4 ? 1 - Math.abs(2 * n - 1) : n); } h[y * S + x] = s; lo = Math.min(lo, s); hi = Math.max(hi, s); }
  for (let i = 0; i < S * S; i++) h[i] = (h[i] - lo) / (hi - lo);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4, u = x / S, v = y / S;
    const gx = (h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S]) * S * .5 * .034, gy = (h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x]) * S * .5 * .034;
    d[o] = clamp(127.5 + gx * 127.5, 0, 255); d[o + 1] = clamp(127.5 + gy * 127.5, 0, 255); d[o + 2] = h[y * S + x] * 255; d[o + 3] = clamp((mo[0](u, v) * .5 + mo[1](u, v) * .32 + mo[2](u, v) * .18) * 255, 0, 255);
  }
  return d;
}
/* ── 植物圖集：每格各畫四次（透明度、亮度、葉脈/發光、厚度），背景都塗滿，mipmap 才不會出現黑邊 ── */
const ATLAS_CELLS = { leaf: 0, fern: 1, grass: 2, frond: 3, petal: 4, canopy: 5, vine: 6, moss: 7, kelp: 8, fan: 9, ribbon: 10, cluster: 11, torch: 12, gill: 13, seagrass: 14, strands: 15 };
function makeAtlas() {
  const S = 1024, C = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const out = new Uint8Array(S * S * 4);
  const rnd = mulberry(4242);
  const passes = ['alpha', 'lum', 'mask', 'thick'];
  // 每個圖形以「模式」決定填色：alpha＝白；lum＝亮度漸層；mask＝葉脈；thick＝厚度
  function leafShape(c, m, cx, cy, L, W, ang, veins, curl) {
    c.save(); c.translate(cx, cy); c.rotate(ang);
    c.beginPath(); c.moveTo(0, 0);
    c.bezierCurveTo(W * .9, -L * .15, W * (1 - curl), -L * .75, 0, -L);
    c.bezierCurveTo(-W * (1 - curl), -L * .75, -W * .9, -L * .15, 0, 0); c.closePath();
    if (m === 'alpha') { c.fillStyle = '#fff'; c.fill(); }
    else if (m === 'lum') { const gr = c.createLinearGradient(-W, 0, W, 0); gr.addColorStop(0, '#7a7a7a'); gr.addColorStop(.5, '#e8e8e8'); gr.addColorStop(1, '#8a8a8a'); c.fillStyle = gr; c.fill(); }
    else if (m === 'thick') { c.fillStyle = '#c0c0c0'; c.fill(); }
    if (m !== 'alpha' && veins) {
      c.strokeStyle = m === 'mask' ? '#fff' : m === 'thick' ? '#ffffff' : '#9a9a9a'; c.lineWidth = Math.max(1, W * .06);
      c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -L * .97); c.stroke(); c.lineWidth = Math.max(.6, W * .025);
      for (let i = 1; i < veins; i++) { const t = i / veins, y = -L * t; c.beginPath(); c.moveTo(0, y); c.quadraticCurveTo(W * .4, y - L * .05, W * .8 * Math.sin(Math.PI * t), y - L * .12); c.moveTo(0, y); c.quadraticCurveTo(-W * .4, y - L * .05, -W * .8 * Math.sin(Math.PI * t), y - L * .12); c.stroke(); }
    }
    c.restore();
  }
  function blade(c, m, x0, y0, L, W, bend) {
    c.beginPath(); c.moveTo(x0 - W, y0); c.quadraticCurveTo(x0 - W * .5 + bend * .5, y0 - L * .6, x0 + bend, y0 - L); c.quadraticCurveTo(x0 + W * .5 + bend * .5, y0 - L * .6, x0 + W, y0); c.closePath();
    if (m === 'alpha') c.fillStyle = '#fff'; else if (m === 'lum') { const gr = c.createLinearGradient(0, y0, 0, y0 - L); gr.addColorStop(0, '#5a5a5a'); gr.addColorStop(1, '#f0f0f0'); c.fillStyle = gr; } else if (m === 'mask') c.fillStyle = '#000'; else c.fillStyle = '#d8d8d8';
    c.fill();
  }
  const cells = [
    // 0 寬葉（熱帶闊葉）
    (c, m) => leafShape(c, m, C / 2, C - 8, C - 20, C * .36, 0, 9, .1),
    // 1 蕨葉（羽狀）
    (c, m) => { c.save(); if (m !== 'alpha') { c.strokeStyle = m === 'mask' ? '#fff' : '#888'; c.lineWidth = 4; c.beginPath(); c.moveTo(C / 2, C - 4); c.quadraticCurveTo(C / 2 + 10, C / 2, C / 2 - 6, 8); c.stroke(); }
      for (let i = 0; i < 22; i++) { const t = i / 22, y = C - 10 - t * (C - 24), x = C / 2 + 8 * Math.sin(t * 3) - 6 * t, l = (1 - t * .75) * C * .42; leafShape(c, m, x, y, l, l * .22, Math.PI / 2 - .35, 0, .3); leafShape(c, m, x, y, l, l * .22, -Math.PI / 2 + .35, 0, .3); }
      c.restore(); },
    // 2 草叢（多片葉片）
    (c, m) => { const r = mulberry(5); for (let i = 0; i < 16; i++) blade(c, m, 20 + r() * (C - 40), C, C * (.55 + r() * .45), 4 + r() * 5, (r() - .5) * 90); },
    // 3 長葉（棕櫚／蕉葉狀羽片）
    (c, m) => { if (m !== 'alpha') { c.strokeStyle = m === 'mask' ? '#fff' : '#999'; c.lineWidth = 5; c.beginPath(); c.moveTo(C / 2, C); c.lineTo(C / 2, 4); c.stroke(); }
      for (let i = 0; i < 30; i++) { const t = i / 30, y = C - 6 - t * (C - 14), l = Math.sin(Math.PI * (t * .9 + .08)) * C * .46; leafShape(c, m, C / 2, y, l, 5 + l * .05, Math.PI / 2 + .55, 0, .5); leafShape(c, m, C / 2, y, l, 5 + l * .05, -Math.PI / 2 - .55, 0, .5); } },
    // 4 花瓣（大型半透明花瓣，帶細脈）
    (c, m) => { leafShape(c, m, C / 2, C - 4, C - 10, C * .44, 0, 14, -.15); },
    // 5 樹冠葉團（許多小葉組成的圓團，給樹冠卡片）
    (c, m) => { const r = mulberry(11); for (let i = 0; i < 90; i++) { const a = r() * TAU, d = Math.sqrt(r()) * C * .42; leafShape(c, m, C / 2 + Math.cos(a) * d, C / 2 + Math.sin(a) * d, 26 + r() * 22, 9 + r() * 7, r() * TAU, 0, .1); } },
    // 6 垂藤（長條與葉片）
    (c, m) => { for (let s = 0; s < 3; s++) { const x = C * (.25 + s * .25); if (m !== 'alpha') { c.strokeStyle = m === 'mask' ? '#fff' : '#777'; } else c.strokeStyle = '#fff'; c.lineWidth = 3; c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 6, C); c.stroke();
      for (let i = 0; i < 14; i++) { const y = 8 + i * (C - 16) / 14; leafShape(c, m, x + i * .4, y, 16, 7, (i % 2 ? 1 : -1) * 2.2, 0, .2); } } },
    // 7 苔蘚斑塊
    (c, m) => { const r = mulberry(13); for (let i = 0; i < 400; i++) { const a = r() * TAU, d = Math.pow(r(), .7) * C * .46; c.beginPath(); c.arc(C / 2 + Math.cos(a) * d, C / 2 + Math.sin(a) * d, 2 + r() * 6, 0, TAU); c.fillStyle = m === 'alpha' ? '#fff' : m === 'lum' ? 'rgb(' + (100 + r() * 155 | 0) + ',0,0)'.replace(/rgb\((\d+),0,0\)/, (q, v) => 'rgb(' + v + ',' + v + ',' + v + ')') : m === 'mask' ? (r() < .08 ? '#fff' : '#000') : '#808080'; c.fill(); } },
    // 8 海藻葉（長帶，邊緣波浪）
    (c, m) => { c.beginPath(); c.moveTo(C / 2 - 20, C); for (let i = 0; i <= 40; i++) { const t = i / 40; c.lineTo(C / 2 - (18 + 14 * Math.sin(t * 9)) * (1 - t * .4) + 10 * Math.sin(t * 3), C - t * C); } for (let i = 40; i >= 0; i--) { const t = i / 40; c.lineTo(C / 2 + (18 + 14 * Math.cos(t * 8)) * (1 - t * .4) + 10 * Math.sin(t * 3), C - t * C); } c.closePath();
      if (m === 'alpha') c.fillStyle = '#fff'; else if (m === 'lum') { const gr = c.createLinearGradient(C / 2 - 30, 0, C / 2 + 30, 0); gr.addColorStop(0, '#999'); gr.addColorStop(.5, '#eee'); gr.addColorStop(1, '#999'); c.fillStyle = gr; } else if (m === 'mask') c.fillStyle = '#222'; else c.fillStyle = '#e0e0e0'; c.fill(); },
    // 9 海扇（網狀）
    (c, m) => { c.lineCap = 'round'; const r = mulberry(17); const br = (x, y, a, l, w, d) => { if (d > 6 || l < 4) return; const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l; c.strokeStyle = m === 'alpha' ? '#fff' : m === 'mask' ? (d > 4 ? '#fff' : '#000') : m === 'lum' ? '#ccc' : '#aaa'; c.lineWidth = w; c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.stroke(); br(x2, y2, a - .35 - r() * .2, l * .78, w * .75, d + 1); br(x2, y2, a + .35 + r() * .2, l * .78, w * .75, d + 1); }; br(C / 2, C, -Math.PI / 2, C * .3, 9, 0); },
    // 10 透明帶（尾帶／魚鰭用，縱向條紋）
    (c, m) => { for (let x = 0; x < C; x += 2) { const t = x / C, e = Math.sin(Math.PI * t); c.fillStyle = m === 'alpha' ? 'rgba(255,255,255,' + e.toFixed(2) + ')' : m === 'mask' ? ((x % 16 < 3) ? '#fff' : '#000') : m === 'lum' ? '#ddd' : '#555'; c.fillRect(x, 0, 2, C); } },
    // 11 小葉簇（灌木）
    (c, m) => { const r = mulberry(19); for (let i = 0; i < 40; i++) { const a = -Math.PI / 2 + (r() - .5) * 2.4; leafShape(c, m, C / 2 + (r() - .5) * 30, C - 10, 60 + r() * 120, 14 + r() * 14, a + Math.PI / 2, 4, .1); } },
    // 12 火炬花（橙色穗狀花序，如參考圖草原上的橙花）
    (c, m) => { if (m !== 'alpha') { c.strokeStyle = '#777'; } else c.strokeStyle = '#fff'; c.lineWidth = 5; c.beginPath(); c.moveTo(C / 2, C); c.lineTo(C / 2, C * .45); c.stroke(); const r = mulberry(23);
      for (let i = 0; i < 70; i++) { const t = r(), y = C * .08 + t * C * .45, a = (r() - .5) * 2.6; c.save(); c.translate(C / 2, y); c.rotate(a * .6); c.beginPath(); c.ellipse(0, -10, 5, 16 + (1 - t) * 6, 0, 0, TAU); c.fillStyle = m === 'alpha' ? '#fff' : m === 'mask' ? (t < .3 ? '#fff' : '#555') : m === 'lum' ? '#e8e8e8' : '#bbb'; c.fill(); c.restore(); }
      for (let i = 0; i < 8; i++) blade(c, m, C / 2 + (i - 4) * 9, C, C * .5, 5, (i - 4) * 18); },
    // 13 放射狀菌褶
    (c, m) => { c.save(); c.translate(C / 2, C / 2); c.beginPath(); c.arc(0, 0, C * .48, 0, TAU); c.fillStyle = m === 'alpha' ? '#fff' : m === 'thick' ? '#999' : '#444'; c.fill(); if (m !== 'alpha') { for (let i = 0; i < 64; i++) { const a = i / 64 * TAU; c.strokeStyle = m === 'mask' ? '#fff' : '#bbb'; c.lineWidth = 2; c.beginPath(); c.moveTo(Math.cos(a) * 10, Math.sin(a) * 10); c.lineTo(Math.cos(a) * C * .47, Math.sin(a) * C * .47); c.stroke(); } } c.restore(); },
    // 14 海草（細長葉）
    (c, m) => { const r = mulberry(29); for (let i = 0; i < 10; i++) blade(c, m, 20 + r() * (C - 40), C, C * (.7 + r() * .3), 3 + r() * 3, (r() - .5) * 50); },
    // 15 垂掛苔絲
    (c, m) => { const r = mulberry(31); for (let i = 0; i < 60; i++) { const x = r() * C, l = C * (.3 + r() * .7); c.strokeStyle = m === 'alpha' ? '#fff' : m === 'lum' ? '#bbb' : m === 'mask' ? (r() < .15 ? '#fff' : '#000') : '#888'; c.lineWidth = 1 + r() * 2; c.beginPath(); c.moveTo(x, 0); c.bezierCurveTo(x + (r() - .5) * 20, l * .3, x + (r() - .5) * 30, l * .7, x + (r() - .5) * 20, l); c.stroke(); } },
  ];
  for (let pi = 0; pi < 4; pi++) {
    const m = passes[pi];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = m === 'alpha' ? '#000' : m === 'lum' ? '#a0a0a0' : m === 'mask' ? '#000' : '#a0a0a0'; ctx.fillRect(0, 0, S, S);
    for (let k = 0; k < 16; k++) {
      ctx.save(); ctx.translate((k % 4) * C, ((k / 4) | 0) * C); ctx.beginPath(); ctx.rect(0, 0, C, C); ctx.clip();
      cells[k](ctx, m); ctx.restore();
    }
    const img = ctx.getImageData(0, 0, S, S).data;
    const ch = [3, 0, 1, 2][pi];
    for (let i = 0; i < S * S; i++) out[i * 4 + ch] = img[i * 4];
  }
  return out;
}
function makeTextures() {
  const T = {};
  T.noise = GFX.tex({ w: 256, h: 256, fmt: 'rgba8', data: makeNoiseTex(), mips: true, wrap: 'repeat' });
  T.rock = GFX.tex({ w: 512, h: 512, fmt: 'rgba8', data: makeRockTex(), mips: true, wrap: 'repeat' });
  T.caus = GFX.tex({ w: 128, h: 128, d: 24, dim: '3d', fmt: 'r8', data: makeCaustics(128, 24, 0.05, 14, 7), wrap: 'repeat' });
  T.atlas = GFX.tex({ w: 1024, h: 1024, fmt: 'rgba8', data: makeAtlas(), mips: true, wrap: 'repeat' });
  GFX.setGlobalTex('tNoise', T.noise); GFX.setGlobalTex('tRock', T.rock); GFX.setGlobalTex('tCaus', T.caus); GFX.setGlobalTex('tAtlas', T.atlas);
  return T;
}
