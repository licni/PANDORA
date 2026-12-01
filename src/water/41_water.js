/* ───────── water：海面網格、波高查詢（與著色器相同的六道 Gerstner 波）、河湖網格、瀑布 ───────── */
const WAVES = [[0.35, 61, .55, .55], [-0.25, 37, .36, .6], [0.9, 23, .21, .65], [-0.7, 13, .11, .7], [0.1, 7.5, .055, .6], [1.6, 4.1, .03, .5]];
const Water = {
  levels: 10, ringMesh: null, fullMesh: null, inlandMeshes: [], falls: [], ampK: 1, t: 0,
  init() {
    // 64×64 格；第 0 層完整，其餘層挖掉中央（由較細一層覆蓋，多留一格重疊）
    const mk = hole => {
      const V = [], I = [], idx = new Map(); const vid = (x, z) => { const k = x * 1000 + z; if (!idx.has(k)) { idx.set(k, V.length / 3); V.push(x, 0, z); } return idx.get(k); };
      for (let z = -32; z < 32; z++) for (let x = -32; x < 32; x++) {
        if (hole && x >= -15 && x < 15 && z >= -15 && z < 15) continue;
        const a = vid(x, z), b = vid(x + 1, z), c = vid(x, z + 1), d = vid(x + 1, z + 1); I.push(a, c, d, a, d, b);
      }
      return { vb: GFX.vbuf(new Float32Array(V)), ib: GFX.ibuf(new Uint32Array(I)), count: I.length };
    };
    this.fullMesh = mk(false); this.ringMesh = mk(true);
    this.buildInland();
  },
  // CPU 波高（給相機入水判定、生物浮游、水花）
  height(x, z, t = this.t) {
    const depth = SEA - heightCoarse(x, z), shoal = clamp(depth / 14, 0, 1) * (.25 + .75 * clamp(depth / 3, 0, 1));
    const A = this.ampK * shoal; if (A <= 0) return SEA;
    let y = 0, dx = 0, dz = 0;
    for (const w of WAVES) { const k = TAU / w[1], om = Math.sqrt(9.8 * k), d0 = Math.cos(w[0]), d1 = Math.sin(w[0]), ph = k * (d0 * x + d1 * z) - om * t; y += w[2] * A * Math.sin(ph); }
    return SEA + y;
  },
  levelAt(x, z) { const wl = waterLevelAt(x, z); return wl > SEA + .5 ? wl : this.height(x, z); },
  update(dt) { this.t += dt; this.ampK = .55 + Sky.wCur.wind * .75; },
  draw(pipe, cam, mainLevel) {
    for (let L = 0; L < this.levels; L++) {
      const sp = .5 * Math.pow(2, L), snap = sp * 2;
      const ox = Math.round(cam[0] / snap) * snap, oz = Math.round(cam[2] / snap) * snap;
      GFX.draw(pipe, L === 0 ? this.fullMesh : this.ringMesh, null, 1, new Float32Array([sp, ox, oz, L < this.levels - 1 ? 1 : 0, SEA, 1, 1, 1]));
    }
  },
  // 河流（沿折線的帶狀網格）與湖（圓盤）
  buildInland() {
    for (const r of RIVERS) {
      const V = [], I = []; const L = r.L, H = r.H, n = L.length;
      for (let i = 0; i < n; i++) {
        const p = L[i], q = L[Math.min(n - 1, i + 1)], o = L[Math.max(0, i - 1)], dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
        const w = r.w * 1.7, lev = H[i][0] + .05, fx = dx / l * .8, fz = dz / l * .8;
        V.push(p[0] + nx * w, lev, p[1] + nz * w, -fx, -fz, p[0] - nx * w, lev, p[1] - nz * w, -fx, -fz);
        if (i < n - 1) { const a = i * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); }
      }
      this.inlandMeshes.push({ vb: GFX.vbuf(new Float32Array(V)), ib: GFX.ibuf(new Uint32Array(I)), count: I.length, level: 0 });
    }
    { // 湖
      const V = [POI.lake[0], POI.lakeLevel, POI.lake[2], 0, 0], I = [], R = POI.lakeR * 1.25, S = 48;
      for (let k = 0; k <= 3; k++) for (let j = 0; j < S; j++) { const a = j / S * TAU, r = R * (k + 1) / 4; V.push(POI.lake[0] + Math.cos(a) * r, POI.lakeLevel, POI.lake[2] + Math.sin(a) * r, 0, 0); }
      for (let j = 0; j < S; j++) I.push(0, 1 + (j + 1) % S, 1 + j);
      for (let k = 0; k < 3; k++) for (let j = 0; j < S; j++) { const a = 1 + k * S + j, b = 1 + k * S + (j + 1) % S, c = a + S, d = b + S; I.push(a, b, d, a, d, c); }
      this.inlandMeshes.push({ vb: GFX.vbuf(new Float32Array(V)), ib: GFX.ibuf(new Uint32Array(I)), count: I.length });
    }
  },
  drawInland(pipe) { for (const m of this.inlandMeshes) GFX.draw(pipe, m, null, 1, new Float32Array([1, 0, 0, 0, 0, .35, .7, 1.6, 0, 0, 0, 0])); },
};
// 瀑布網格：由起點沿拋物線落下（寬度 w、落差 h），回傳 Geo
function waterfallGeo(g, top, dir, w, h, curve = 1) {
  const side = norm(cross([0, 1, 0], dir)), N = 24, M = 6;
  for (let j = 0; j <= N; j++) {
    const t = j / N, fall = t * t * h, outv = Math.sqrt(t) * curve * Math.min(h * .12, 24);
    for (let i = 0; i <= M; i++) {
      const u = i / M, spread = 1 + t * .35, s = (u - .5) * w * spread;
      const p = [top[0] + dir[0] * outv + side[0] * s, top[1] - fall, top[2] + dir[2] * outv + side[2] * s];
      g.vert(p, [dir[0], 0, dir[2]], [u, t * h / Math.max(w, 1) * .5], [1, 1, 1, sstep(1, .82, t)], [0, 0, 0, 0]);
    }
  }
  const base = g.n - (N + 1) * (M + 1);
  for (let j = 0; j < N; j++) for (let i = 0; i < M; i++) { const a = base + j * (M + 1) + i, b = a + 1, c = a + M + 1, d = c + 1; g.i.push(a, b, d, a, d, c); }
  return g;
}
