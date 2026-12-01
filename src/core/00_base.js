/* ───────── core：共用常數、數學、亂數、噪聲 ─────────
   全部原始碼由 build.py 依檔名順序串在同一個 <script> 內，共用同一個作用域。 */
'use strict';
const TAU = Math.PI * 2, DEG = Math.PI / 180;
const WORLD = 8192, HALF = WORLD / 2;          // 主世界 8.192 × 8.192 公里，原點在中央，海平面 y = 0
const SEA = 0;
const $ = id => document.getElementById(id);
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const sat = x => x < 0 ? 0 : x > 1 ? 1 : x;
const mix = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerpAng = (a, b, t) => a + wrapPi(b - a) * t;
const wrapPi = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const now = () => performance.now() * 0.001;

/* ── 向量（非熱點程式用陣列；熱點迴圈直接用純量） ── */
const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/* ── 四元數 [x,y,z,w] ── */
const qId = () => [0, 0, 0, 1];
function qAxis(ax, a) { const s = Math.sin(a / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(a / 2)]; }
function qMul(a, b) {
  return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
}
function qRot(q, v) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
function qNorm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; }
function qSlerp(a, b, t) {
  let c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], bb = b;
  if (c < 0) { c = -c; bb = [-b[0], -b[1], -b[2], -b[3]]; }
  if (c > .9995) return qNorm([a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t]);
  const th = Math.acos(c), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb];
}
// 由「前方、上方」建立四元數（模型座標：+z 前、+y 上、+x 左手邊→右）
function qLook(f, up) {
  const z = norm(f), x = norm(cross(up, z)), y = cross(z, x);
  const m00 = x[0], m11 = y[1], m22 = z[2], tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, .25 * s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [.25 * s, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(y[0] + x[1]) / s, .25 * s, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, .25 * s, (x[1] - y[0]) / s]; }
  return qNorm(q);
}
// 偏航、俯仰、側滾 → 四元數（先側滾，再俯仰，最後偏航）
function qEuler(yaw, pitch, roll) {
  return qMul(qAxis([0, 1, 0], yaw), qMul(qAxis([1, 0, 0], -pitch), qAxis([0, 0, 1], roll)));
}

/* ── 4×4 矩陣（行主序，與 WGSL／GLSL 相同） ── */
const M4 = {
  id() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  mul(a, b, o = new Float32Array(16)) {
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  },
  // 視線矩陣：右手座標，相機看向 -z
  view(eye, f, up, o = new Float32Array(16)) {
    const z = norm([-f[0], -f[1], -f[2]]), x = norm(cross(up, z)), y = cross(z, x);
    o[0] = x[0]; o[4] = x[1]; o[8] = x[2]; o[12] = -dot(x, eye);
    o[1] = y[0]; o[5] = y[1]; o[9] = y[2]; o[13] = -dot(y, eye);
    o[2] = z[0]; o[6] = z[1]; o[10] = z[2]; o[14] = -dot(z, eye);
    o[3] = 0; o[7] = 0; o[11] = 0; o[15] = 1; return o;
  },
  // 透視投影：WebGPU 用反向 Z（無限遠平面，深度 1→0），WebGL2 用標準 [-1,1]
  persp(fovy, asp, n, f, reversed, o = new Float32Array(16)) {
    const t = 1 / Math.tan(fovy / 2); o.fill(0);
    o[0] = t / asp; o[5] = t; o[11] = -1;
    if (reversed) { o[10] = 0; o[14] = n; }
    else { o[10] = -(f + n) / (f - n); o[14] = -2 * f * n / (f - n); }
    return o;
  },
  // 正交投影（陰影）：WebGPU 深度 0..1、WebGL2 深度 -1..1
  ortho(l, r, b, t, n, f, zeroOne, o = new Float32Array(16)) {
    o.fill(0); o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[15] = 1;
    if (zeroOne) { o[10] = -1 / (f - n); o[14] = -n / (f - n); } else { o[10] = -2 / (f - n); o[14] = -(f + n) / (f - n); }
    return o;
  },
  inv(m, o = new Float32Array(16)) {
    const a = m, b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5],
      b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6], b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12],
      b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    let d = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; d = d ? 1 / d : 0;
    o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
    o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
    o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
    o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
    return o;
  },
  // 由位置、旋轉、縮放組成（列成 3×4 給骨架用）
  trs(p, q, s, o = new Float32Array(16)) {
    const x = q[0], y = q[1], z = q[2], w = q[3], x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    o[0] = (1 - (yy + zz)) * s; o[1] = (xy + wz) * s; o[2] = (xz - wy) * s; o[3] = 0;
    o[4] = (xy - wz) * s; o[5] = (1 - (xx + zz)) * s; o[6] = (yz + wx) * s; o[7] = 0;
    o[8] = (xz + wy) * s; o[9] = (yz - wx) * s; o[10] = (1 - (xx + yy)) * s; o[11] = 0;
    o[12] = p[0]; o[13] = p[1]; o[14] = p[2]; o[15] = 1; return o;
  }
};
// 視錐六平面（法線朝內）
function frustumPlanes(vp, out) {
  const m = vp, P = out || [[], [], [], [], [], []];
  const rows = (a, b, c, d, i) => { const l = Math.hypot(a, b, c) || 1; P[i][0] = a / l; P[i][1] = b / l; P[i][2] = c / l; P[i][3] = d / l; };
  rows(m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12], 0);
  rows(m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12], 1);
  rows(m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13], 2);
  rows(m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13], 3);
  rows(m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14], 4);   // 遠平面（反向 Z 時為近平面，無妨）
  rows(m[2], m[6], m[10], m[14], 5);
  return P;
}
// 包圍球是否在視錐內（只看左右上下四面，近遠交給距離剔除）
function sphereVisible(P, x, y, z, r) {
  for (let i = 0; i < 4; i++) { const p = P[i]; if (p[0] * x + p[1] * y + p[2] * z + p[3] < -r) return false; }
  return true;
}

/* ── 亂數 ── */
function mulberry(a) { a |= 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash2i(x, y, s = 0) { let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b9); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function hash3i(x, y, z, s = 0) { let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x1b873593) ^ Math.imul(s | 0, 0x9e3779b9); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const R = { r: mulberry(1), seed(s) { this.r = mulberry(s); }, f(a = 0, b = 1) { return a + (b - a) * this.r(); }, i(a, b) { return a + Math.floor(this.r() * (b - a + 1)); }, pick(a) { return a[Math.floor(this.r() * a.length)]; }, ch(p) { return this.r() < p; } };

/* ── 噪聲 ──
   2D：梯度噪聲（-1..1），3D：數值噪聲（0..1）。都是整數雜湊，不需排列表，可以在任何座標重現。 */
const GR2 = new Float32Array(512);
(function () { const r = mulberry(777); for (let i = 0; i < 256; i++) { const a = r() * TAU; GR2[i * 2] = Math.cos(a); GR2[i * 2 + 1] = Math.sin(a); } })();
function _gh(x, y, s) { let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(s, 0x9e3779b9); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= h >>> 13; return (h >>> 23) & 510; }
function gnoise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sm = Math.imul(s, 1);
  let h = _gh(xi, yi, sm); const a = GR2[h] * fx + GR2[h + 1] * fy;
  h = _gh(xi + 1, yi, sm); const b = GR2[h] * (fx - 1) + GR2[h + 1] * fy;
  h = _gh(xi, yi + 1, sm); const c = GR2[h] * fx + GR2[h + 1] * (fy - 1);
  h = _gh(xi + 1, yi + 1, sm); const d = GR2[h] * (fx - 1) + GR2[h + 1] * (fy - 1);
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return (a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy) * 1.4;
}
function vnoise3(x, y, z, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let fx = x - xi, fy = y - yi, fz = z - zi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const h = (i, j, k) => hash3i(xi + i, yi + j, zi + k, s);
  const a = h(0, 0, 0), b = h(1, 0, 0), c = h(0, 1, 0), d = h(1, 1, 0), e = h(0, 0, 1), f = h(1, 0, 1), g = h(0, 1, 1), k = h(1, 1, 1);
  const x0 = a + (b - a) * fx, x1 = c + (d - c) * fx, x2 = e + (f - e) * fx, x3 = g + (k - g) * fx;
  const y0 = x0 + (x1 - x0) * fy, y1 = x2 + (x3 - x2) * fy;
  return y0 + (y1 - y0) * fz;
}
function fbm2(x, y, oct, s = 0, lac = 2.03, gain = .5) { let a = 1, f = 1, t = 0, n = 0; for (let i = 0; i < oct; i++) { t += gnoise(x * f, y * f, s + i * 17) * a; n += a; a *= gain; f *= lac; } return t / n; }
function ridge2(x, y, oct, s = 0) { let a = 1, f = 1, t = 0, n = 0, w = 1; for (let i = 0; i < oct; i++) { let v = 1 - Math.abs(gnoise(x * f, y * f, s + i * 31)); v *= v; t += v * a * w; n += a; w = clamp(v * 1.4, 0, 1); a *= .5; f *= 2.07; } return t / n; }
function fbm3(x, y, z, oct, s = 0) { let a = 1, f = 1, t = 0, n = 0; for (let i = 0; i < oct; i++) { t += (vnoise3(x * f, y * f, z * f, s + i * 13) - .5) * a; n += a; a *= .5; f *= 2.11; } return t / n * 2; }
// 沃羅諾伊（F1, F2）用在岩柱分布、斑紋等
function voronoi2(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y); let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i + hash2i(xi + i, yi + j, s), cy = yi + j + hash2i(xi + i, yi + j, s + 91);
    const d = Math.hypot(cx - x, cy - y); if (d < d1) { d2 = d1; d1 = d; id = hash2i(xi + i, yi + j, s + 7); } else if (d < d2) d2 = d;
  }
  return [d1, d2, id];
}

/* ── 平滑曲線：Catmull-Rom ── */
function crPoint(P, t) {
  const n = P.length - 1, f = clamp(t, 0, 1) * n, i = Math.min(n - 1, Math.floor(f)), u = f - i;
  const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(n, i + 2)], u2 = u * u, u3 = u2 * u;
  const o = []; for (let k = 0; k < p1.length; k++) o.push(.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u3));
  return o;
}
// 把控制點細分成折線（給距離查詢用）
function polyline(P, n) { const o = []; for (let i = 0; i <= n; i++) o.push(crPoint(P, i / n)); return o; }
// 點到折線（xz 平面）的距離、最近點參數 t（0..1）
function polyDist(L, x, z) {
  let best = 1e9, bt = 0, acc = 0, total = 0; const segL = [];
  for (let i = 0; i < L.length - 1; i++) { const l = Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]); segL.push(l); total += l; }
  for (let i = 0; i < L.length - 1; i++) {
    const ax = L[i][0], az = L[i][1], bx = L[i + 1][0], bz = L[i + 1][1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const u = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), px = ax + dx * u, pz = az + dz * u, d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; bt = (acc + segL[i] * u) / total; }
    acc += segL[i];
  }
  return [best, bt];
}

/* ── 時間步進：固定步長的物理更新 ── */
const FIXED_DT = 1 / 60;
// 臨界阻尼彈簧（平滑跟隨，不會過衝）
function damp(cur, tgt, k, dt) { return tgt + (cur - tgt) * Math.exp(-k * dt); }
function damp3(cur, tgt, k, dt) { const e = Math.exp(-k * dt); cur[0] = tgt[0] + (cur[0] - tgt[0]) * e; cur[1] = tgt[1] + (cur[1] - tgt[1]) * e; cur[2] = tgt[2] + (cur[2] - tgt[2]) * e; return cur; }

/* ── 模組掛勾：各系統在這裡登記自己的管線、更新與繪製（主迴圈依序呼叫） ── */
const Hooks = { pipelines: [], update: [], opaque: [], shadow: [], transparent: [], lights: [], late: [] };
/* ── 載入進度 ── */
const BOOT = { t0: performance.now(), marks: [], mark(s) { this.marks.push([s, Math.round(performance.now() - this.t0)]); }, progress(p, s) { const b = $('loadBar'), l = $('loadTxt'); if (b) b.style.width = (p * 100).toFixed(1) + '%'; if (l && s) l.textContent = s; } };
const yieldFrame = () => new Promise(r => setTimeout(r, 0));
