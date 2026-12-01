/* ───────── render：程序化幾何建構器 ─────────
   頂點格式
   STD（16 float）：pos3 nrm3 uv2 col4 aux4
     col.rgb＝顏色倍率、col.a＝烘焙遮蔽；aux.x＝材質類別、aux.y＝發光強度、aux.z＝擺動權重、aux.w＝相位／亂數
   SKIN（24 float）：STD ＋ joints4 ＋ weights4（骨架蒙皮）
   材質類別（aux.x）：0 樹皮/木 1 葉片卡 2 岩石 3 發光體 4 半透明花瓣/膜 5 菌傘 6 珊瑚 7 苔/草 8 水晶 9 皮膚 10 甲殼 11 翼膜 12 眼 13 角/骨 14 鰭/觸鬚 */
const VF = { std: 16, skin: 24 };
const VIN_STD = [['pos', 'vec3f'], ['nrm', 'vec3f'], ['uv', 'vec2f'], ['col', 'vec4f'], ['aux', 'vec4f']];
const VIN_SKIN = [...VIN_STD, ['jnt', 'vec4f'], ['wgt', 'vec4f']];
const VIN_INST = [['ip', 'vec4f'], ['is', 'vec4f']];
const VIN_TERR = [['pos', 'vec3f'], ['nrm', 'vec3f'], ['mat', 'vec4f']];
class Geo {
  constructor(fmt = 'std') { this.fmt = fmt; this.S = VF[fmt]; this.v = []; this.i = []; this.n = 0; this.cur = { col: [1, 1, 1, 1], aux: [0, 0, 0, 0], jnt: [0, 0, 0, 0], wgt: [1, 0, 0, 0] }; }
  // 設定之後產生的頂點預設屬性
  set(o) { Object.assign(this.cur, o); return this; }
  vert(p, n, uv, col, aux, jnt, wgt) {
    const c = col || this.cur.col, a = aux || this.cur.aux;
    this.v.push(p[0], p[1], p[2], n ? n[0] : 0, n ? n[1] : 1, n ? n[2] : 0, uv ? uv[0] : 0, uv ? uv[1] : 0, c[0], c[1], c[2], c[3] === undefined ? 1 : c[3], a[0], a[1], a[2], a[3]);
    if (this.S === 24) { const j = jnt || this.cur.jnt, w = wgt || this.cur.wgt; this.v.push(j[0], j[1], j[2], j[3], w[0], w[1], w[2], w[3]); }
    return this.n++;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  pos(i) { const o = i * this.S; return [this.v[o], this.v[o + 1], this.v[o + 2]]; }
  // 平滑法線（依面積加權）；keep＝已指定法線的頂點不覆蓋
  normals(from = 0) {
    const v = this.v, S = this.S, ix = this.i;
    for (let i = from; i < this.n; i++) { v[i * S + 3] = v[i * S + 4] = v[i * S + 5] = 0; }
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t], b = ix[t + 1], c = ix[t + 2]; if (a < from && b < from && c < from) continue;
      const A = a * S, B = b * S, C = c * S;
      const ux = v[B] - v[A], uy = v[B + 1] - v[A + 1], uz = v[B + 2] - v[A + 2], wx = v[C] - v[A], wy = v[C + 1] - v[A + 1], wz = v[C + 2] - v[A + 2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      for (const o of [A, B, C]) if (o >= from * S) { v[o + 3] += nx; v[o + 4] += ny; v[o + 5] += nz; }
    }
    for (let i = from; i < this.n; i++) { const o = i * S, l = Math.hypot(v[o + 3], v[o + 4], v[o + 5]); if (l > 1e-12) { v[o + 3] /= l; v[o + 4] /= l; v[o + 5] /= l; } else v[o + 4] = 1; }
    return this;
  }
  // 沿路徑掃掠：path＝點列，rad(t,k)→半徑，prof(t,a)→截面形狀倍率（可做成橢圓、肋紋），col/aux 回呼
  tube(path, rad, sides, o = {}) {
    const m = path.length, base = this.n; let N = o.up ? norm(o.up) : null;
    for (let k = 0; k < m; k++) {
      const T = norm(sub(path[Math.min(k + 1, m - 1)], path[Math.max(k - 1, 0)]));
      if (!N) N = Math.abs(T[1]) < .9 ? [0, 1, 0] : [1, 0, 0];
      const d = dot(N, T); N = norm([N[0] - T[0] * d, N[1] - T[1] * d, N[2] - T[2] * d]); const B = cross(T, N);
      const t = k / (m - 1), r = typeof rad === 'function' ? rad(t, k) : rad[k];
      for (let j = 0; j <= sides; j++) {
        const an = j / sides * TAU + (o.twist ? o.twist * t : 0);
        let rx = r, ry = r; if (o.prof) { const pf = o.prof(t, an); rx *= pf[0]; ry *= pf[1]; }
        const cs = Math.cos(an), sn = Math.sin(an);
        const p = [path[k][0] + N[0] * cs * ry + B[0] * sn * rx, path[k][1] + N[1] * cs * ry + B[1] * sn * rx, path[k][2] + N[2] * cs * ry + B[2] * sn * rx];
        this.vert(p, null, [o.uvLen ? t * o.uvLen : t, j / sides], o.col ? o.col(t, an, p) : null, o.aux ? o.aux(t, an, p) : null, o.jnt ? o.jnt(t, k) : null, o.wgt ? o.wgt(t, k) : null);
      }
    }
    const R = sides + 1;
    for (let k = 0; k < m - 1; k++) for (let j = 0; j < sides; j++) { const a = base + k * R + j, b = a + 1, c = a + R, d = c + 1; this.i.push(a, d, c, a, b, d); }
    if (o.capEnd) { const p = path[m - 1], ci = this.vert(o.tip || p, null, [1, .5], o.col ? o.col(1, 0, p) : null, o.aux ? o.aux(1, 0, p) : null, o.jnt ? o.jnt(1, m - 1) : null, o.wgt ? o.wgt(1, m - 1) : null); for (let j = 0; j < sides; j++) this.i.push(base + (m - 1) * R + j, base + (m - 1) * R + j + 1, ci); }
    if (o.capStart) { const p = path[0], ci = this.vert(p, null, [0, .5], o.col ? o.col(0, 0, p) : null, o.aux ? o.aux(0, 0, p) : null, o.jnt ? o.jnt(0, 0) : null, o.wgt ? o.wgt(0, 0) : null); for (let j = 0; j < sides; j++) this.i.push(base + j + 1, base + j, ci); }
    return this;
  }
  // 旋轉體：prof＝[[半徑, 高度], ...]
  lathe(prof, segs, o = {}) {
    const base = this.n, m = prof.length, off = o.off || [0, 0, 0];
    for (let k = 0; k < m; k++) for (let j = 0; j <= segs; j++) {
      const an = j / segs * TAU, r = prof[k][0] * (o.rmod ? o.rmod(k / (m - 1), an) : 1);
      const p = [off[0] + r * Math.cos(an), off[1] + prof[k][1], off[2] + r * Math.sin(an)];
      this.vert(p, null, [j / segs, k / (m - 1)], o.col ? o.col(k / (m - 1), an, p) : null, o.aux ? o.aux(k / (m - 1), an, p) : null);
    }
    const R = segs + 1;
    for (let k = 0; k < m - 1; k++) for (let j = 0; j < segs; j++) { const a = base + k * R + j, b = a + 1, c = a + R, d = c + 1; this.i.push(a, c, d, a, d, b); }
    return this;
  }
  // 參數曲面：f(u,v) → {p, col, aux, jnt, wgt}，nu×nv 格
  sheet(nu, nv, f, two) {
    const base = this.n;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const r = f(i / nu, j / nv); this.vert(r.p, r.n || null, [i / nu, j / nv], r.col || null, r.aux || null, r.jnt || null, r.wgt || null); }
    const R = nu + 1;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * R + i, b = a + 1, c = a + R, d = c + 1; this.i.push(a, b, d, a, d, c); }
    return this;
  }
  // 細分二十面體並位移：fn(單位向量) → {p, col, aux}
  blob(sub, fn) { const s = ico(sub), base = this.n; for (const p of s.V) { const o = fn(p); this.vert(o.p, null, o.uv || [0, 0], o.col || null, o.aux || null, o.jnt || null, o.wgt || null); } for (const f of s.F) this.i.push(base + f[0], base + f[1], base + f[2]); return this; }
  // 套用平移/旋轉/縮放到 from 之後的頂點
  // 圓角盒（超橢球）：背包、裝備等硬物
  box(c, h, col, aux = [10, 0, 0, 0]) { const e = .35; return this.blob(2, q => ({ p: [c[0] + Math.sign(q[0]) * Math.pow(Math.abs(q[0]), e) * h[0], c[1] + Math.sign(q[1]) * Math.pow(Math.abs(q[1]), e) * h[1], c[2] + Math.sign(q[2]) * Math.pow(Math.abs(q[2]), e) * h[2]], col, aux })); }
  xform(from, p, q, s = 1) {
    const S = this.S, v = this.v;
    for (let i = from; i < this.n; i++) {
      const o = i * S, a = qRot(q, [v[o] * s, v[o + 1] * s, v[o + 2] * s]), n = qRot(q, [v[o + 3], v[o + 4], v[o + 5]]);
      v[o] = a[0] + p[0]; v[o + 1] = a[1] + p[1]; v[o + 2] = a[2] + p[2]; v[o + 3] = n[0]; v[o + 4] = n[1]; v[o + 5] = n[2];
    }
    return this;
  }
  append(g) { const base = this.n; if (g.S !== this.S) throw new Error('格式不同'); for (const x of g.v) this.v.push(x); for (const x of g.i) this.i.push(x + base); this.n += g.n; return this; }
  bounds() { let r = 0; const S = this.S; let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < this.n; i++) { const o = i * S; for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], this.v[o + k]); mx[k] = Math.max(mx[k], this.v[o + k]); } r = Math.max(r, Math.hypot(this.v[o], this.v[o + 1], this.v[o + 2])); } return { mn, mx, r }; }
  // 上傳到顯示卡
  upload() {
    const vb = GFX.vbuf(new Float32Array(this.v)), big = this.n > 65535, ib = GFX.ibuf(big ? new Uint32Array(this.i) : new Uint16Array(this.i));
    const b = this.bounds();
    return { vb, ib, count: this.i.length, verts: this.n, r: b.r, mn: b.mn, mx: b.mx };
  }
}
let ICO = {};
function ico(sub) {
  if (ICO[sub]) return ICO[sub];
  const t = (1 + Math.sqrt(5)) / 2; let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < sub; s++) {
    const cache = new Map(), mid = (a, b) => { const k = a < b ? a * 100000 + b : b * 100000 + a; if (cache.has(k)) return cache.get(k); V.push(norm([V[a][0] + V[b][0], V[a][1] + V[b][1], V[a][2] + V[b][2]])); cache.set(k, V.length - 1); return V.length - 1; };
    const nf = []; for (const f of F) { const a = mid(f[0], f[1]), b = mid(f[1], f[2]), c = mid(f[2], f[0]); nf.push([f[0], a, c], [f[1], b, a], [f[2], c, b], [a, b, c]); } F = nf;
  }
  return ICO[sub] = { V, F };
}
// 由「切線方向」建立旋轉：模型 +y 對齊 dir
function qFromY(dir) { const d = norm(dir), y = [0, 1, 0], c = dot(y, d); if (c > .9999) return qId(); if (c < -.9999) return qAxis([1, 0, 0], Math.PI); return qNorm([...norm(cross(y, d)).map(x => x * Math.sin(Math.acos(c) / 2)), Math.cos(Math.acos(c) / 2)]); }
