/* ───────── shaders：天空 LUT、天空穹頂（太陽、氣態巨行星與環、衛星、星空、星雲、極光、流星、卷雲、閃電）、體積雲 ───────── */
PROGS.skyLut = {
  vout: [['uv', 'vec2f']], libs: ['atmo'],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut { var o: VOut; o.clip = fsPos(a.vid); o.uv = fsUV(a.vid); return o; }
fn frag(v: VOut) -> vec4f {
  let rd: vec3f = skyLutDir(v.uv);
  let hk: f32 = max(g.cam.y, 0.0) * 0.001;
  let sunI: f32 = 22.0 * sstep(-0.2, 0.0, g.sun.y);
  var c: vec3f = scatter(rd, g.sun.xyz, vec3f(sunI), hk);
  // 夜晚：行星反光造成的微弱天光（偏藍）
  c = c + scatter(rd, g.planet.xyz, g.moonC.rgb * 1.6, hk);
  c = c + vec3f(0.0016, 0.0024, 0.0045);
  // 暮光調色（寫進天空 LUT，天空、霧與反射一致）：地平線偏桃粉、往天頂轉藍紫，
  // 日落方向的黃色轉為橘粉；背對太陽的低空有一條粉紫色光帶
  let dk: f32 = g.sun.w;
  if (dk > 0.001) {
    let upk: f32 = sstep(0.0, 0.55, rd.y);
    let tint: vec3f = mix(vec3f(1.28, 0.8, 1.0), vec3f(0.72, 0.78, 1.4), upk);
    let sh: vec2f = normalize(g.sun.xz + vec2f(1e-4, 0.0)); let rh: vec2f = normalize(rd.xz + vec2f(1e-4, 0.0));
    let toward: f32 = sat(dot(rh, sh)); let anti: f32 = sat(-dot(rh, sh));
    let warm: vec3f = mix(vec3f(1.0), vec3f(1.04, 0.8, 0.95), toward * (1.0 - upk));
    let bx: f32 = (rd.y - 0.1) / 0.09; let belt: f32 = exp(-bx * bx) * anti;  // 不用 pow：負底數在部分 GPU 上是未定義行為
    c = c * mix(vec3f(1.0), tint * warm, dk * 0.75) + vec3f(0.55, 0.2, 0.5) * luma(c) * belt * dk * 1.6;
  }
  return vec4f(c, 1.0);
}` };
SHLIB.skyfx = { deps: ['atmo'], code: /*wgsl*/`
fn starField(rd: vec3f) -> vec3f {
  let p: vec3f = rd * 220.0; let c: vec3f = floor(p); let f: vec3f = fract(p) - 0.5;
  let h: f32 = hash13(c); let h2: f32 = hash13(c + 17.0);
  let pos: vec3f = vec3f(hash13(c + 3.1), hash13(c + 7.7), hash13(c + 11.3)) - 0.5;
  let d: f32 = length(f - pos * 0.7);
  let s: f32 = sstep(0.08, 0.0, d) * sstep(0.955, 0.995, h);
  let tw: f32 = 0.75 + 0.25 * sin(g.cam.w * (2.0 + h2 * 5.0) + h * 40.0);
  let col: vec3f = mix(vec3f(0.7, 0.8, 1.0), vec3f(1.0, 0.85, 0.65), h2);
  return col * s * tw * (2.0 + 12.0 * pow(h2, 6.0));
}
fn nebula(rd: vec3f) -> vec3f {
  let ax: vec3f = normalize(vec3f(0.3, 0.55, 0.78));
  let b: f32 = dot(rd, ax); let band: f32 = exp(-b * b * 9.0);
  // 用投影到星系帶平面的座標取樣（atan2 會在正西方留下一條接縫）
  let t1: vec3f = normalize(cross(ax, vec3f(0.0, 1.0, 0.0))); let t2: vec3f = cross(ax, t1);
  let q: vec2f = vec2f(dot(rd, t1) * 4.0, dot(rd, t2) * 4.0 + b * 2.0);
  let n: f32 = fbmT(q * 9.0, 4); let n2: f32 = fbmT(q * 23.0 + vec2f(4.0, 1.0), 3);
  let dust: f32 = sstep(0.42, 0.62, n2);
  var c: vec3f = mix(vec3f(0.35, 0.12, 0.55), vec3f(0.05, 0.42, 0.55), sstep(0.35, 0.65, n)) * sstep(0.32, 0.72, n) * band;
  c = c * (1.0 - dust * 0.8) + vec3f(0.6, 0.55, 0.7) * band * pow(sat(n * 1.3 - 0.2), 3.0) * 0.6;
  return c * 0.08;
}
fn aurora(rd: vec3f) -> vec3f {
  if (rd.y < 0.02 || g.cld.z < 0.01) { return vec3f(0.0); }
  var acc: vec3f = vec3f(0.0);
  for (var i: i32 = 0; i < 6; i++) {
    let h: f32 = 1.0 + f32(i) * 0.09;
    let p: vec2f = rd.xz / max(rd.y, 0.05) * h * 0.4;
    let curtain: f32 = nz(vec2f(p.x * 18.0 + g.cam.w * 0.6, p.y * 3.0) ).r;
    let str: f32 = sstep(0.45, 0.75, nz(vec2f(p.x * 40.0, p.y * 40.0 + g.cam.w * 0.3)).g);
    let k: f32 = sstep(0.5, 0.7, curtain) * (0.4 + 0.6 * str) * sstep(0.02, 0.12, rd.y) * sstep(0.7, 0.25, rd.y);
    acc = acc + mix(vec3f(0.1, 1.0, 0.55), vec3f(0.7, 0.2, 1.0), f32(i) / 6.0) * k;
  }
  return acc * 0.045 * g.cld.z;
}
// 氣態巨行星（固定在天空）：緯向條紋、亂流、晨昏線、大氣邊緣光、環
fn gasGiant(rd: vec3f, base: vec3f) -> vec3f {
  let P: vec3f = g.planet.xyz; let R: f32 = g.planet.w;
  let Pr: vec3f = normalize(cross(vec3f(0.0, 1.0, 0.0), P)); let Pu: vec3f = cross(P, Pr);
  let A: vec3f = normalize(Pu * 0.93 + Pr * 0.36);
  let sR: f32 = sin(R);
  // 環：與自轉軸垂直的平面
  var c: vec3f = base;
  let den: f32 = dot(rd, A);
  var ringHit: f32 = 0.0; var ringCol: vec3f = vec3f(0.0); var ringT: f32 = 1e9;
  if (abs(den) > 1e-4) {
    let t: f32 = dot(P, A) / den; let hp: vec3f = rd * t; let rr: f32 = length(hp - P) / sR;
    if (t > 0.0 && rr > 1.35 && rr < 2.25) {
      let bands: f32 = nz(vec2f(rr * 70.0, 0.5)).r * 0.6 + nz(vec2f(rr * 210.0, 1.5)).g * 0.4;
      let gap: f32 = sstep(1.70, 1.72, rr) * sstep(1.80, 1.78, rr);
      ringHit = sstep(1.35, 1.42, rr) * sstep(2.25, 2.12, rr) * (0.35 + 0.65 * bands) * (1.0 - gap * 0.85);
      let lit: f32 = 0.55 + 0.45 * max(dot(A * sign(den), g.sun.xyz), 0.0);
      ringCol = mix(vec3f(0.78, 0.74, 0.68), vec3f(0.55, 0.62, 0.72), bands) * lit; ringT = t;
    }
  }
  let pc: f32 = dot(rd, P);
  var planetVis: f32 = 0.0; var pcol: vec3f = vec3f(0.0); var tP: f32 = 1e9;
  if (pc > cos(R * 1.08)) {
    let u: f32 = dot(rd, Pr) / sR; let w: f32 = dot(rd, Pu) / sR; let r2: f32 = u * u + w * w;
    if (r2 < 1.0) {
      let z: f32 = sqrt(1.0 - r2);
      let n: vec3f = normalize(Pr * u + Pu * w - P * z);
      let lat: f32 = dot(n, A); let lon: f32 = atan2(dot(n, cross(A, Pr)), dot(n, Pr));
      let turb: f32 = fbmT(vec2f(lon * 6.0 + g.cam.w * 0.002, lat * 40.0), 4);
      let bandv: f32 = lat * 9.0 + turb * 0.9 + sin(lon * 3.0 + lat * 20.0) * 0.08;
      let b1: f32 = sin(bandv * 3.1) * 0.5 + 0.5; let b2: f32 = sin(bandv * 7.3 + 1.0) * 0.5 + 0.5;
      // 藍綠與白色交錯的雲帶，中緯度夾一圈暖褐色帶，高緯度偏深藍
      var alb: vec3f = mix(vec3f(0.22, 0.52, 0.82), vec3f(0.82, 0.9, 0.97), b1);
      alb = mix(alb, vec3f(0.12, 0.32, 0.68), b2 * 0.55);
      alb = mix(alb, vec3f(0.86, 0.6, 0.42), sstep(0.25, 0.32, abs(lat)) * sstep(0.42, 0.34, abs(lat)) * 0.65);
      alb = mix(alb, vec3f(0.1, 0.22, 0.55), sstep(0.55, 0.8, abs(lat)) * 0.6);
      // 大紅斑式的風暴
      let sp: f32 = length(vec2f((lon - 1.2) * 0.8, (lat + 0.22) * 4.0)); alb = mix(alb, vec3f(0.95, 0.72, 0.58), sstep(0.18, 0.05, sp) * 0.8);
      let ndl: f32 = dot(n, g.sun.xyz);
      let term: f32 = sstep(-0.12, 0.25, ndl);
      let rim: f32 = pow(1.0 - z, 3.0);
      pcol = alb * (term * max(ndl, 0.0) * 1.15 + 0.008) * 11.0 + vec3f(0.35, 0.55, 1.0) * rim * (0.3 + term * 2.0);
      planetVis = sstep(1.0, 0.985, r2); tP = 1.0 - z * sR;
    }
  }
  // 白天：被天空散射沖淡（像白天的月亮）
  let skyB: f32 = luma(base);
  // 夜晚曝光很高時，行星不至於整片過曝成白盤：亮度隨曝光遞減，保留條紋細節
  let wash: f32 = 1.0 / (1.0 + skyB * 0.4) / (1.0 + g.amb.w * 8.0);
  c = c + pcol * planetVis * wash * 0.55;
  if (ringHit > 0.0) {
    let behind: f32 = select(1.0, 1.0 - planetVis, ringT > tP);
    c = c + ringCol * ringHit * behind * 3.0 * wash * 0.55;
  }
  return c;
}
fn moonDisc(rd: vec3f, md: vec3f, r: f32, col: vec3f) -> vec3f {
  let pc: f32 = dot(rd, md); if (pc < cos(r)) { return vec3f(0.0); }
  let Pr: vec3f = normalize(cross(vec3f(0.0, 1.0, 0.0), md)); let Pu: vec3f = cross(md, Pr);
  let u: f32 = dot(rd, Pr) / sin(r); let w: f32 = dot(rd, Pu) / sin(r); let r2: f32 = u * u + w * w;
  if (r2 > 1.0) { return vec3f(0.0); }
  let n: vec3f = normalize(Pr * u + Pu * w - md * sqrt(1.0 - r2));
  let cr: f32 = nz(vec2f(u, w) * 60.0 + md.xz * 100.0).r;
  return col * (max(dot(n, g.sun.xyz), 0.0) * 7.0 + 0.01) * (0.75 + 0.35 * cr) * sstep(1.0, 0.95, r2);
}
fn cirrus(rd: vec3f) -> vec4f {
  if (rd.y < 0.01) { return vec4f(0.0); }
  let p: vec2f = rd.xz / (rd.y + 0.06) * 2.4 + g.cld.xy * 0.0004;
  let n: f32 = fbmT(vec2f(p.x * 1.0, p.y * 3.0) * 4.0, 4);
  let n2: f32 = fbmT(p * 13.0 + vec2f(3.0, 7.0), 3);
  let a: f32 = sstep(0.55, 0.82, n * 0.8 + n2 * 0.35) * sstep(0.01, 0.15, rd.y) * (0.25 + g.wthr.x * 0.75);
  let mu: f32 = dot(rd, g.sun.xyz);
  let lit: vec3f = g.sunC.rgb * (0.06 + 0.25 * pow(max(mu, 0.0), 6.0)) + g.amb.rgb * 1.2 + g.moonC.rgb * 0.3;
  return vec4f(lit, a * 0.7);
}
` };
PROGS.sky = {
  vout: [['uv', 'vec2f']], libs: ['skyfx'],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut { var o: VOut; o.clip = fsPos(a.vid); o.clip.z = select(1.0, 0.0, REVZ > 0.5); o.uv = fsUV(a.vid); return o; }
fn frag(v: VOut) -> vec4f {
  let rd: vec3f = viewRay(suv(v.clip.xy));
  // 相機在水下：看不到地形的方向只剩水中散射（越往下越暗）
  if (g.water.w > 0.5) { return vec4f(uwScatter(rd, 4000.0, g.cam.y - g.water.z), 1.0); }
  var c: vec3f = skyCol(rd);
  let dark: f32 = sstep(0.06, 0.004, luma(c));
  if (rd.y > -0.05) {
    c = c + (starField(rd) + nebula(rd)) * dark * sstep(-0.05, 0.05, rd.y);
    c = c + aurora(rd) * dark;
  }
  c = gasGiant(rd, c);
  c = c + moonDisc(rd, normalize(g.moonD.xyz), g.moonD.w, vec3f(0.86, 0.84, 0.80));
  // 太陽
  let sd: f32 = dot(rd, g.sun.xyz);
  let disk: f32 = sstep(0.99988, 0.99994, sd);
  c = c + g.sunC.rgb * disk * 40.0 + g.sunC.rgb * pow(max(sd, 0.0), 900.0) * 2.0;
  // 卷雲（高空）
  let ci: vec4f = cirrus(rd); c = mix(c, ci.rgb, ci.a);
  // 流星
  if (g.meteor.z > 0.0) {
    let md: vec3f = normalize(vec3f(cos(g.meteor.x), g.meteor.y, sin(g.meteor.x)));
    let tg: vec3f = normalize(cross(md, vec3f(0.0, 1.0, 0.0)));
    let along: f32 = dot(rd - md, tg); let off: f32 = length(rd - md - tg * along);
    let prog: f32 = 1.0 - g.meteor.z;
    c = c + vec3f(0.8, 0.9, 1.0) * sstep(0.003, 0.0, off) * sstep(-0.12, 0.0, along - prog * 0.3) * sstep(0.02, -0.02, along - prog * 0.3) * g.meteor.z * 4.0 * dark;
  }
  // 閃電照亮雲層
  c = c + vec3f(0.55, 0.6, 0.9) * g.wthr.z * 1.5 * sstep(-0.1, 0.3, rd.y);
  if (rd.y < 0.0) { c = mix(c, fogCol(rd), sstep(0.0, -0.08, rd.y)); }
  return vec4f(c, 1.0);
}` };
// 體積雲：積雲層（1300–2600 m）與浮空島下方的雲海（170–380 m）；半解析度光線步進
SHLIB.clouds = { deps: ['atmo'], code: /*wgsl*/`
fn cloudSeaMask(xz: vec2f) -> f32 { let d: f32 = length(xz - g.cld2.xz) / g.cld2.w; return sstep(1.0, 0.55, d + (nz(xz * 0.004).r - 0.5) * 0.5); }
fn cloudDens(p: vec3f, lod: f32) -> f32 {
  var dens: f32 = 0.0;
  let off: vec2f = g.cld.xy;
  // 積雲層
  if (p.y > 1250.0 && p.y < 2700.0) {
    let hf: f32 = (p.y - 1300.0) / 1300.0;
    let q: vec2f = p.xz + off;
    let base: f32 = nz(q * 0.0011).r * 0.62 + nz(q * 0.0032 + vec2f(7.0, 3.0)).g * 0.38;
    let cov: f32 = g.wthr.x;
    let prof: f32 = sstep(0.0, 0.12, hf) * sstep(1.0, 0.45 + base * 0.4, hf);
    var d: f32 = sat((base - (1.0 - cov) * 0.95) * 4.0) * prof;
    if (d > 0.01 && lod < 1.0) { d = d - (nz(q * 0.013 + vec2f(p.y * 0.021)).b - 0.5) * 0.35 - (nz(q * 0.041 - vec2f(p.y * 0.05)).a - 0.5) * 0.12; }
    dens = max(d, 0.0) * 0.06;
  }
  // 雲海
  if (p.y > 150.0 && p.y < 420.0) {
    let m: f32 = cloudSeaMask(p.xz);
    if (m > 0.0) {
      let q: vec2f = p.xz + off * 0.4;
      // 雲海：一團團起伏的雲，中間有縫隙可以看到下方
      let cov: f32 = nz(q * 0.0016).g * 0.6 + nz(q * 0.0047 + vec2f(3.0, 9.0)).b * 0.4;
      let blob: f32 = sstep(0.40, 0.62, cov + g.wthr.x * 0.12);
      let bill: f32 = nz(q * 0.0065 + vec2f(5.0, 1.0)).r * 0.65 + nz(q * 0.017).g * 0.35;
      let top: f32 = 215.0 + 175.0 * blob * (0.35 + 0.8 * bill);
      let hf: f32 = sstep(165.0, 205.0, p.y) * sstep(top, top - 45.0, p.y);
      var d: f32 = hf * m * blob;
      if (lod < 1.0) { d = d - (nz(q * 0.02 + vec2f(p.y * 0.03)).a - 0.5) * 0.45 - (nz(q * 0.07 - vec2f(p.y * 0.06)).r - 0.5) * 0.15; }
      dens = dens + max(d, 0.0) * 0.016;
    }
  }
  return dens;
}
` };
PROGS.clouds = {
  vout: [['uv', 'vec2f']], libs: ['clouds'],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut { var o: VOut; o.clip = fsPos(a.vid); o.uv = fsUV(a.vid); return o; }
fn slab(ro: vec3f, rd: vec3f, y0: f32, y1: f32) -> vec2f {
  if (abs(rd.y) < 1e-5) { if (ro.y > y0 && ro.y < y1) { return vec2f(0.0, 1e9); } return vec2f(1.0, 0.0); }
  let ta: f32 = (y0 - ro.y) / rd.y; let tb: f32 = (y1 - ro.y) / rd.y;
  return vec2f(max(min(ta, tb), 0.0), max(ta, tb));
}
fn frag(v: VOut) -> vec4f {
  let uv: vec2f = v.uv;
  let fullRes: vec2f = g.res.xy;
  let rd: vec3f = viewRay(uv);
  let ro: vec3f = g.cam.xyz;
  let dz: f32 = TFD(tSceneD, vec2i(uv * fullRes));
  let lz: f32 = linZ(dz);
  var tEnd: f32 = lz / max(dot(rd, g.camF.xyz), 1e-3);
  if ((REVZ > 0.5 && dz <= 0.0) || (REVZ < 0.5 && dz >= 1.0)) { tEnd = 60000.0; }
  let steps: i32 = i32(g.cld2.y);
  let s1: vec2f = slab(ro, rd, 150.0, 420.0); let s2: vec2f = slab(ro, rd, 1250.0, 2700.0);
  var T: f32 = 1.0; var col: vec3f = vec3f(0.0);
  let jit: f32 = ign(v.clip.xy + vec2f(g.misc.x * 7.0, g.misc.x * 3.0));
  let mu: f32 = dot(rd, g.sun.xyz);
  let ph: f32 = mix(phaseM(mu, 0.6), phaseM(mu, -0.25), 0.3) * 4.0 + 0.4;
  for (var layer: i32 = 0; layer < 2; layer++) {
    var seg: vec2f = s1; if (layer == 1) { seg = s2; }
    let t0: f32 = seg.x; let t1: f32 = min(min(seg.y, tEnd), t0 + select(3200.0, 22000.0, layer == 1));
    if (t1 <= t0 || T < 0.02) { continue; }
    let n: i32 = select(steps / 2, steps, layer == 1);
    let dt: f32 = (t1 - t0) / f32(n);
    for (var i: i32 = 0; i < 96; i++) {
      if (i >= n || T < 0.02) { break; }
      let t: f32 = t0 + dt * (f32(i) + jit);
      let p: vec3f = ro + rd * t;
      // 從遠處平視時取樣太稀，會變成一塊塊方形：雲海超過約 2 km、積雲超過約 10 km 漸隱
      let d: f32 = cloudDens(p, sstep(6000.0, 14000.0, t)) * select(sstep(3400.0, 1800.0, t), sstep(19000.0, 10000.0, t), layer == 1);
      if (d > 0.0005) {
        // 往太陽方向取兩點估計自遮蔽
        let l1: f32 = cloudDens(p + g.sun.xyz * 40.0, 1.0); let l2: f32 = cloudDens(p + g.sun.xyz * 160.0, 1.0);
        let od: f32 = (l1 * 40.0 + l2 * 120.0) * 2.2;
        let beer: f32 = exp(-od) ; let powder: f32 = 1.0 - exp(-d * 60.0);
        let hfrac: f32 = sat((p.y - 150.0) / 2500.0);
        let sunL: vec3f = g.sunC.rgb * beer * ph * (0.5 + 0.5 * powder);
        let ambL: vec3f = mix(g.ambG.rgb * 0.9, g.amb.rgb * 1.5, 0.3 + 0.7 * hfrac) + g.moonC.rgb * 0.6 * beer;
        let S: vec3f = (sunL + ambL) * d;
        let Td: f32 = exp(-d * dt);
        // 能量守恆的積分
        col = col + T * (S - S * Td) / max(d, 1e-5);
        T = T * Td;
      }
    }
  }
  // 遠處的雲融入大氣
  let fa: f32 = fogAmt(ro, rd, min(tEnd, 30000.0) * 0.5) * 0.7;
  col = mix(col, fogCol(rd) * (1.0 - T), fa);
  return vec4f(col, 1.0 - T);
}` };
