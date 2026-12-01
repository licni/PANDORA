/* ───────── terrain：立體岩體（密度場 + Surface Nets） ─────────
   高度圖做不出懸空、拱門、洞穴，所以這些地貌各自用一個距離場描述，再以 Surface Nets 轉成網格：
   • island 浮空島：垂直石灰岩崖壁、頂部平台（森林、草地、小湖）、底部收尖並垂下岩錐；部分緩慢漂移
   • pillar 岩柱：從地面或海中升起的張家界式石柱（海蝕柱也用它）
   • arch 天然石橋／海上石拱：沿弧線的岩脊
   • massif 洞穴岩體：峽谷壁旁的巨岩，內有隧道與發光水晶洞
   碰撞與攝影機避障都直接查詢同一個距離場（World.sdf），所以看到的形狀就是碰得到的形狀。
   網格先建粗略版本（全部），相機靠近時再於時間預算內逐步細化。 */
function smin(a, b, k) { const h = clamp(.5 + .5 * (b - a) / k, 0, 1); return mix(b, a, h) - k * h * (1 - h); }
function smax(a, b, k) { return -smin(-a, -b, k); }
// ── 各類距離場（局部座標） ──
function sdIsland(f, x, y, z) {
  const R = f.R, T = f.T, s = f.seed;
  const rr = Math.hypot(x, z), th = Math.atan2(z, x);
  const top = f.topH(x, z);
  // 輪廓：不規則的圓，越往下越收（底部尖錐）
  const k = clamp(-y / T, 0, 1);
  const taper = k < .5 ? 1 - .06 * k + .04 * Math.sin(k * 11 + s) : Math.pow(Math.max(0, 1 - (k - .5) / .5), 1.6) * .94 + .06 * (1 - k);
  const flute = Math.abs(Math.sin(th * f.flutes + gnoise(th * 2 + s, y * .01, 60) * 2.5));
  const wob = 1 + .2 * gnoise(Math.cos(th) * 1.6 + s, Math.sin(th) * 1.6, 61) + .08 * gnoise(th * 5 + s, y * .03, 62) + .035 * gnoise(th * 17, y * .09 + s, 63) - .07 * flute;
  let d = rr - R * wob * taper;
  d = Math.max(d, y - top);
  d = Math.max(d, -(y + T));
  // 岩錐
  for (const sp of f.spires) {
    const dx = x - sp[0], dz = z - sp[1], yy = -y - sp[4];
    if (yy < -sp[2] * .5) continue;
    const t = clamp(yy / sp[3], 0, 1), r = sp[2] * (1 - t) + .6;
    const dc = Math.hypot(dx, dz) - r; let ds = Math.max(dc, yy - sp[3], -yy - sp[2] * .8);
    d = smin(d, ds, 8);
  }
  // 岩層與風化
  const ledge = Math.max(0, Math.sin(y * .16 + gnoise(x * .02, z * .02, 64) * 2.5)); d += 1.6 * ledge * ledge * (1 - k) + 2.6 * (vnoise3(x * .05, y * .02, z * .05, 65 + s) - .5) + 1.1 * (vnoise3(x * .14, y * .14, z * .14, 66) - .5);
  return d;
}
function sdPillar(f, x, y, z) {
  const R = f.R, H = f.H, s = f.seed, rr = Math.hypot(x, z), th = Math.atan2(z, x);
  const t = clamp(y / H, 0, 1);
  const prof = (1 - .25 * t) * (1 + .12 * Math.sin(t * 7 + s)) * (t > .9 ? Math.sqrt(Math.max(0, 1 - (t - .9) / .12)) * .7 + .3 : 1);
  const wob = 1 + .18 * gnoise(Math.cos(th) * 1.3 + s, Math.sin(th) * 1.3 + y * .004, 67) + .06 * gnoise(th * 6, y * .05 + s, 68);
  let d = rr - R * wob * prof;
  d = Math.max(d, y - H - 2 * gnoise(x * .05, z * .05, 69));
  d = Math.max(d, -(y + 40));
  d += .8 * Math.sin(y * .4 + gnoise(x * .04, z * .04, 70) * 3) + 2.4 * (vnoise3(x * .05, y * .05, z * .05, 71 + s) - .5) + .9 * (vnoise3(x * .16, y * .16, z * .16, 72) - .5);
  return d;
}
function sdArch(f, x, y, z) {
  // 弧線：兩端點之間的拋物線拱，截面半徑由兩端向中間變細
  let best = 1e9;
  for (let i = 0; i < f.pts.length - 1; i++) {
    const a = f.pts[i], b = f.pts[i + 1], abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const l2 = abx * abx + aby * aby + abz * abz, u = clamp(((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / l2, 0, 1);
    const r = mix(a[3], b[3], u), dx = x - a[0] - abx * u, dy = (y - a[1] - aby * u) * 1.25, dz = z - a[2] - abz * u;
    best = smin(best, Math.hypot(dx, dy, dz) - r, 6);
  }
  return best + 2.2 * (vnoise3(x * .06, y * .06, z * .06, 73) - .5) + .8 * Math.sin(y * .5) + .7 * (vnoise3(x * .2, y * .2, z * .2, 74) - .5);
}
function sdMassif(f, x, y, z) {
  let d = 1e9;
  for (const b of f.blobs) d = smin(d, Math.hypot((x - b[0]) / b[3], (y - b[1]) / b[4], (z - b[2]) / b[3]) * Math.min(b[3], b[4]) - Math.min(b[3], b[4]), 20);
  d += 5 * (vnoise3(x * .025, y * .025, z * .025, 75) - .5) + 1.6 * (vnoise3(x * .09, y * .09, z * .09, 76) - .5) + .8 * Math.sin(y * .35);
  // 隧道與水晶洞
  let tun = 1e9;
  for (let i = 0; i < f.tunnel.length - 1; i++) {
    const a = f.tunnel[i], b = f.tunnel[i + 1], abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const u = clamp(((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / (abx * abx + aby * aby + abz * abz), 0, 1);
    tun = smin(tun, Math.hypot(x - a[0] - abx * u, (y - a[1] - aby * u) * 1.3, z - a[2] - abz * u) - mix(a[3], b[3], u), 10);
  }
  const ch = f.chamber; tun = smin(tun, Math.hypot(x - ch[0], (y - ch[1]) * 1.6, z - ch[2]) - ch[3], 18);
  tun += 1.5 * (vnoise3(x * .08, y * .08, z * .08, 77) - .5);
  return smax(d, -tun, 4);
}
const SDF_FN = { island: sdIsland, pillar: sdPillar, arch: sdArch, massif: sdMassif };
// ── Surface Nets（含窄帶加速：先粗取樣，遠離表面的區塊直接跳過） ──
function* surfaceNets(f, cell, budget) {
  const mn = f.bmin, mx = f.bmax;
  const nx = Math.ceil((mx[0] - mn[0]) / cell) + 1, ny = Math.ceil((mx[1] - mn[1]) / cell) + 1, nz = Math.ceil((mx[2] - mn[2]) / cell) + 1;
  const D = new Float32Array(nx * ny * nz), fn = SDF_FN[f.type];
  const B = 4, Lip = 1.6;
  let t0 = performance.now();
  for (let bz = 0; bz < nz; bz += B) {
    for (let by = 0; by < ny; by += B) for (let bx = 0; bx < nx; bx += B) {
      const cx = mn[0] + (bx + B / 2) * cell, cy = mn[1] + (by + B / 2) * cell, cz = mn[2] + (bz + B / 2) * cell;
      const dc = fn(f, cx, cy, cz), rad = B * cell * .87 * Lip;
      const ex = Math.min(nx, bx + B + 1), ey = Math.min(ny, by + B + 1), ez = Math.min(nz, bz + B + 1);
      if (Math.abs(dc) > rad) { const v = dc > 0 ? cell * 4 : -cell * 4; for (let k = bz; k < ez; k++) for (let j = by; j < ey; j++) for (let i = bx; i < ex; i++) { const o = (k * ny + j) * nx + i; if (D[o] === 0) D[o] = v; } continue; }
      for (let k = bz; k < ez; k++) for (let j = by; j < ey; j++) for (let i = bx; i < ex; i++) { const o = (k * ny + j) * nx + i; D[o] = fn(f, mn[0] + i * cell, mn[1] + j * cell, mn[2] + k * cell) || 1e-6; }
    }
    if (budget && performance.now() - t0 > budget) { yield; t0 = performance.now(); }
  }
  // 每個跨越表面的格子放一個頂點
  const vid = new Int32Array(nx * ny * nz).fill(-1); const P = [];
  const c8 = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let m = 0;
      for (let n = 0; n < 8; n++) { const v = D[((k + (n >> 2)) * ny + j + ((n >> 1) & 1)) * nx + i + (n & 1)]; c8[n] = v; if (v < 0) m |= 1 << n; }
      if (m === 0 || m === 255) continue;
      let sx = 0, sy = 0, sz = 0, ne = 0;
      for (let e = 0; e < 12; e++) {
        const a = EDGES[e * 2], b = EDGES[e * 2 + 1], va = c8[a], vb = c8[b]; if ((va < 0) === (vb < 0)) continue;
        const t = va / (va - vb); sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; ne++;
      }
      vid[(k * ny + j) * nx + i] = P.length / 3; P.push(mn[0] + (i + sx / ne) * cell, mn[1] + (j + sy / ne) * cell, mn[2] + (k + sz / ne) * cell);
    }
    if (budget && performance.now() - t0 > budget) { yield; t0 = performance.now(); }
  }
  const I = [];
  const at = (i, j, k) => vid[(k * ny + j) * nx + i];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = D[(k * ny + j) * nx + i] < 0;
    if ((D[(k * ny + j) * nx + i + 1] < 0) !== s) { const a = at(i, j - 1, k - 1), b = at(i, j, k - 1), c = at(i, j - 1, k), d = at(i, j, k); if (a >= 0 && b >= 0 && c >= 0 && d >= 0) { if (s) I.push(a, b, d, a, d, c); else I.push(a, d, b, a, c, d); } }
    if ((D[(k * ny + j + 1) * nx + i] < 0) !== s) { const a = at(i - 1, j, k - 1), b = at(i, j, k - 1), c = at(i - 1, j, k), d = at(i, j, k); if (a >= 0 && b >= 0 && c >= 0 && d >= 0) { if (s) I.push(a, d, b, a, c, d); else I.push(a, b, d, a, d, c); } }
    if ((D[((k + 1) * ny + j) * nx + i] < 0) !== s) { const a = at(i - 1, j - 1, k), b = at(i, j - 1, k), c = at(i - 1, j, k), d = at(i, j, k); if (a >= 0 && b >= 0 && c >= 0 && d >= 0) { if (s) I.push(a, b, d, a, d, c); else I.push(a, d, b, a, c, d); } }
  }
  if (budget) yield;
  // 頂點屬性：法線（距離場梯度）、遮蔽（沿法線取樣）、頂面程度（植被）
  const nv = P.length / 3, V = new Float32Array(nv * 16), e = cell * .5;
  for (let q = 0; q < nv; q++) {
    const x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2];
    let gx = fn(f, x + e, y, z) - fn(f, x - e, y, z), gy = fn(f, x, y + e, z) - fn(f, x, y - e, z), gz = fn(f, x, y, z + e) - fn(f, x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l;
    const a1 = clamp(fn(f, x + gx * 3, y + gy * 3, z + gz * 3) / 3, 0, 1), a2 = clamp(fn(f, x + gx * 10, y + gy * 10, z + gz * 10) / 10, 0, 1);
    const ao = .35 + .65 * (a1 * .5 + a2 * .5);
    const topness = f.type === 'arch' ? sstep(.6, .9, gy) : sstep(.55, .85, gy) * (f.type === 'massif' ? .6 : 1);
    const o = q * 16; V[o] = x; V[o + 1] = y; V[o + 2] = z; V[o + 3] = gx; V[o + 4] = gy; V[o + 5] = gz;
    V[o + 6] = 0; V[o + 7] = 0; V[o + 8] = 1; V[o + 9] = 1; V[o + 10] = 1; V[o + 11] = ao;
    V[o + 12] = 2; V[o + 13] = 0; V[o + 14] = topness; V[o + 15] = f.seed;
    if (budget && (q & 1023) === 1023 && performance.now() - t0 > budget) { yield; t0 = performance.now(); }
  }
  f._out = { V, I: nv > 65535 ? new Uint32Array(I) : new Uint16Array(I) };
}
const EDGES = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7]);
// ── 世界上的岩體配置 ──
const World = {
  feats: [], islands: [], building: null, ready: 0,
  layout() {
    const r = mulberry(WORLDGEN_SEED + 5), F = this.feats;
    const mkIsland = (x, z, y, R, T, drift) => {
      const seed = r() * 100, nsp = 3 + Math.floor(r() * 5), spires = [];
      for (let i = 0; i < nsp; i++) { const a = r() * TAU, d = R * (.2 + r() * .6); spires.push([Math.cos(a) * d, Math.sin(a) * d, R * (.14 + r() * .18), T * (.3 + r() * .7), T * (.45 + r() * .3)]); }
      const hill = r() < .5, lake = R > 90 && r() < .45, lx = (r() - .5) * R * .5, lz = (r() - .5) * R * .5;
      const f = { type: 'island', pos: [x, y, z], R, T, seed, spires, flutes: 5 + Math.floor(r() * 8), drift: drift ? [1.5 + r() * 3, 60 + r() * 80, r() * TAU] : null, lake: lake ? [lx, lz, R * .22] : null,
        topH(px, pz) { let h = 2.5 * gnoise(px * .02 + seed, pz * .02, 80) + 1.2 * gnoise(px * .07, pz * .07 + seed, 81); if (hill) h += R * .35 * Math.exp(-((px - lx * .5) ** 2 + (pz + lz * .5) ** 2) / (R * R * .18)); if (lake) { const dl = Math.hypot(px - lx, pz - lz) / (R * .22); h -= 7 * Math.max(0, 1 - dl * dl); } return h; } };
      f.bmin = [-R * 1.45, -T - R * .05 - 4, -R * 1.45]; f.bmax = [R * 1.45, R * .4 + 8, R * 1.45]; f.size = Math.max(R * 2.6, T);
      F.push(f); this.islands.push(f); return f;
    };
    // 浮空岩柱群：圍繞峽谷上空，高度 380–1350 m
    const C = POI.islandCenter;
    const big = [[C[0] - 120, C[2] + 360, 560, 190, 330], [C[0] + 380, C[2] + 120, 760, 150, 300], [C[0] - 520, C[2] - 140, 690, 130, 280], [C[0] + 160, C[2] - 420, 980, 220, 380], [C[0] - 260, C[2] + 820, 470, 105, 240], [C[0] + 720, C[2] + 560, 640, 120, 260]];
    big.forEach((b, i) => mkIsland(b[0], b[1], b[2], b[3], b[4], i % 3 === 1));
    for (let i = 0; i < 30; i++) { const a = r() * TAU, d = 300 + Math.sqrt(r()) * 1500; const R = 22 + Math.pow(r(), 2) * 100; mkIsland(C[0] + Math.cos(a) * d, C[2] + Math.sin(a) * d, 400 + r() * 950, R, R * (1.5 + r() * 1.8), r() < .35); }
    // 散落各處的小浮空島（遠景）
    const far = [[1600, 900, 820], [2400, 2000, 1100], [-600, 1800, 760], [-2200, -400, 900], [-2600, 1500, 1200], [2800, -600, 980], [100, 2600, 1300], [1200, -3100, 1500]];
    for (const p of far) mkIsland(p[0], p[1], p[2], 50 + r() * 80, 70 + r() * 110, r() < .5);
    // 移除互相重疊的島
    this.islands = this.islands.filter((a, i) => { for (let j = 0; j < i; j++) { const b = this.islands[j]; if (Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]) < (a.R + b.R) * 1.15 && Math.abs(a.pos[1] - b.pos[1]) < (a.T + b.T) * .8) return false; } return true; });
    for (let i = F.length - 1; i >= 0; i--) if (F[i].type === 'island' && !this.islands.includes(F[i])) F.splice(i, 1);
    // 天然石橋：連接相近的大島
    const isl = this.islands.slice().sort((a, b) => b.R - a.R).slice(0, 14);
    let nb = 0;
    for (let i = 0; i < isl.length && nb < 8; i++) for (let j = i + 1; j < isl.length && nb < 8; j++) {
      const a = isl[i], b = isl[j], dx = b.pos[0] - a.pos[0], dz = b.pos[2] - a.pos[2], d = Math.hypot(dx, dz);
      if (d > (a.R + b.R) * 1.05 + 30 && d < (a.R + b.R) + 420 && Math.abs(a.pos[1] - b.pos[1]) < 140) {
        const ux = dx / d, uz = dz / d;
        const p0 = [a.pos[0] + ux * a.R * .8, a.pos[1] - 10, a.pos[2] + uz * a.R * .8], p1 = [b.pos[0] - ux * b.R * .8, b.pos[1] - 10, b.pos[2] - uz * b.R * .8];
        this.addArch(p0, p1, -(d * .12), 9 + r() * 6); nb++;
      }
    }
    // 地面的張家界岩柱：峽谷北側與高原邊緣
    for (let i = 0; i < 70; i++) {
      const x = 900 + r() * 2100, z = -1700 + r() * 1500; const g = heightCoarse(x, z);
      if ((flagAt(x, z) & 1) || g < 30) continue;
      const near = this.feats.some(f => f.type === 'pillar' && Math.hypot(f.pos[0] - x, f.pos[2] - z) < f.R + 70); if (near) continue;
      this.addPillar(x, g - 15, z, 14 + r() * 32, 90 + r() * 260);
    }
    // 海蝕柱與海上石拱（潟湖外）
    for (let i = 0; i < 24; i++) {
      const z = -1500 + r() * 2900, x = coastX(z) - 120 - r() * 650, g = heightCoarse(x, z);
      if (g > -1 || this.feats.some(f => f.type === 'pillar' && Math.hypot(f.pos[0] - x, f.pos[2] - z) < 90)) continue;
      this.addPillar(x, g - 10, z, 12 + r() * 26, -g + 30 + r() * 90);
    }
    this.addArch([-1480, -12, -330], [-1640, -12, -230], 70, 13);
    this.addArch([-1690, -15, 560], [-1600, -15, 720], 60, 11);
    this.addArch([1500, heightCoarse(1500, -600) - 5, -600], [1660, heightCoarse(1660, -480) - 5, -480], 85, 14);
    // 洞穴岩體：峽谷南壁旁
    const mc = POI.cave, gy = heightCoarse(mc[0], mc[2]);
    const m = { type: 'massif', pos: [mc[0], gy, mc[2]], seed: 7, blobs: [[0, 60, 0, 150, 110], [-90, 40, 60, 110, 90], [110, 70, -40, 120, 120], [20, 140, -60, 100, 70]],
      tunnel: [[-210, 22, 30, 16], [-120, 18, 10, 18], [-40, 16, -10, 20], [30, 20, -30, 22]], chamber: [70, 38, -40, 52] };
    m.bmin = [-280, -30, -220]; m.bmax = [260, 230, 220]; m.size = 520; F.push(m);
    for (const f of F) { f.cx = f.pos[0] + (f.bmin[0] + f.bmax[0]) / 2; f.cy = f.pos[1] + (f.bmin[1] + f.bmax[1]) / 2; f.cz = f.pos[2] + (f.bmin[2] + f.bmax[2]) / 2; f.rad = Math.hypot(f.bmax[0] - f.bmin[0], f.bmax[1] - f.bmin[1], f.bmax[2] - f.bmin[2]) / 2; f.off = [0, 0, 0]; f.lod = -1; f.mesh = null; }
  },
  minExt(f) { return Math.min(f.bmax[0] - f.bmin[0], f.bmax[1] - f.bmin[1], f.bmax[2] - f.bmin[2]); },
  coarseCell(f) { return clamp(Math.min(f.size / 22, this.minExt(f) / 7), 2.5, 20); },
  addPillar(x, y, z, R, H) { const f = { type: 'pillar', pos: [x, y, z], R, H, seed: (x * 13 + z * 7) % 97 }; f.bmin = [-R * 1.5, -42, -R * 1.5]; f.bmax = [R * 1.5, H + 6, R * 1.5]; f.size = Math.max(H, R * 3); this.feats.push(f); return f; },
  addArch(p0, p1, sag, rad) {
    const pts = [], n = 8, mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
    for (let i = 0; i <= n; i++) { const t = i / n, y = mix(p0[1], p1[1], t) + sag * 4 * t * (1 - t) * -1; pts.push([mix(p0[0], p1[0], t) - mid[0], y - mid[1], mix(p0[2], p1[2], t) - mid[2], rad * (1.35 - .55 * Math.sin(Math.PI * t))]); }
    let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const p of pts) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k] - p[3] * 1.6 - 4); mx[k] = Math.max(mx[k], p[k] + p[3] * 1.6 + 4); }
    const f = { type: 'arch', pos: mid, pts, seed: (p0[0] * 3 + p1[2]) % 89, bmin: mn, bmax: mx, size: Math.hypot(mx[0] - mn[0], mx[2] - mn[2]) }; this.feats.push(f); return f;
  },
  // 世界座標的距離（碰撞、相機避障、生物）
  sdf(p) {
    let d = 1e9;
    for (const f of this.feats) {
      const dx = p[0] - f.cx - f.off[0], dy = p[1] - f.cy - f.off[1], dz = p[2] - f.cz - f.off[2], dd = Math.hypot(dx, dy, dz) - f.rad;
      if (dd > 40 || dd > d) continue;
      const v = SDF_FN[f.type](f, p[0] - f.pos[0] - f.off[0], p[1] - f.pos[1] - f.off[1], p[2] - f.pos[2] - f.off[2]);
      if (v < d) { d = v; this._last = f; }
    }
    return d;
  },
  sdfNormal(p) { const e = .5, a = this.sdf([p[0] + e, p[1], p[2]]) - this.sdf([p[0] - e, p[1], p[2]]), b = this.sdf([p[0], p[1] + e, p[2]]) - this.sdf([p[0], p[1] - e, p[2]]), c = this.sdf([p[0], p[1], p[2] + e]) - this.sdf([p[0], p[1], p[2] - e]); return norm([a, b, c]); },
  // 往下找站立面（地形或岩體頂）：回傳高度與所在岩體
  groundBelow(x, y, z, maxDrop = 60) {
    let gh = heightAt(x, z), on = null;
    for (const f of this.feats) {
      if (Math.abs(x - f.cx - f.off[0]) > f.rad || Math.abs(z - f.cz - f.off[2]) > f.rad) continue;
      const top = f.pos[1] + f.off[1] + f.bmax[1]; if (y < f.pos[1] + f.off[1] + f.bmin[1] - 2) continue;
      // 由上往下步進找表面
      let yy = Math.min(y + 2, top), prev = SDF_FN[f.type](f, x - f.pos[0] - f.off[0], yy - f.pos[1] - f.off[1], z - f.pos[2] - f.off[2]);
      if (prev < 0) continue;
      for (let i = 0; i < 40 && yy > y - maxDrop; i++) {
        const st = Math.max(.4, prev * .8); const ny = yy - st, v = SDF_FN[f.type](f, x - f.pos[0] - f.off[0], ny - f.pos[1] - f.off[1], z - f.pos[2] - f.off[2]);
        if (v < 0) { const s = yy - st * prev / (prev - v); if (s > gh) { gh = s; on = f; } break; }
        yy = ny; prev = v;
      }
    }
    return [gh, on];
  },
  update(dt) {
    const t = Frame.t;
    for (const f of this.islands) if (f.drift) { const [A, P, ph] = f.drift, w = TAU / P; const ox = f.off[0], oy = f.off[1], oz = f.off[2]; f.off = [Math.sin(t * w + ph) * A, Math.sin(t * w * 1.7 + ph) * A * .3, Math.cos(t * w + ph) * A]; f.vel = [(f.off[0] - ox) / dt, (f.off[1] - oy) / dt, (f.off[2] - oz) / dt]; }
  },
  // 依距離決定網格精細度，背景逐步建立
  stream() {
    const cam = Cam.pos; let best = null, bd = 1e9;
    for (const f of this.feats) {
      const d = Math.max(0, Math.hypot(cam[0] - f.cx, cam[1] - f.cy, cam[2] - f.cz) - f.rad);
      const want = d < 1100 ? 2 : 1;
      f.dist = d;
      if (f.lod < want && f !== (this.building && this.building.f)) { const score = d - (want - f.lod) * 2000; if (score < bd) { bd = score; best = [f, want]; } }
    }
    if (!this.building && best) { const [f, lv] = best; const cell = lv === 1 ? World.coarseCell(f) : clamp(Math.min(f.size / 70, World.minExt(f) / 18), 1.2, 5) / Q.featRes; this.building = { f, lv, it: surfaceNets(f, cell, 6) }; }
    if (this.building) {
      const b = this.building; const r = b.it.next();
      if (r.done) { const f = b.f; if (f.mesh) { GFX.free(f.mesh.vb); GFX.free(f.mesh.ib); } const o = f._out; f._out = null; f.mesh = o.I.length ? { vb: GFX.vbuf(o.V), ib: GFX.ibuf(o.I), count: o.I.length } : null; f.lod = b.lv; this.building = null; this.ready++; }
    }
  },
  // 載入時：全部先建粗略網格
  async init(onProg) {
    this.layout();
    let i = 0;
    for (const f of this.feats) {
      const it = surfaceNets(f, this.coarseCell(f), 0); while (!it.next().done); const o = f._out; f._out = null;
      f.mesh = o.I.length ? { vb: GFX.vbuf(o.V), ib: GFX.ibuf(o.I), count: o.I.length } : null; f.lod = 1;
      if ((++i & 7) === 0) { onProg && onProg(i / this.feats.length); await yieldFrame(); }
    }
  },
  draw(pipe, planes, shadow) {
    for (const f of this.feats) {
      if (!f.mesh) continue;
      const x = f.cx + f.off[0], y = f.cy + f.off[1], z = f.cz + f.off[2];
      if (!sphereVisible(planes, x, y, z, f.rad)) continue;
      if (!shadow && f.dist > Q.view) continue;
      GFX.draw(pipe, f.mesh, null, 1, new Float32Array([f.pos[0] + f.off[0], f.pos[1] + f.off[1], f.pos[2] + f.off[2], f.type === 'massif' ? 1 : 0]));
    }
  },
};
Hooks.late.push(async (ev, prog) => { if (ev === 'init') await World.init(prog); });
Hooks.update.push(dt => World.update(dt));
Hooks.pipelines.push(P => { P('feature', 'feature', { cull: 'back' }); P('featureSh', 'featureShadow', { target: 'shadow' }); });
Hooks.opaque.push(() => { World.stream(); World.draw(PIPE.feature, Cam.planes, false); });
Hooks.shadow.push((k, P) => World.draw(PIPE.featureSh, P, true));
