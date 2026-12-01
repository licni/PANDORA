/* ───────── atmosphere：時間、太陽、氣態巨行星、衛星、天氣 ─────────
   這顆衛星潮汐鎖定，氣態巨行星永遠掛在東北方天空同一處；太陽每天東升西落，行星的盈虧跟著改變。
   夜晚的主光是行星反射的陽光（偏藍），加上生物發光，所以夜晚不是把白天調暗。
   美術方向：以暮光與夜晚為主角——開場在日落時分，時間在暮光／夜晚走得慢、正午走得快；
   glow（生物發光強度）在太陽西斜時就開始升起，讓發光生態在黃昏即逐漸浮現。 */
const PLANET_DIR = norm([0.50, 0.40, -0.77]);     // 東北方、仰角約 24°
const PLANET_R = 0.21;                            // 視半徑（弧度）約 12°
const MOONS = [{ r: .022, dist: 1, ph: 0, sp: .9, inc: .35, col: [.86, .84, .80] }, { r: .012, dist: 1, ph: 2.4, sp: 1.7, inc: -.2, col: [.75, .62, .5] }];
const TIME_MODES = [{ n: '自動', h: null }, { n: '日出', h: 6.15 }, { n: '正午', h: 12.2 }, { n: '黃昏', h: 18.1 }, { n: '夜晚', h: 23.4 }, { n: '清晨', h: 5.4 }];
const WEATHERS = [
  { n: '晴天', cov: .28, fog: 1, rain: 0, storm: 0, wind: .5 },
  { n: '多雲', cov: .62, fog: 1.4, rain: 0, storm: 0, wind: .8 },
  { n: '陰天', cov: .9, fog: 2.2, rain: 0, storm: 0, wind: .9 },
  { n: '霧天', cov: .55, fog: 9, rain: 0, storm: 0, wind: .2 },
  { n: '雨天', cov: .92, fog: 3.5, rain: .7, storm: 0, wind: 1.3 },
  { n: '雷雨', cov: .98, fog: 4, rain: 1, storm: 1, wind: 2 },
];
const Sky = {
  hour: 17.9, speed: 1 / 40, mode: 0, day: 0,          // speed：每秒經過的遊戲小時（預設 40 秒 = 1 小時）
  weather: 0, wCur: Object.assign({}, WEATHERS[0]), flash: 0, nextBolt: 8, bolt: null,
  sun: [0, 1, 0], sunC: [1, 1, 1], night: 0, glow: 0, dusk: 0, moonC: [0, 0, 0], amb: [.3, .4, .5], ambG: [.1, .1, .1], expo: 0, grade: [1, 1, 1, 1],
  fog: [0, 0, 0, 0], fogC: [.6, .7, .8, .5], cloudOff: [0, 0], aur: 0, meteor: [0, 0, 0, 0], ambT: 0,
  sunDir(h) {
    const a = (h - 6) / 12 * Math.PI;                 // 0：日出（東），π：日落（西）
    return norm([Math.cos(a), Math.sin(a) * .93, Math.sin(a) * .36 + .12]);
  },
  setMode(i) { this.mode = i; if (TIME_MODES[i].h !== null) { this.hour = TIME_MODES[i].h; this.expo = 0; } },  // 跳時段時曝光直接重設，不用慢慢適應
  setWeather(i) { this.weather = i; },
  // CPU 版大氣透射率（與著色器同一組係數）
  trans(L, hKm) {
    const RP = 6360, RA = 6440, BR = [.0058, .0135, .0331], BM = .004 * 1.1;
    const ro = [0, RP + Math.max(hKm, 0), 0];
    const b = dot(ro, L), c = dot(ro, ro) - RA * RA, t = -b + Math.sqrt(Math.max(b * b - c, 0));
    // 被行星擋住（太陽在地平線下）
    const cg = dot(ro, ro) - RP * RP, hg = b * b - cg; if (hg > 0 && -b - Math.sqrt(hg) > 0) return [0, 0, 0];
    let odR = 0, odM = 0; const n = 16, dt = t / n;
    for (let i = 0; i < n; i++) { const p = add(ro, scl(L, dt * (i + .5))), h = len(p) - RP; odR += Math.exp(-h / 8) * dt; odM += Math.exp(-h / 1.2) * dt; }
    return [Math.exp(-(BR[0] * odR + BM * odM)), Math.exp(-(BR[1] * odR + BM * odM)), Math.exp(-(BR[2] * odR + BM * odM))];
  },
  update(dt, camY) {
    // 時間節奏：太陽高掛時快轉，暮光與夜晚放慢（約 3/4 的時間停留在夢幻時段）
    const pace = .45 + 1.9 * sstep(.12, .55, this.sun[1]);
    if (TIME_MODES[this.mode].h === null) { this.hour += dt * this.speed * pace; if (this.hour >= 24) { this.hour -= 24; this.day++; } }
    // 天氣平滑過渡
    const W = WEATHERS[this.weather], k = 1 - Math.exp(-dt * .25);
    for (const f of ['cov', 'fog', 'rain', 'storm', 'wind']) this.wCur[f] += (W[f] - this.wCur[f]) * k;
    const s = this.sunDir(this.hour); this.sun = s;
    const hKm = Math.max(0, camY) / 1000;
    // 太陽：大氣透射後的顏色 × 強度；地平線下平滑熄滅
    const T = this.trans(norm([s[0], Math.max(s[1], -.02) + .015, s[2]]), hKm);
    const vis = sstep(-.035, .03, s[1]), cov = this.wCur.cov;
    const E = 22 * vis * (1 - cov * .55);
    // 異星大氣：低角度的陽光偏粉橘（少一點綠），夕照不會整片變成黃色
    const lowSun = Math.exp(-Math.pow(Math.max(s[1], 0) / .2, 2));
    this.sunC = [T[0] * E, T[1] * E * (1 - .2 * lowSun), T[2] * E * (1 + .06 * lowSun)];
    this.night = 1 - sstep(-.16, .04, s[1]);
    // 生物發光強度：太陽仰角低於約 13° 開始升起，日落時約 75%，入夜全亮；陰雨天也稍微亮一些
    this.glow = Math.max(1 - sstep(-.1, .22, s[1]), cov * .3);
    // 行星反光：被照亮的比例（相位）
    const phase = .5 * (1 - dot(s, PLANET_DIR));
    const pl = .5 * phase * (1 - cov * .6);
    this.moonC = [.55 * pl, .72 * pl, 1.0 * pl];
    // 天光：取天頂與幾個方向的散射平均（每 0.2 秒更新）
    this.ambT -= dt;
    if (this.ambT <= 0 || !this.expo) {
      this.ambT = .2;
      let a = [0, 0, 0]; const dirs = [[0, 1, 0], [.7, .7, 0], [-.7, .7, 0], [0, .7, .7], [0, .7, -.7], [.9, .3, .3], [-.9, .3, -.3]];
      for (const d of dirs) { const c = this.scatterCPU(norm(d), s, 22 * vis, hKm); a = add(a, scl(c, norm(d)[1] + .3)); }
      a = scl(a, 1.6 / dirs.length);
      const nightAmb = [.012, .03, .052].map((x, i) => x + this.moonC[i] * .25);
      this.amb = [Math.max(a[0], nightAmb[0]) * (1 - cov * .25) + cov * .15 * vis, Math.max(a[1], nightAmb[1]) * (1 - cov * .25) + cov * .16 * vis, Math.max(a[2], nightAmb[2]) * (1 - cov * .25) + cov * .17 * vis];
      const sg = Math.max(s[1], 0) * .1;
      this.ambG = [this.amb[0] * .3 + this.sunC[0] * sg * .1, this.amb[1] * .32 + this.sunC[1] * sg * .11, this.amb[2] * .26 + this.sunC[2] * sg * .07];
      // 霧色：地平線方向的天空顏色
      const fh = this.scatterCPU(norm([s[0] * .3 + .7, .05, s[2] * .3]), s, 22 * vis, hKm);
      // 夜霧帶青藍與一點紫：像被發光植物照亮的薄霧
      this.fogC = [Math.max(fh[0], nightAmb[0] * 2.6), Math.max(fh[1], nightAmb[1] * 2.3), Math.max(fh[2], nightAmb[2] * 2.4), .5 + this.wCur.fog * .05];
      // 暮光時霧色偏粉紫（與天空的暮光調色一致）
      const dk = this.dusk; this.fogC = [this.fogC[0] * (1 + .16 * dk), this.fogC[1] * (1 - .1 * dk), this.fogC[2] * (1 + .12 * dk), this.fogC[3]];
    }
    // 暮光強度（曝光與調色都要用，先算好）
    const dusk = Math.exp(-Math.pow(s[1] / .16, 2)) * (1 - this.night * .6); this.dusk = dusk;
    // 曝光：依場景亮度自動調整（夜晚拉高，讓發光生態清楚）
    // 以「18% 灰的地面」亮度為準：陽光（除以 π）＋天光
    const Ls = .18 * ((this.sunC[0] * .2 + this.sunC[1] * .7 + this.sunC[2] * .1) * Math.max(s[1], 0) / Math.PI + (this.amb[0] * .2 + this.amb[1] * .7 + this.amb[2] * .1) * 1.1) + .0006;
    // 夜晚不完全補償：保留夜色，讓發光植物與生物成為主角
    // 暮光也略壓暗：天空保有色彩、不被高曝光沖成白色，地面交給發光植物
    const target = clamp(.26 / Ls * (1 - this.night * .72) * (1 - .5 * this.dusk), .08, 60);
    this.expo = this.expo ? Math.exp(Math.log(this.expo) + (Math.log(target) - Math.log(this.expo)) * (1 - Math.exp(-dt * 1.5))) : target;
    // 調色：黃昏偏暖、夜晚偏青藍
    // 基礎飽和度拉高＋全天候微幅暖調／冷調分離（電影感調色），黃昏／夜晚在此基礎上再加強
    this.grade = [1.02 + .09 * dusk - .05 * this.night, 1 - .02 * dusk - .015 * this.night, .985 - .11 * dusk + .11 * this.night, 1.2 + .1 * dusk + .1 * this.night];
    // 霧：高度指數霧（早晨較濃）＋遠距空氣透視
    const morning = Math.exp(-Math.pow((this.hour - 6.5) / 1.6, 2));
    this.fog = [.00028 * this.wCur.fog * (1 + morning * 2.5 + dusk * .7 + this.night * .9), 1 / 260, 0, .000022 * (1 + this.wCur.fog * .15)];
    // 雲的移動、極光（夜晚偶爾）、流星
    const wind = this.wCur.wind;
    this.cloudOff[0] += dt * 6 * wind; this.cloudOff[1] += dt * 2.5 * wind;
    this.aur = this.night * (.5 + .5 * Math.sin(this.day * 2.1 + 1.3)) * (1 - cov);
    if (this.meteor[3] > 0) this.meteor[3] -= dt * 1.6;
    else if (this.night > .6 && Math.random() < dt * .08) { const a = Math.random() * TAU; this.meteor = [a, .35 + Math.random() * .5, Math.random() * TAU, 1]; }
    // 雷雨：遠方閃電
    this.flash = Math.max(0, this.flash - dt * 5);
    if (this.wCur.storm > .5) { this.nextBolt -= dt; if (this.nextBolt < 0) { this.nextBolt = 3 + Math.random() * 9; this.flash = 1; this.bolt = { a: Math.random() * TAU, t: 0, seed: Math.random() * 100 }; if (typeof Audio3D !== 'undefined') Audio3D.thunder(1.5 + Math.random() * 4); } }
    if (this.bolt) { this.bolt.t += dt; if (this.bolt.t > .5) this.bolt = null; }
  },
  scatterCPU(rd, L, I, hKm) {
    const RP = 6360, RA = 6440, BR = [.0058, .0135, .0331], BM = .004;
    const ro = [0, RP + hKm, 0], b = dot(ro, rd), c = dot(ro, ro) - RA * RA, tmax0 = -b + Math.sqrt(Math.max(b * b - c, 0));
    const cg = dot(ro, ro) - RP * RP, hg = b * b - cg; let tmax = tmax0; if (hg > 0 && -b - Math.sqrt(hg) > 0) tmax = -b - Math.sqrt(hg);
    const n = 12; let sR = [0, 0, 0], sM = [0, 0, 0], odR = 0, odM = 0;
    for (let i = 0; i < n; i++) {
      const t0 = tmax * (i / n) ** 2, t1 = tmax * ((i + 1) / n) ** 2, dt = t1 - t0;
      const p = add(ro, scl(rd, (t0 + t1) / 2)), h = Math.max(0, len(p) - RP), dR = Math.exp(-h / 8) * dt, dM = Math.exp(-h / 1.2) * dt; odR += dR * .5; odM += dM * .5;
      const pn = norm(p), sb = dot(p, L), sc = dot(p, p) - RA * RA, tl = -sb + Math.sqrt(Math.max(sb * sb - sc, 0));
      let lR = 0, lM = 0; for (let k = 0; k < 3; k++) { const q = add(p, scl(L, tl * (k + .5) / 3)), hh = len(q) - RP; lR += Math.exp(-hh / 8) * tl / 3; lM += Math.exp(-hh / 1.2) * tl / 3; }
      if (dot(pn, L) >= -.15) for (let ch = 0; ch < 3; ch++) { const at = Math.exp(-(BR[ch] * (odR + lR) + BM * 1.1 * (odM + lM))); sR[ch] += at * dR; sM[ch] += at * dM; }
      odR += dR * .5; odM += dM * .5;
    }
    const mu = dot(rd, L), pr = .0596831 * (1 + mu * mu), gg = .76, pm = .1193662 * (1 - gg * gg) * (1 + mu * mu) / ((2 + gg * gg) * Math.pow(Math.max(1 + gg * gg - 2 * gg * mu, 1e-4), 1.5));
    return [I * (sR[0] * BR[0] * pr + sM[0] * BM * pm), I * (sR[1] * BR[1] * pr + sM[1] * BM * pm), I * (sR[2] * BR[2] * pr + sM[2] * BM * pm)];
  },
  timeStr() { const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60); return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; },
};
