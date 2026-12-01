/* ───────── shaders：共用函式庫（PSL） ─────────
   core：雜湊、噪聲、深度、座標轉換
   atmo：大氣散射（天空 LUT 產生與查詢）、霧與空氣透視、水下散射
   light：陰影、雲影、焦散、PBR 近似光照、點光源、探照燈、透光 */
SHLIB.core = { code: /*wgsl*/`
const PI: f32 = 3.14159265;
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn sat3(x: vec3f) -> vec3f { return clamp(x, vec3f(0.0), vec3f(1.0)); }
fn sat2(x: vec2f) -> vec2f { return clamp(x, vec2f(0.0), vec2f(1.0)); }
fn sstep(a: f32, b: f32, x: f32) -> f32 { let t: f32 = sat((x - a) / (b - a)); return t * t * (3.0 - 2.0 * t); }
fn fmodp(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn hash12(p: vec2f) -> f32 { var q: vec3f = fract(vec3f(p.x, p.y, p.x) * 0.1031); q = q + dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn hash13(p: vec3f) -> f32 { var q: vec3f = fract(p * 0.1031); q = q + dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
fn hash22(p: vec2f) -> vec2f { var q: vec3f = fract(vec3f(p.x, p.y, p.x) * vec3f(0.1031, 0.1030, 0.0973)); q = q + dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
fn hash11(p: f32) -> f32 { var x: f32 = fract(p * 0.1031); x = x * (x + 33.33); x = x * (x + x); return fract(x); }
// 交錯梯度噪聲（取樣抖動用）
fn ign(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
// 由噪聲貼圖取值（256² 可平鋪，四個通道是不同的數值噪聲）
fn nz(p: vec2f) -> vec4f { return T2L(tNoise, p * 0.00390625, 0.0); }
fn nzg(p: vec2f) -> vec4f { return T2(tNoise, p * 0.00390625); }
fn vnoise(p: vec2f) -> f32 { let i: vec2f = floor(p); let f: vec2f = fract(p); let u: vec2f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2f(1.0, 0.0)), u.x), mix(hash12(i + vec2f(0.0, 1.0)), hash12(i + vec2f(1.0, 1.0)), u.x), u.y); }
fn vnoise3(p: vec3f) -> f32 { let i: vec3f = floor(p); let f: vec3f = fract(p); let u: vec3f = f * f * (3.0 - 2.0 * f);
  let a: f32 = mix(mix(hash13(i), hash13(i + vec3f(1.0, 0.0, 0.0)), u.x), mix(hash13(i + vec3f(0.0, 1.0, 0.0)), hash13(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y);
  let b: f32 = mix(mix(hash13(i + vec3f(0.0, 0.0, 1.0)), hash13(i + vec3f(1.0, 0.0, 1.0)), u.x), mix(hash13(i + vec3f(0.0, 1.0, 1.0)), hash13(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y);
  return mix(a, b, u.z); }
fn fbmT(p: vec2f, oct: i32) -> f32 { var a: f32 = 0.5; var s: f32 = 0.0; var q: vec2f = p;
  for (var i: i32 = 0; i < 6; i++) { if (i >= oct) { break; } s = s + a * nz(q).r; q = q * 2.03 + vec2f(17.3, 9.1); a = a * 0.5; } return s; }
// 線性深度（公尺）：反向 Z（WebGPU）與標準 Z（WebGL2）
fn linZ(d: f32) -> f32 { let n: f32 = g.camF.w; let f: f32 = g.camR.w;
  if (REVZ > 0.5) { return n / max(d, 1e-7); }
  let z: f32 = d * 2.0 - 1.0; return 2.0 * n * f / (f + n - z * (f - n)); }
// 螢幕座標（像素）→ 貼圖座標；兩種後端各自一致，不需翻轉
fn suv(fc: vec2f) -> vec2f { return fc * g.res.zw; }
// NDC → 貼圖座標（WebGPU 的 y 向下）
fn ndc2uv(n: vec2f) -> vec2f { return vec2f(n.x * 0.5 + 0.5, 0.5 + 0.5 * n.y * FLIPY); }
fn worldToUV(p: vec3f) -> vec3f { let c: vec4f = g.vp * vec4f(p, 1.0); let n: vec3f = c.xyz / c.w; return vec3f(ndc2uv(n.xy), c.w); }
// 由螢幕座標與線性深度還原世界座標方向
fn viewRay(uv: vec2f) -> vec3f { let ndc: vec2f = vec2f(uv.x * 2.0 - 1.0, (1.0 - uv.y * 2.0) * (-FLIPY));
  return normalize(g.camF.xyz + g.camR.xyz * ndc.x * g.camU.w * g.res.x / g.res.y + g.camU.xyz * ndc.y * g.camU.w); }
// 全螢幕三角形：位置與貼圖座標（各後端的貼圖座標慣例）
fn fsPos(vid: u32) -> vec4f { let p: vec2f = vec2f(f32((vid << 1u) & 2u), f32(vid & 2u)); return vec4f(p * 2.0 - 1.0, 0.0, 1.0); }
fn fsUV(vid: u32) -> vec2f { let p: vec2f = vec2f(f32((vid << 1u) & 2u), f32(vid & 2u)); return vec2f(p.x, select(1.0 - p.y, p.y, FLIPY > 0.0)); }
fn rot2(a: f32) -> mat2x2f { let c: f32 = cos(a); let s: f32 = sin(a); return mat2x2f(c, s, -s, c); }
fn qrot(q: vec4f, v: vec3f) -> vec3f { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
// 地形高度（低解析高度圖，給水深、遠景陰影、草地用）：世界 xz → 公尺
fn terrH(xz: vec2f) -> f32 { return T2L(tHeight, (xz + 4096.0) / 8192.0, 0.0).r * 1600.0 - 800.0; }
fn biome(xz: vec2f) -> vec4f { return T2L(tBiome, (xz + 4096.0) / 8192.0, 0.0); }
` };

SHLIB.atmo = { deps: ['core'], code: /*wgsl*/`
// 大氣：行星半徑與大氣層厚度（公里），散射係數（每公里）
const RP: f32 = 6360.0;
const RA: f32 = 6440.0;
const BR: vec3f = vec3f(0.0058, 0.0135, 0.0331);
const BM: f32 = 0.0040;
const HR: f32 = 8.0;
const HM: f32 = 1.2;
fn raySph(ro: vec3f, rd: vec3f, r: f32) -> vec2f { let b: f32 = dot(ro, rd); let c: f32 = dot(ro, ro) - r * r; let h: f32 = b * b - c;
  if (h < 0.0) { return vec2f(1e9, -1e9); } let s: f32 = sqrt(h); return vec2f(-b - s, -b + s); }
fn phaseR(mu: f32) -> f32 { return 0.0596831 * (1.0 + mu * mu); }
fn phaseM(mu: f32, gg: f32) -> f32 { let g2: f32 = gg * gg; return 0.1193662 * (1.0 - g2) * (1.0 + mu * mu) / ((2.0 + g2) * pow(max(1.0 + g2 - 2.0 * gg * mu, 1e-4), 1.5)); }
// 光學深度：沿 L 方向到大氣頂（4 步）
fn odLight(p: vec3f, L: vec3f) -> vec2f { let t: f32 = raySph(p, L, RA).y; let dt: f32 = t / 4.0; var od: vec2f = vec2f(0.0);
  for (var i: i32 = 0; i < 4; i++) { let q: vec3f = p + L * (dt * (f32(i) + 0.5)); let h: f32 = length(q) - RP; od = od + vec2f(exp(-h / HR), exp(-h / HM)) * dt; }
  return od; }
// 單次散射：視線 rd，主光 L（強度 I），12 步
fn scatter(rd: vec3f, L: vec3f, I: vec3f, hKm: f32) -> vec3f {
  let ro: vec3f = vec3f(0.0, RP + hKm, 0.0);
  let ta: vec2f = raySph(ro, rd, RA); let tg: vec2f = raySph(ro, rd, RP);
  var tmax: f32 = ta.y; if (tg.x > 0.0) { tmax = min(tmax, tg.x); }
  var sR: vec3f = vec3f(0.0); var sM: vec3f = vec3f(0.0); var od: vec2f = vec2f(0.0);
  for (var i: i32 = 0; i < 16; i++) {
    let u0: f32 = f32(i) / 16.0; let u1: f32 = f32(i + 1) / 16.0;
    let t0: f32 = tmax * u0 * u0; let t1: f32 = tmax * u1 * u1; let dt: f32 = t1 - t0;
    let p: vec3f = ro + rd * (0.5 * (t0 + t1)); let h: f32 = max(length(p) - RP, 0.0);
    let dens: vec2f = vec2f(exp(-h / HR), exp(-h / HM)) * dt;
    let ol: vec2f = odLight(p, L);
    let tau: vec3f = BR * (od.x + dens.x * 0.5 + ol.x) + BM * 1.1 * (od.y + dens.y * 0.5 + ol.y);
    let att: vec3f = exp(-tau);
    sR = sR + att * dens.x; sM = sM + att * dens.y;
    od = od + dens;
  }
  let mu: f32 = dot(rd, L);
  var col: vec3f = I * (sR * BR * phaseR(mu) + sM * BM * phaseM(mu, 0.76));
  // 地面反照（視線打到地面時）
  if (tg.x > 0.0) { let pg: vec3f = ro + rd * tg.x; let ol: vec2f = odLight(pg, L); let tr: vec3f = exp(-(BR * (od.x + ol.x) + BM * 1.1 * (od.y + ol.y)));
    col = col + I * tr * max(dot(normalize(pg), L), 0.0) * vec3f(0.06, 0.08, 0.07) * 0.318; }
  return col;
}
// 天空 LUT 座標：u＝方位角，v＝仰角（地平線附近解析度較高）
fn skyLutUV(rd: vec3f) -> vec2f { let az: f32 = atan2(rd.z, rd.x); let el: f32 = asin(clamp(rd.y, -1.0, 1.0));
  let v: f32 = 0.5 + 0.5 * sign(el) * sqrt(abs(el) / (PI * 0.5)); return vec2f(az / (2.0 * PI) + 0.5, 1.0 - v); }
fn skyLutDir(uv: vec2f) -> vec3f { let az: f32 = (uv.x - 0.5) * 2.0 * PI; let v: f32 = 1.0 - uv.y; let s: f32 = (v - 0.5) * 2.0;
  let el: f32 = sign(s) * s * s * PI * 0.5; return vec3f(cos(el) * cos(az), sin(el), cos(el) * sin(az)); }
fn skyCol(rd: vec3f) -> vec3f { return T2L(tSky, skyLutUV(rd), 0.0).rgb; }
// 空氣透視與高度霧：沿視線積分指數高度霧
fn fogAmt(ro: vec3f, rd: vec3f, dist: f32) -> f32 {
  let dens: f32 = g.fog.x; let fall: f32 = g.fog.y; let h0: f32 = g.fog.z;
  let a: f32 = exp(-fall * (ro.y - h0)); let b: f32 = fall * rd.y;
  var od: f32 = dens * a * dist; if (abs(b) > 1e-4) { od = dens * a * (1.0 - exp(-b * dist)) / b; }
  return 1.0 - exp(-max(od, 0.0) - dist * g.fog.w);
}
// 霧的顏色：天空在該方向的顏色＋太陽方向的前向散射光暈
fn fogCol(rd: vec3f) -> vec3f { let h: vec3f = skyCol(vec3f(rd.x, max(rd.y, 0.02) * 0.6, rd.z));
  let m: f32 = pow(max(dot(rd, g.sun.xyz), 0.0), 8.0) * g.fogC.w;
  return mix(h, g.fogC.rgb, 0.25) + g.sunC.rgb * m * 0.06; }
// 水下：沿視線的衰減與散射（延續 Ocean 的水下光學模型）
const WSIG: vec3f = vec3f(0.052, 0.017, 0.0115);
const WKD: vec3f = vec3f(0.075, 0.032, 0.021);
fn waterTint() -> vec3f { return vec3f(0.05, 0.30, 0.48); }
fn uwScatter(rd: vec3f, d: f32, camY: f32) -> vec3f {
  let a: vec3f = max(WSIG - WKD * rd.y, vec3f(0.002)); let I: vec3f = (1.0 - exp(-a * d)) / a;
  let cy: f32 = min(camY, 0.0); let mu: f32 = max(dot(rd, g.sun.xyz), 0.0);
  let lightIn: vec3f = (g.sunC.rgb * max(g.sun.y, 0.0) + g.amb.rgb * 1.4 + g.moonC.rgb * 0.5);
  return lightIn * waterTint() * WSIG * I * exp(WKD * cy) * (0.2 + 0.5 * pow(mu, 6.0));
}
// 把場景顏色套上霧（空中）或水下散射（相機在水下）
fn applyFog(c: vec3f, wp: vec3f) -> vec3f {
  let ro: vec3f = g.cam.xyz; let dv: vec3f = wp - ro; let dist: f32 = length(dv); let rd: vec3f = dv / max(dist, 1e-4);
  if (g.water.w > 0.5) {
    // 相機在水下：只計算到水面為止的水中路徑
    var dw: f32 = dist; if (rd.y > 0.001) { dw = min(dist, (g.water.z - ro.y) / rd.y); }
    let col: vec3f = c * exp(-WSIG * dw) + uwScatter(rd, dw, ro.y - g.water.z);
    return col;
  }
  let f: f32 = fogAmt(ro, rd, dist);
  return mix(c, fogCol(rd), f);
}
` };

SHLIB.light = { deps: ['atmo'], code: /*wgsl*/`
// 串接陰影：依視距選擇層級，PCF 取樣
fn shadowAt(wp: vec3f, N: vec3f) -> f32 {
  if (g.shQ.w < 0.5) { return 1.0; }
  let vz: f32 = dot(wp - g.cam.xyz, g.camF.xyz);
  let nc: f32 = g.shQ.y;
  var k: f32 = 3.0; if (vz < g.shS.x) { k = 0.0; } else if (vz < g.shS.y) { k = 1.0; } else if (vz < g.shS.z) { k = 2.0; }
  if (k >= nc) { return 1.0; }
  var M: mat4x4f = g.sh0; if (k > 2.5) { M = g.sh3; } else if (k > 1.5) { M = g.sh2; } else if (k > 0.5) { M = g.sh1; }
  let texel: f32 = g.shQ.x * (1.0 + k * 0.6);
  let p: vec4f = M * vec4f(wp + N * (0.04 + k * 0.12) * (1.0 + k), 1.0);
  var uv: vec2f = ndc2uv(p.xy);
  if (uv.x < 0.002 || uv.y < 0.002 || uv.x > 0.998 || uv.y > 0.998) { return 1.0; }
  // 圖集：2×2 格
  let cell: vec2f = vec2f(fmodp(k, 2.0), floor(k / 2.0));
  uv = (uv + cell) * 0.5;
  var z: f32 = p.z; if (!GPU) { z = p.z * 0.5 + 0.5; }
  z = z - 0.0006 * (1.0 + k);
  let e: f32 = texel * 0.5;
  var s: f32 = SHC(uv, z) * 0.25;
  s = s + SHC(uv + vec2f(e, e * 0.4), z) * 0.1875 + SHC(uv + vec2f(-e * 0.4, e), z) * 0.1875;
  s = s + SHC(uv + vec2f(-e, -e * 0.4), z) * 0.1875 + SHC(uv + vec2f(e * 0.4, -e), z) * 0.1875;
  let fadeOut: f32 = sstep(g.shS.w * 0.8, g.shS.w, vz);
  return mix(s, 1.0, fadeOut);
}
// 雲影：與天空雲層相同的覆蓋函式，沿陽光方向投影到地面
fn cloudShadow(wp: vec3f) -> f32 {
  let L: vec3f = g.sun.xyz; let hc: f32 = 1400.0;
  let p: vec2f = wp.xz + L.xz / max(L.y, 0.12) * (hc - wp.y) + g.cld.xy;
  let n: f32 = nz(p * 0.11).g * 0.6 + nz(p * 0.31 + 7.0).b * 0.4;
  return 1.0 - sstep(1.0 - g.wthr.x - 0.15, 1.0 - g.wthr.x + 0.25, n) * 0.75 * g.cld.w;
}
// 水下焦散：兩層會動的 3D 焦散貼圖相乘
fn caustic(wp: vec3f) -> f32 {
  let L: vec3f = g.sun.xyz; let s: vec2f = wp.xz - L.xz * (wp.y - g.water.z) / max(L.y, 0.2); let t: f32 = g.cam.w * 0.11;
  let a: f32 = T3L(tCaus, vec3f(s * 0.071, t), 0.0).r; let b: f32 = T3L(tCaus, vec3f(s.yx * 0.043 + vec2f(0.31, 0.17), t * 0.71 + 0.4), 0.0).r;
  return min(pow(a * 3.2, 1.6) * (0.5 + 2.0 * b), 5.0);
}
// GGX 鏡面（近似）
fn ggx(N: vec3f, H: vec3f, r: f32) -> f32 { let a2: f32 = max(r * r * r * r, 1e-5); let nh: f32 = max(dot(N, H), 0.0); let d: f32 = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
fn fresnel(c: f32, f0: f32) -> f32 { return f0 + (1.0 - f0) * pow(1.0 - c, 5.0); }
// 光照總成
// alb 反照率、N 法線、wp 位置、rough 粗糙度、f0 反射率、ao 遮蔽、tr 透光強度（葉片、翼膜）、trC 透光顏色、em 自發光
struct Surf { alb: vec3f, N: vec3f, rough: f32, f0: f32, ao: f32, tr: f32, trC: vec3f, em: vec3f, sh: f32 }
fn mkSurf(alb: vec3f, N: vec3f) -> Surf { return Surf(alb, N, 0.8, 0.04, 1.0, 0.0, vec3f(0.0), vec3f(0.0), 1.0); }
fn shade(s: Surf, wp: vec3f) -> vec3f {
  let V: vec3f = normalize(g.cam.xyz - wp); let N: vec3f = s.N;
  let L: vec3f = g.sun.xyz; let ndl: f32 = dot(N, L);
  var sunL: vec3f = g.sunC.rgb * s.sh * cloudShadow(wp);
  var uw: f32 = 0.0;
  if (wp.y < g.water.z) { let dep: f32 = g.water.z - wp.y; uw = 1.0; sunL = sunL * exp(-WKD * dep / max(L.y, 0.25)) * mix(1.0, caustic(wp), exp(-dep * 0.02)); }
  let H: vec3f = normalize(L + V); let nv: f32 = max(dot(N, V), 1e-3);
  let F: f32 = fresnel(max(dot(H, V), 0.0), s.f0);
  let spec: f32 = ggx(N, H, s.rough) * F * 0.25 / max(nv, 0.1);
  var c: vec3f = (s.alb * (1.0 - F) / PI + vec3f(spec)) * sunL * max(ndl, 0.0);
  // 透光：光從背面穿過薄片（葉、花瓣、翼膜）
  let back: f32 = max(-ndl, 0.0) * 0.6 + pow(sat(dot(V, -L)), 4.0) * 1.5;
  c = c + s.trC * s.tr * back * sunL * 0.16;
  // 行星反光（夜晚的主光）
  let M: vec3f = g.moon.xyz; c = c + s.alb * g.moonC.rgb * max(dot(N, M), 0.0) * s.sh * 0.3 + s.trC * s.tr * pow(sat(dot(V, -M)), 3.0) * g.moonC.rgb * 0.3;
  // 天光（半球）與環境反射
  let up: f32 = N.y * 0.5 + 0.5;
  var amb: vec3f = mix(g.ambG.rgb, g.amb.rgb, up) * s.ao;
  if (uw > 0.5) { amb = amb * waterTint() * 1.6 * exp(-WKD * (g.water.z - wp.y) * 1.2); }
  c = c + s.alb * amb;
  let R: vec3f = reflect(-V, N);
  let env: vec3f = skyCol(vec3f(R.x, abs(R.y), R.z)) * (1.0 - s.rough) * (1.0 - s.rough);
  c = c + env * fresnel(nv, s.f0) * s.ao * (1.0 - uw) * 0.8;
  // 點光源（生物發光、熱泉、水晶…）
  let nl: i32 = i32(g.lightN.x);
  for (var i: i32 = 0; i < 24; i++) {
    if (i >= nl) { break; }
    let lp: vec4f = g.lights[i * 2]; let lc: vec4f = g.lights[i * 2 + 1];
    let dv: vec3f = lp.xyz - wp; let d2: f32 = dot(dv, dv); let r2: f32 = lp.w * lp.w;
    if (d2 < r2) { let att: f32 = sat(1.0 - d2 / r2); let ld: vec3f = dv * inverseSqrt(max(d2, 1e-4));
      c = c + (s.alb * max(dot(N, ld), 0.0) + s.trC * s.tr * 0.5) * lc.rgb * lc.w * att * att / (1.0 + d2 * 0.05) * 0.32; }
  }
  // 探照燈
  if (g.lamp.w > 0.5) {
    let lv: vec3f = wp - g.lampP.xyz; let ld: f32 = length(lv); let cone: f32 = sstep(0.82, 0.97, dot(lv / max(ld, 1e-3), g.lamp.xyz));
    c = c + s.alb * vec3f(1.0, 0.95, 0.85) * cone * 6.0 / (1.0 + ld * ld * 0.04) * max(dot(N, -lv / max(ld, 1e-3)), 0.0);
  }
  return c + s.em;
}
` };
