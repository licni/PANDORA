/* ───────── terrain：高度場 ─────────
   大尺度地形（海岸、山脈、高原、峽谷、河道、湖）先算在 1024² 網格（每格 8 m），
   近景再加上依岩性變化的細節噪聲。碰撞、植被擺放、網格建立都用同一個 heightAt()，所以腳不會浮空或陷入。 */
const HG = 1024, HCELL = WORLD / HG;
const HM = new Float32Array(HG * HG);        // 高度（公尺）
const HD = new Float32Array(HG * HG);        // 細節振幅
const HB = new Uint8Array(HG * HG * 4);      // 生態：r 森林、g 花海、b 沙色、a 珊瑚
const WL = new Float32Array(HG * HG);        // 內陸水面高度（河、湖）；0 = 海
const HX = new Uint8Array(HG * HG);          // 旗標：1 峽谷 2 河 4 湖 8 沙灘
const _mh = { h: 0, forest: 0, flower: 0, sand: 0, reef: 0, det: 0, wl: 0, flag: 0 };
function bowl(t) { t = clamp(t, 0, 1); return 1 - t * t * (3 - 2 * t); }
// 大尺度高度（解析式，世界外也能算，用在遠景延伸）
// 距離場：把折線逐段點陣化到網格（只算每段附近的格子），避免每格都對整條折線求距離
function distField(L, maxR) {
  const D = new Float32Array(HG * HG).fill(1e9), T = new Float32Array(HG * HG);
  let total = 0; const acc = [0]; for (let i = 0; i < L.length - 1; i++) { total += Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]); acc.push(total); }
  for (let s = 0; s < L.length - 1; s++) {
    const ax = L[s][0], az = L[s][1], bx = L[s + 1][0], bz = L[s + 1][1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, sl = Math.sqrt(l2);
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - maxR + HALF) / HCELL)), i1 = Math.min(HG - 1, Math.ceil((Math.max(ax, bx) + maxR + HALF) / HCELL));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - maxR + HALF) / HCELL)), j1 = Math.min(HG - 1, Math.ceil((Math.max(az, bz) + maxR + HALF) / HCELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = -HALF + (i + .5) * HCELL, z = -HALF + (j + .5) * HCELL, u = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
      const d = Math.hypot(x - ax - dx * u, z - az - dz * u), k = j * HG + i;
      if (d < D[k]) { D[k] = d; T[k] = (acc[s] + sl * u) / total; }
    }
  }
  return { D, T };
}
let DF_CAN = null, DF_RIV = null;
function macroHeight(x, z, inner, k) {
  const o = _mh; o.flag = 0; o.wl = 0;
  const cx = coastX(z), c = x - cx;                                      // 離海岸（正＝陸地）
  // ── 陸地 ──
  const hills = fbm2(x * .0011, z * .0011, 4, 21) * .5 + .5;
  let land = 3 + 34 * sstep(0, 520, c) + 46 * hills * sstep(0, 900, c);
  const plateau = sstep(600, 1500, x + 140 * gnoise(x * .002, z * .002, 23)) * sstep(-700, 100, z);
  if (plateau > 0) land += plateau * (150 + 70 * fbm2(x * .0016, z * .0016, 3, 24));
  const mtn = sstep(-900, -1900, z + 260 * fbm2(x * .0009, 3.1, 3, 25)) * sstep(-200, 500, c);
  if (mtn > 0) {
    const rg = ridge2(x * .00055, z * .00055, 5, 26), rg2 = ridge2(x * .0024, z * .0024, 3, 34);
    land += mtn * (90 + 900 * Math.pow(rg, 1.5) + 120 * rg2 * (.3 + rg) + 60 * Math.pow(Math.max(0, gnoise(x * .004, z * .004, 35)), 2));
  }
  // 西北海岬：海岸懸崖
  const cliffZ = sstep(-1300, -2000, z);
  land += cliffZ * 70 * sstep(0, 60, c);
  // ── 海洋 ──
  const d = -c;
  const reefZone = sstep(-900, -500, z) * sstep(1700, 1300, z);
  let sea = 0;
  if (c < 80) {
  sea = -1.2 - 7 * sstep(0, 160, d);                                // 淺灘到潟湖
  const reefD = 430 + 60 * fbm2(z * .003, 2.2, 2, 27);
  const reefRidge = Math.exp(-Math.pow((d - reefD) / 55, 2));
  sea = mix(sea, Math.max(sea, -1.6 - 1.5 * fbm2(x * .02, z * .02, 2, 28)), reefRidge * reefZone);
  sea -= sstep(reefD + 40, reefD + 700, d) * (40 + 30 * (1 - reefZone));
  sea -= sstep(1100, 2600, d) * 230;
  sea += 14 * fbm2(x * .004, z * .004, 3, 29) * sstep(80, 400, d);
  const tr = Math.exp(-Math.pow((x + 3300 + 120 * fbm2(z * .0012, 5.5, 2, 30)) / 280, 2));
  sea -= tr * 360 * sstep(-3800, -2600, z) * sstep(3800, 2600, z);
  }
  // ── 海陸交界：沙灘緩坡 ──
  const bw = mix(70, 18, cliffZ);
  let h;
  if (c > bw) h = land; else if (c < -bw) h = sea;
  else { const t = sstep(-bw, bw, c); h = mix(sea, land, t); }
  if (c > -40 && c < 120 && cliffZ < .5) { o.flag |= 8; }
  // ── 峽谷 ──
  if (inner) {
    const dc = DF_CAN.D[k], tc = DF_CAN.T[k];
    if (dc < 520) {
      const floor = CAN_H[Math.round(tc * (CAN_H.length - 1))][0];
      const w = 70 + 40 * gnoise(tc * 9, 3.3, 31), wall = 70 + 50 * gnoise(tc * 7, 8.1, 32);
      const k = sstep(w, w + wall, dc);
      const terr = k + .06 * Math.sin(k * Math.PI * 7);                 // 岩層台階
      const ch = floor - 6 * Math.exp(-Math.pow(dc / 22, 2));
      const nh = mix(ch, Math.max(h, floor + 40), clamp(terr, 0, 1));
      if (nh < h) { h = mix(h, nh, sstep(520, 380, dc)); if (dc < w + 10) o.flag |= 1; }
      if (dc < 26) o.wl = Math.max(o.wl, floor - 1.5);
    }
    // ── 河流 ──
    for (let ri = 0; ri < RIVERS.length; ri++) {
      const r = RIVERS[ri], dr = DF_RIV[ri].D[k], trv = DF_RIV[ri].T[k];
      if (dr < r.w * 4) {
        const lev = r.H[Math.round(trv * (r.H.length - 1))][0];
        const bed = lev - 3.2 * bowl(dr / r.w) - .6;
        const bank = mix(bed, h, sstep(r.w * .8, r.w * 3.5, dr));
        if (bank < h) h = bank;
        if (h < lev + .2 && dr < r.w * 1.4) { o.wl = Math.max(o.wl, lev); o.flag |= 2; }
        if (lev > 2 && h < lev + 2) h = Math.min(h, mix(bed, lev + 1.5, sstep(r.w, r.w * 2.5, dr)));
      }
    }
    // ── 湖 ──
    const dl = Math.hypot(x - POI.lake[0], z - POI.lake[2]) * (1 + .18 * gnoise(Math.atan2(z - POI.lake[2], x - POI.lake[0]) * 1.6, 4.4, 33));
    const lakeL = POI.lakeLevel;
    if (dl < POI.lakeR * 2.2) { const bed = lakeL - 14 * bowl(dl / POI.lakeR); const nh = mix(bed, h, sstep(POI.lakeR * .85, POI.lakeR * 2, dl)); if (nh < h) h = nh; if (dl < POI.lakeR * 1.1) { o.wl = Math.max(o.wl, lakeL); o.flag |= 4; } }
  }
  // ── 生態 ──
  const moist = fbm2(x * .0014, z * .0014, 3, 40) * .5 + .5;
  o.forest = sat((1 - plateau * .85) * (1 - mtn * .7) * sstep(60, 300, c) * (.45 + .8 * moist) - sstep(380, 900, h) * .9);
  o.flower = sat(plateau * sstep(.48, .7, fbm2(x * .004, z * .004, 2, 41) * .5 + .5) + (1 - o.forest) * sstep(.62, .8, fbm2(x * .006, z * .006, 2, 42) * .5 + .5) * sstep(30, 120, c) * .7);
  o.sand = sandTypeAt(z);
  o.reef = sat(reefZone * sstep(30, 200, d) * sstep(900, 560, d) + Math.exp(-Math.pow((d - 600) / 300, 2)) * .25 * sstep(-2000, -900, z) * sstep(2500, 1700, z));
  o.det = .6 + 4.0 * mtn + 1.6 * plateau * .4 + 2.5 * cliffZ * sstep(0, 80, c) + (c < 0 ? 1.5 * sstep(0, 200, d) : 0);
  o.h = h;
  return o;
}
// 建立網格（分批進行，讓載入畫面可以更新）
async function buildHeightGrid(onProg) {
  DF_CAN = distField(CAN_L, 540); DF_RIV = RIVERS.map(r => distField(r.L, r.w * 4.2));
  for (let j = 0; j < HG; j++) {
    const z = -HALF + (j + .5) * HCELL;
    for (let i = 0; i < HG; i++) {
      const x = -HALF + (i + .5) * HCELL, k = j * HG + i, m = macroHeight(x, z, true, k);
      HM[k] = m.h; HD[k] = m.det; WL[k] = m.wl; HX[k] = m.flag;
      HB[k * 4] = m.forest * 255; HB[k * 4 + 1] = m.flower * 255; HB[k * 4 + 2] = m.sand * 255; HB[k * 4 + 3] = m.reef * 255;
    }
    if ((j & 15) === 15) { onProg && onProg(j / HG); await yieldFrame(); }
  }
  // 坡度越陡，細節越強（岩壁上的凹凸）
  for (let j = 1; j < HG - 1; j++) for (let i = 1; i < HG - 1; i++) {
    const k = j * HG + i, gx = (HM[k + 1] - HM[k - 1]) / (2 * HCELL), gz = (HM[k + HG] - HM[k - HG]) / (2 * HCELL), s = Math.hypot(gx, gz);
    HD[k] = Math.min(9, HD[k] + sstep(.5, 1.6, s) * 5);
  }
}
// 雙線性取樣
function gridSample(A, x, z) {
  const fx = (x + HALF) / HCELL - .5, fz = (z + HALF) / HCELL - .5;
  let i = Math.floor(fx), j = Math.floor(fz); const u = fx - i, v = fz - j;
  i = clamp(i, 0, HG - 2); j = clamp(j, 0, HG - 2);
  const k = j * HG + i; return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + HG] * (1 - u) + A[k + HG + 1] * u) * v;
}
const inWorld = (x, z) => x > -HALF + 8 && x < HALF - 8 && z > -HALF + 8 && z < HALF - 8;
// 細節：近景的岩石凹凸與地面起伏
function detailAt(x, z, amp) {
  return amp * (gnoise(x * .031, z * .031, 51) * .55 + gnoise(x * .083, z * .083, 52) * .28 + gnoise(x * .21, z * .21, 53) * .12) + .35 * gnoise(x * .5, z * .5, 54);
}
// 地面高度（含細節）：碰撞、擺放、網格共用
function heightAt(x, z) {
  if (inWorld(x, z)) return gridSample(HM, x, z) + detailAt(x, z, gridSample(HD, x, z));
  const m = macroHeight(x, z, false); return m.h + detailAt(x, z, m.det);
}
function heightCoarse(x, z) { return inWorld(x, z) ? gridSample(HM, x, z) : macroHeight(x, z, false).h; }
function normalAt(x, z, e = 1) { const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e); return norm([-hx, 2 * e, -hz]); }
// 水面高度：內陸河湖，否則為海平面
function waterLevelAt(x, z) { if (!inWorld(x, z)) return SEA; const w = gridSample(WL, x, z); return w > .5 ? w : SEA; }
function biomeAt(x, z) {
  if (!inWorld(x, z)) return [0, 0, 0, 0];
  const fx = Math.round((x + HALF) / HCELL - .5), fz = Math.round((z + HALF) / HCELL - .5), k = (clamp(fz, 0, HG - 1) * HG + clamp(fx, 0, HG - 1)) * 4;
  return [HB[k] / 255, HB[k + 1] / 255, HB[k + 2] / 255, HB[k + 3] / 255];
}
function flagAt(x, z) { if (!inWorld(x, z)) return 0; const fx = Math.round((x + HALF) / HCELL - .5), fz = Math.round((z + HALF) / HCELL - .5); return HX[clamp(fz, 0, HG - 1) * HG + clamp(fx, 0, HG - 1)]; }
// 上傳到顯示卡（給水深、遠景陰影、草地顏色用）
function uploadHeightTex() {
  const h = new Float32Array(HG * HG); for (let i = 0; i < h.length; i++) h[i] = (HM[i] + 800) / 1600;
  const tH = GFX.tex({ w: HG, h: HG, fmt: 'r16f', data: GFX.kind === 'webgpu' ? h : h, wrap: 'clamp' });
  const tB = GFX.tex({ w: HG, h: HG, fmt: 'rgba8', data: HB, wrap: 'clamp' });
  GFX.setGlobalTex('tHeight', tH); GFX.setGlobalTex('tBiome', tB);
}
// 生態區域名稱（HUD）
function regionName(x, y, z) {
  const wl = waterLevelAt(x, z), gh = heightAt(x, z);
  if (y > 300 && (y - gh) > 150) return Math.hypot(x - POI.islandCenter[0], z - POI.islandCenter[2]) < 2200 ? '浮空岩柱群' : '高空';
  if (y < wl) { const d = wl - gh; return gh < -250 ? '深海溝' : gh < -60 ? '遠洋' : biomeAt(x, z)[3] > .25 ? '珊瑚礁' : wl > 1 ? '河湖' : '淺海潟湖'; }
  if (flagAt(x, z) & 1) return '峽谷';
  const b = biomeAt(x, z), c = x - coastX(z);
  if (c < 130 && gh < 12) return '海岸沙灘';
  if (gh > 380) return '山脈';
  if (b[0] > .45) return '巨木森林';
  if (b[1] > .4) return '花海草原';
  return x > 600 ? '高地草原' : '林緣草地';
}
