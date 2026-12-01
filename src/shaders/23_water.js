/* ───────── shaders：水面（海洋、河、湖、瀑布） ─────────
   海面：以相機為中心的巢狀格網（clipmap），格點對齊避免游移；Gerstner 波（淺水處變小、靠岸碎浪）。
   上方視角：折射（場景色＋水深吸收＝淺灘碧綠、外海深藍）、天空反射、陽光高光、岸邊與浪頂泡沫、夜晚藍色發光浪花。
   下方視角：斯涅爾窗（窗內看見天空，窗外全反射成水色）。 */
SHLIB.waves = { deps: ['core'], code: /*wgsl*/`
struct WV { p: vec3f, n: vec3f, crest: f32 }
fn gw(p: vec2f, t: f32, ang: f32, lam: f32, amp: f32, q: f32, acc: WV) -> WV {
  var r: WV = acc;
  let dir: vec2f = vec2f(cos(ang), sin(ang)); let k: f32 = 6.2831853 / lam; let w: f32 = sqrt(9.8 * k);
  let ph: f32 = k * dot(dir, p) - w * t; let c: f32 = cos(ph); let s: f32 = sin(ph);
  r.p = r.p + vec3f(dir.x * q * amp * c, amp * s, dir.y * q * amp * c);
  r.n = r.n + vec3f(-dir.x * k * amp * c, -q * k * amp * s, -dir.y * k * amp * c);
  r.crest = r.crest + sat(s) * q * amp * k;
  return r;
}
// 六道波：振幅乘上天氣係數與水深衰減
fn oceanWaves(xz: vec2f, t: f32, ampK: f32) -> WV {
  var r: WV = WV(vec3f(0.0), vec3f(0.0, 1.0, 0.0), 0.0);
  r = gw(xz, t, 0.35, 61.0, 0.55 * ampK, 0.55, r);
  r = gw(xz, t, -0.25, 37.0, 0.36 * ampK, 0.6, r);
  r = gw(xz, t, 0.9, 23.0, 0.21 * ampK, 0.65, r);
  r = gw(xz, t, -0.7, 13.0, 0.11 * ampK, 0.7, r);
  r = gw(xz, t, 0.1, 7.5, 0.055 * ampK, 0.6, r);
  r = gw(xz, t, 1.6, 4.1, 0.03 * ampK, 0.5, r);
  r.n = normalize(r.n);
  return r;
}
` };
SHLIB.watershade = { deps: ['light', 'waves'], code: /*wgsl*/`
fn shadeWater(wpIn: vec3f, nIn: vec3f, depth: f32, crestIn: f32, fc: vec2f, flow: vec2f) -> vec4f {
  let wp: vec3f = wpIn; let toCam: vec3f = g.cam.xyz - wp; let dist: f32 = length(toCam); let V: vec3f = toCam / dist;
  let t: f32 = g.water.y;
  // 細節法線：兩層會流動的噪聲
  let fade: f32 = exp(-dist * 0.004);
  let n1: vec4f = nzg(wp.xz * 0.9 + vec2f(t * 0.6, t * 0.25) + flow * t); let n2: vec4f = nzg(wp.xz * 2.3 - vec2f(t * 0.4, -t * 0.7) + flow * t * 1.3);
  let dn: vec2f = ((n1.rg - 0.5) * 0.55 + (n2.ba - 0.5) * 0.35) * fade * (0.4 + g.water.x * 0.6) * d.wl.y + (n1.ba - 0.5) * 0.1 * d.wl.z;
  var N: vec3f = normalize(nIn + vec3f(dn.x, 0.0, dn.y));
  let under: bool = g.cam.y < wp.y - 0.02;
  if (under) { N = -N; }
  let uv: vec2f = suv(fc);
  // ── 從水下往上看 ──
  if (under) {
    let ct: f32 = max(dot(-V, -N) * -1.0 + 0.0, 0.0);
    let cosI: f32 = dot(V, N);
    let snell: f32 = sstep(0.62, 0.70, abs(dot(-V, vec3f(0.0, 1.0, 0.0))));
    let rd: vec3f = refract(-V, N, 1.33);
    var above: vec3f = skyCol(normalize(vec3f(rd.x, max(rd.y, 0.02), rd.z))) * 1.2 + g.sunC.rgb * pow(max(dot(rd, g.sun.xyz), 0.0), 300.0) * 6.0;
    let deepCol: vec3f = uwScatter(-V, 80.0, wp.y - 1.0) * 1.4;
    var c: vec3f = mix(deepCol, above, snell * 0.9);
    c = c * exp(-WSIG * dist) + uwScatter(-V, dist, g.cam.y - wp.y);
    return vec4f(c, 1.0);
  }
  // ── 折射：場景色＋沿視線的水中路徑吸收 ──
  let off: vec2f = N.xz * 0.04 * sat(depth * 0.2) / max(dist * 0.02, 1.0);
  let dz: f32 = TFD(tSceneD, vec2i((uv + off) * g.res.xy));
  let sceneDist: f32 = linZ(dz) / max(dot(-V, g.camF.xyz), 1e-3);
  var thick: f32 = max(sceneDist - dist, 0.0);
  var ruv: vec2f = uv + off;
  if (sceneDist < dist) { ruv = uv; thick = max(linZ(TFD(tSceneD, vec2i(uv * g.res.xy))) / max(dot(-V, g.camF.xyz), 1e-3) - dist, 0.0); }
  let sky: bool = (REVZ > 0.5 && dz <= 0.0) || (REVZ < 0.5 && dz >= 1.0);
  if (sky) { thick = 500.0; }
  let refr: vec3f = T2L(tSceneC, ruv, 0.0).rgb;
  // 吸收：紅光最快消失 → 淺處碧綠、深處深藍
  let absorb: vec3f = vec3f(0.42, 0.075, 0.045) * d.wl.w;
  let tr: vec3f = exp(-absorb * thick);
  let lightIn: vec3f = g.sunC.rgb * max(g.sun.y, 0.0) * 0.8 + g.amb.rgb * 2.0 + g.moonC.rgb;
  let inscat: vec3f = lightIn * mix(vec3f(0.012, 0.09, 0.11), vec3f(0.004, 0.03, 0.07), sat(thick / 60.0)) * (1.0 - exp(-thick * 0.12));
  var col: vec3f = refr * tr + inscat;
  // ── 反射 ──
  let R: vec3f = reflect(-V, N);
  var refl: vec3f = skyCol(vec3f(R.x, max(R.y, 0.01), R.z));
  let F: f32 = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  let H: vec3f = normalize(g.sun.xyz + V);
  let spec: f32 = pow(max(dot(N, H), 0.0), 720.0) * 60.0 + pow(max(dot(N, H), 0.0), 90.0) * 1.5;
  refl = refl + g.sunC.rgb * spec * shadowAt(wp, vec3f(0.0, 1.0, 0.0)) + g.moonC.rgb * pow(max(dot(N, normalize(g.moon.xyz + V)), 0.0), 200.0) * 20.0;
  col = mix(col, refl, F);
  // ── 泡沫：岸邊（水淺）與浪頂 ──
  let fn1: f32 = nzg(wp.xz * 0.35 + vec2f(t * 0.3, 0.0)).g; let fn2: f32 = nzg(wp.xz * 1.1 - vec2f(0.0, t * 0.4)).b;
  let shore: f32 = sstep(1.6, 0.0, thick) * sstep(0.25, 0.75, fn1 * 0.7 + fn2 * 0.5 + 0.2 * sin(depth * 3.0 - t * 2.2));
  let crest: f32 = sstep(0.55, 0.95, crestIn + (fn2 - 0.5) * 0.4) * sstep(0.45, 0.65, fn1);
  let foam: f32 = sat(shore + crest) * d.wl.z;
  let foamL: vec3f = (g.sunC.rgb * max(g.sun.y, 0.0) + g.amb.rgb * 2.2 + g.moonC.rgb * 1.5) * 0.9;
  col = mix(col, foamL, foam * 0.85);
  // 夜晚：浪花中的發光浮游生物
  col = col + vec3f(0.05, 0.45, 1.0) * foam * g.sunC.w * 2.2 * (0.6 + 0.4 * sin(t * 3.0 + fn2 * 20.0));
  return vec4f(applyFog(col, wp), 1.0);
}
` };
PROGS.ocean = {
  vin: [['pos', 'vec3f']], vout: [['wp', 'vec3f'], ['n', 'vec3f'], ['dep', 'vec2f'], ['crest', 'f32']], dr: ['lv', 'wl'], libs: ['watershade'],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut {
  var o: VOut;
  let sp: f32 = d.lv.x;                                   // 本層格距
  var xz: vec2f = a.pos.xz * sp + d.lv.yz;               // 對齊後的世界座標
  // 外圈向較粗一層的格點收斂（避免 T 形接縫）
  let edge: f32 = max(abs(a.pos.x), abs(a.pos.z));
  let mk: f32 = sstep(24.0, 31.0, edge) * d.lv.w;
  let snap: vec2f = floor(xz / (sp * 2.0) + 0.5) * sp * 2.0; xz = mix(xz, snap, mk * step(0.5, fract(a.pos.x * 0.5) + fract(a.pos.z * 0.5)));
  let wl: f32 = d.wl.x;
  let tH: f32 = terrH(xz);
  let depth: f32 = wl - tH;
  let dist: f32 = length(xz - g.cam.xz);
  let shoal: f32 = sat(depth / 14.0) * (0.25 + 0.75 * sat(depth / 3.0));
  let ampK: f32 = g.water.x * d.wl.y * shoal * sstep(9000.0, 2500.0, dist);
  let w: WV = oceanWaves(xz, g.water.y, ampK);
  let wp: vec3f = vec3f(xz.x + w.p.x, wl + w.p.y, xz.y + w.p.z);
  o.clip = g.vp * vec4f(wp, 1.0); o.wp = wp; o.n = w.n; o.dep = vec2f(depth, dist); o.crest = w.crest;
  return o;
}
fn frag(v: VOut) -> vec4f { return shadeWater(v.wp, v.n, v.dep.x, v.crest, v.clip.xy, vec2f(0.0)); }` };
 // 河流與湖：世界座標網格，uv＝流向（每秒位移）
PROGS.inland = {
  vin: [['pos', 'vec3f'], ['uv', 'vec2f']], vout: [['wp', 'vec3f'], ['fl', 'vec2f'], ['dep', 'f32']], dr: ['lv', 'wl', 'ofs'], libs: ['watershade'],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut { var o: VOut; let wp: vec3f = a.pos + d.ofs.xyz + vec3f(0.0, sin(g.water.y * 1.3 + a.pos.x * 0.2) * 0.03, 0.0); o.clip = g.vp * vec4f(wp, 1.0); o.wp = wp; o.fl = a.uv; o.dep = select(a.pos.y - terrH(a.pos.xz), d.ofs.w, d.ofs.w > 0.0); return o; }
fn frag(v: VOut) -> vec4f { return shadeWater(v.wp, vec3f(0.0, 1.0, 0.0), v.dep, 0.0, v.clip.xy, v.fl); }` };
// 瀑布：沿下落曲面的流動條紋、半透明、底部水霧另由粒子處理
PROGS.waterfall = {
  vin: VIN_STD, vout: [['wp', 'vec3f'], ['uv', 'vec2f'], ['a', 'f32']], libs: ['light'], dr: ['ofs'],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut { var o: VOut; let wp: vec3f = a.pos + d.ofs.xyz; o.clip = g.vp * vec4f(wp, 1.0); o.wp = wp; o.uv = a.uv; o.a = a.col.a; return o; }
fn frag(v: VOut) -> vec4f {
  let t: f32 = g.cam.w;
  let s1: f32 = nzg(vec2f(v.uv.x * 40.0, v.uv.y * 6.0 - t * 2.2)).r; let s2: f32 = nzg(vec2f(v.uv.x * 90.0 + 3.0, v.uv.y * 14.0 - t * 3.5)).g;
  let streak: f32 = sstep(0.35, 0.8, s1 * 0.6 + s2 * 0.5);
  let edge: f32 = sstep(0.0, 0.12, v.uv.x) * sstep(1.0, 0.88, v.uv.x);
  let a: f32 = (0.35 + 0.55 * streak) * edge * v.a;
  let L: vec3f = g.sunC.rgb * (0.25 + 0.4 * max(g.sun.y, 0.0)) + g.amb.rgb * 2.4 + g.moonC.rgb * 1.2;
  let c: vec3f = L * (0.65 + 0.5 * streak);
  return vec4f(applyFog(c, v.wp) * a, a);
}` };
