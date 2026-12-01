/* ───────── fx：粒子與環境效果 ─────────
   Effects：CPU 模擬的粒子池（水花、噴氣、塵土、草屑、氣泡、瀑布水霧、熱泉粒子、翼尖氣流），每幀上傳一次、單次實例化繪製。
   環境粒子（雨絲、海中懸浮微粒、花粉與夜間孢子光點）完全在著色器內由實例編號產生，包在相機周圍的盒子裡循環，不佔 CPU。
   柔和粒子：與場景深度比較淡出，避免插入地面時出現硬邊。 */
SHLIB.particle = { deps: ['light'], code: /*wgsl*/`
fn bill(c: vec3f, q: vec2f, size: f32, vel: vec3f, stretch: f32) -> vec3f {
  let f: vec3f = normalize(c - g.cam.xyz);
  var r: vec3f = normalize(cross(f, vec3f(0.0, 1.0, 0.0)) + vec3f(1e-5, 0.0, 0.0)); var u: vec3f = cross(r, f);
  let vl: f32 = length(vel);
  if (stretch > 0.0 && vl > 0.01) { let vd: vec3f = vel / vl; let side: vec3f = cross(f, vd); let sl: f32 = length(side); if (sl > 0.05) { r = side / sl; u = vd; return c + r * q.x * size + u * q.y * (size + vl * stretch); } }
  return c + r * q.x * size + u * q.y * size;
}
fn softFade(fc: vec2f, vz: f32, k: f32) -> f32 { let sz: f32 = linZ(TFD(tSceneD, vec2i(fc))); return sat((sz - vz) / k); }
fn partLight() -> vec3f { return g.sunC.rgb * (0.12 + 0.25 * max(g.sun.y, 0.0)) + g.amb.rgb * 2.2 + g.moonC.rgb * 0.8; }
` };
PROGS.particle = {
  vin: VIN_STD, iin: [['pp', 'vec4f'], ['pc', 'vec4f'], ['pv', 'vec4f']], libs: ['particle'],
  vout: [['wp', 'vec3f'], ['q', 'vec2f'], ['c', 'vec4f'], ['k', 'vec4f']],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut {
  var o: VOut; let kind: f32 = a.pv.w;
  let wp: vec3f = bill(a.pp.xyz, a.pos.xy, a.pp.w, a.pv.xyz, select(0.0, 0.04, kind > 1.5));
  o.clip = g.vp * vec4f(wp, 1.0); o.wp = wp; o.q = a.pos.xy; o.c = a.pc; o.k = vec4f(kind, a.pp.w, 0.0, 0.0); return o;
}
fn frag(v: VOut) -> vec4f {
  let kind: f32 = v.k.x; let r: f32 = length(v.q);
  var a: f32 = select(sstep(1.0, 0.0, r) * sstep(1.0, 0.35, r), sstep(1.0, 0.2, r), kind > 0.5);
  // 煙霧：加一點噪聲破壞圓形
  if (kind < 0.5) { a = a * (0.55 + 0.6 * nz(v.q * 0.6 + v.wp.xz * 0.05 + vec2f(g.cam.w * 0.03, 0.0)).r); }
  a = a * v.c.a * softFade(v.clip.xy, v.clip.w, max(v.k.y * 0.6, 0.2));
  if (a < 0.002) { discard; }
  if (kind > 0.5 && kind < 1.5) {
    // 發光：加法混合
    return vec4f(v.c.rgb * a * 3.0, 0.0);
  }
  let col: vec3f = applyFog(v.c.rgb * partLight(), v.wp);
  return vec4f(col * a, a);
}` };
// 環境粒子：mode 0 雨、1 海中微粒、2 花粉／孢子光點、3 熱泉上升粒子
PROGS.ambient = {
  vin: VIN_STD, ids: true, dr: ['am', 'ab'], libs: ['particle'],
  vout: [['wp', 'vec3f'], ['q', 'vec2f'], ['k', 'vec4f']],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut {
  var o: VOut; let mode: f32 = d.am.x; let B: f32 = d.am.y; let i: f32 = f32(a.iid);
  let h: vec3f = vec3f(hash11(i * 1.37 + 0.1), hash11(i * 2.71 + 0.3), hash11(i * 3.93 + 0.7));
  let t: f32 = g.cam.w;
  var vel: vec3f = vec3f(0.0);
  if (mode < 0.5) { vel = vec3f(g.wind.x * 0.6, -11.0 - h.y * 3.0, g.wind.y * 0.6); }
  else if (mode < 1.5) { vel = vec3f(sin(t * 0.1 + h.x * 9.0), -0.15 - h.z * 0.2, cos(t * 0.13 + h.y * 7.0)) * 0.12; }
  else if (mode < 2.5) { vel = vec3f(g.wind.x * 0.25 + sin(t * 0.5 + h.z * 30.0) * 0.3, sin(t * 0.7 + h.x * 20.0) * 0.15, g.wind.y * 0.25 + cos(t * 0.4 + h.y * 30.0) * 0.3); }
  else { vel = vec3f(sin(t + h.x * 10.0) * 0.2, 1.2 + h.y, cos(t + h.z * 10.0) * 0.2); }
  let base: vec3f = select(g.cam.xyz, d.ab.xyz, mode > 2.5);
  var p: vec3f = h * B + vel * t;
  if (mode > 2.5) { p = vec3f(fract(h.x + 0.0) * B - B * 0.5, fract(h.y + t * (0.05 + h.z * 0.05)) * B * 2.0, fract(h.z) * B - B * 0.5); p = base + vec3f(p.x * (0.3 + p.y / B), p.y, p.z * (0.3 + p.y / B)); }
  else { p = base + (fract((p - base) / B) - 0.5) * B; }
  let size: f32 = select(select(select(0.012, 0.012 + h.x * 0.015, mode > 0.5), 0.008 + h.z * h.z * 0.028, mode > 1.5), 0.08 + h.x * 0.1, mode > 2.5);
  let wp: vec3f = bill(p, a.pos.xy, size, vel, select(0.0, 0.045, mode < 0.5));
  o.clip = g.vp * vec4f(wp, 1.0); o.wp = wp; o.q = a.pos.xy;
  // 遠近淡出（避免盒子邊界跳動）
  let dc: f32 = length(p - g.cam.xyz);
  o.k = vec4f(mode, sstep(B * 0.5, B * 0.3, dc) * sstep(0.5, 3.0, dc), h.x, h.y);
  return o;
}
fn frag(v: VOut) -> vec4f {
  let mode: f32 = v.k.x; let r: f32 = length(v.q);
  var a: f32 = sstep(1.0, 0.1, r) * v.k.y * d.am.z;
  a = a * softFade(v.clip.xy, v.clip.w, 0.4);
  if (a < 0.002) { discard; }
  if (mode < 0.5) { let c: vec3f = applyFog(partLight() * 0.9 + vec3f(0.02), v.wp); return vec4f(c * a * 0.35, a * 0.35); }
  if (mode < 1.5) { let c: vec3f = applyFog(partLight() * 0.8 + vec3f(0.03, 0.05, 0.06) * g.sunC.w, v.wp); return vec4f(c * a * 0.6, a * 0.6); }
  if (mode < 2.5) {
    // 白天是淡金色花粉，夜晚變成青綠與紫色的孢子光點，各自閃爍
    let fl: f32 = 0.5 + 0.5 * sin(g.cam.w * (1.0 + v.k.w * 2.0) + v.k.z * 40.0);
    // 四種顏色的光點：青綠、紫、洋紅、琥珀（不同物種的孢子），中心亮、外圈柔光
    let sel: f32 = v.k.z;
    var glowC: vec3f = vec3f(0.25, 1.0, 0.85);
    if (sel > 0.4) { glowC = vec3f(0.6, 0.45, 1.0); }
    if (sel > 0.68) { glowC = vec3f(1.0, 0.35, 0.75); }
    if (sel > 0.88) { glowC = vec3f(1.0, 0.72, 0.3); }
    let core: f32 = sstep(0.45, 0.0, length(v.q));
    glowC = glowC * (0.5 + core * 1.3);
    let dayC: vec3f = applyFog(partLight() * vec3f(1.0, 0.9, 0.6), v.wp);
    let c: vec3f = mix(dayC * a * 0.5, glowC * a * fl * 2.5, g.sunC.w);
    return vec4f(c, mix(a * 0.5, 0.0, g.sunC.w));
  }
  let c: vec3f = vec3f(1.0, 0.6, 0.3) * 0.6 + partLight() * 0.2; return vec4f(c * a * 0.5, a * 0.3);
}` };
const Effects = {
  N: 6000, n: 0, P: null, buf: null, quad: null, emitters: [], wakeT: 0, stepT: 0,
  init() {
    this.N = Math.round(6000 * Math.max(.4, Q.particles));
    // 每顆粒子：pos3 size | col4 | vel3 kind | life max drag grav | grow …
    this.P = new Float32Array(this.N * 16); this.P2 = new Float32Array(this.N * 2); this.out = new Float32Array(this.N * 12);
    this.buf = GFX.vbuf(null, this.N * 48);
    const g = new Geo(); g.vert([-1, -1, 0], [0, 0, 1], [0, 0]); g.vert([1, -1, 0], [0, 0, 1], [1, 0]); g.vert([1, 1, 0], [0, 0, 1], [1, 1]); g.vert([-1, 1, 0], [0, 0, 1], [0, 1]); g.quad(0, 1, 2, 3); this.quad = g.upload();
  },
  emit(p, v, size, col, kind, life, o = {}) {
    if (this.n >= this.N) return;
    const i = this.n++ * 16, P = this.P;
    P[i] = p[0]; P[i + 1] = p[1]; P[i + 2] = p[2]; P[i + 3] = size;
    P[i + 4] = col[0]; P[i + 5] = col[1]; P[i + 6] = col[2]; P[i + 7] = col[3];
    P[i + 8] = v[0]; P[i + 9] = v[1]; P[i + 10] = v[2]; P[i + 11] = kind;
    P[i + 12] = life; P[i + 13] = life; P[i + 14] = o.drag || .5; P[i + 15] = o.grav === undefined ? 0 : o.grav;
    this.P2[(this.n - 1) * 2] = o.grow || 0; this.P2[(this.n - 1) * 2 + 1] = col[3];
  },
  R(a) { return (Math.random() - .5) * 2 * a; },
  splash(p, size) {
    Audio3D.splash(p, size);
    const n = Math.min(80, 10 + size * 4), s = Math.max(.3, size);
    for (let k = 0; k < n; k++) { const a = Math.random() * TAU, r = Math.random(); this.emit([p[0] + Math.cos(a) * r * s * .5, p[1], p[2] + Math.sin(a) * r * s * .5], [Math.cos(a) * s * (.5 + r), s * (2 + Math.random() * 3), Math.sin(a) * s * (.5 + r)], .04 * s + .03, [.9, .95, 1, .9], 2, 1 + Math.random(), { grav: 9.8, drag: .2 }); }
    for (let k = 0; k < n / 3; k++) { const a = Math.random() * TAU; this.emit([p[0] + Math.cos(a) * s * .4, p[1] + .3, p[2] + Math.sin(a) * s * .4], [Math.cos(a) * s * .4, s * .3, Math.sin(a) * s * .4], s * .4 + .2, [.85, .9, .95, .35], 0, 2.5 + Math.random() * 2, { grow: s * .5, drag: 1.2 }); }
  },
  spout(p) { for (let k = 0; k < 50; k++) this.emit(add(p, [this.R(1), 0, this.R(1)]), [this.R(1.5), 10 + Math.random() * 8, this.R(1.5)], .8 + Math.random(), [.9, .93, .97, .5], 0, 3 + Math.random() * 2, { grow: 2.5, grav: 3, drag: .8 }); },
  dust(p, s, wet) {
    const c = wet ? [.7, .8, .85, .3] : [.55, .5, .42, .28];
    for (let k = 0; k < 3; k++) this.emit(add(p, [this.R(s * .3), .1, this.R(s * .3)]), [this.R(.6), .4 + Math.random() * .6, this.R(.6)], s * .25 + .1, c, 0, 1.2 + Math.random(), { grow: s * .3, drag: 1.5, grav: -.05 });
  },
  bubbles(p, n, s = .03) { for (let k = 0; k < n; k++) this.emit(add(p, [this.R(.2), this.R(.2), this.R(.2)]), [this.R(.2), .6 + Math.random() * .8, this.R(.2)], s * (.5 + Math.random()), [.8, .95, 1, .7], 2, 2 + Math.random() * 3, { grav: -1.2, drag: 1.5 }); },
  update(dt) {
    const P = this.P, P2 = this.P2; if (!P) return;
    let w = 0;
    for (let r = 0; r < this.n; r++) {
      const i = r * 16; P[i + 12] -= dt; if (P[i + 12] <= 0) continue;
      const dk = Math.exp(-P[i + 14] * dt);
      P[i + 8] *= dk; P[i + 9] = P[i + 9] * dk - P[i + 15] * dt; P[i + 10] *= dk;
      P[i] += P[i + 8] * dt; P[i + 1] += P[i + 9] * dt; P[i + 2] += P[i + 10] * dt;
      // 氣泡升到水面就消失
      if (P[i + 15] < 0 && P[i + 11] === 2 && P[i + 1] > SEA - .05) continue;
      P[i + 3] += P2[r * 2] * dt;
      const lf = P[i + 12] / P[i + 13]; P[i + 7] = P2[r * 2 + 1] * Math.min(1, lf * 3) * Math.min(1, (1 - lf) * 12 + .2);
      if (w !== r) { P.copyWithin(w * 16, i, i + 16); P2[w * 2] = P2[r * 2]; P2[w * 2 + 1] = P2[r * 2 + 1]; }
      w++;
    }
    this.n = w;
    // 持續發射源：瀑布水霧、熱泉
    const cam = Cam.pos;
    for (const E of this.emitters) {
      if (dist3(E.p, cam) > E.r) continue;
      E.acc = (E.acc || 0) + dt * E.rate * Math.max(.3, Q.particles);
      while (E.acc >= 1) { E.acc--; E.fn(E); }
    }
    // 玩家周圍：水下氣泡、翼尖氣流、奔跑塵土
    const e = Player.controlled();
    if (e) {
      const sp = e.sp, s = sp.size * e.scale, spd = Math.hypot(e.vel[0], e.vel[1], e.vel[2]);
      if (Player.underwater && spd > .3 && Math.random() < dt * (3 + spd)) this.bubbles(add(e.pos, [0, s * .2, 0]), 2, .02 + s * .004);
      if (sp.loco === 'fly' && spd > sp.mv.cruise * .9 && s < 20) { this.wakeT -= dt; if (this.wakeT < 0) { this.wakeT = .05; const r = qAxis([0, 1, 0], e.yaw); for (const sd of [-1, 1]) { const tip = add(e.pos, qRot(r, [sd * (sp.span || s) * e.scale * .48, 0, -.3 * s])); this.emit(tip, scl(e.vel, .45), .012 * s, [.85, .9, 1, .1], 2, .35, { drag: .6 }); } } }
      if (sp.loco === 'walk' && !e.swimming) { const hs = Math.hypot(e.vel[0], e.vel[2]); if (hs > sp.mv.run * e.scale * .7) { this.stepT -= dt * hs / (sp.mv.stride * e.scale * 2); if (this.stepT < 0) { this.stepT = .5; const b = biomeAt(e.pos[0], e.pos[2]); this.dust(e.pos, s * .5, flagAt(e.pos[0], e.pos[2]) & 8 ? 1 : 0); if (b[0] > .3) for (let k = 0; k < 2; k++) this.emit(add(e.pos, [this.R(.5), .2, this.R(.5)]), [this.R(1), 1.5 + Math.random(), this.R(1)], .04, [.25, .45, .2, .9], 2, 1, { grav: 6, drag: .5 }); } } }
      // 貼近海面飛行：水霧
      if ((sp.loco === 'fly' || sp.loco === 'swimAir') && e.pos[1] < SEA + s * .5 + 4 && spd > 15 && Math.random() < dt * 30) this.emit([e.pos[0] + this.R(s * .3), SEA + .2, e.pos[2] + this.R(s * .3)], [e.vel[0] * .3, 2 + Math.random() * 2, e.vel[2] * .3], .4 + s * .05, [.88, .93, .98, .3], 0, 1.5, { grow: 1.5, drag: 1 });
    }
  },
  upload() {
    const P = this.P, O = this.out; let k = 0;
    for (let r = 0; r < this.n; r++) { const i = r * 16; O.set(P.subarray(i, i + 12), k); k += 12; }
    if (this.n) GFX.write(this.buf, O.subarray(0, this.n * 12));
  },
  draw() {
    if (this.n) GFX.draw(PIPE.particle, this.quad, { buf: this.buf, off: 0 }, this.n, null);
    // 環境粒子
    const rain = Sky.wCur.rain, uw = Player.underwater, q = Q.particles;
    if (rain > .05 && !uw && Cam.pos[1] < 1800) GFX.draw(PIPE.ambient, this.quad, null, Math.round(5000 * q * rain), new Float32Array([0, 40, Math.min(1, rain * 1.5), 0, 0, 0, 0, 0]));
    if (uw) GFX.draw(PIPE.ambient, this.quad, null, Math.round(3500 * q), new Float32Array([1, 24, 1, 0, 0, 0, 0, 0]));
    else if (Cam.pos[1] < heightAt(Cam.pos[0], Cam.pos[2]) + 60 && Cam.pos[1] > SEA) { const b = biomeAt(Cam.pos[0], Cam.pos[2]); if (b[0] > .25 || b[1] > .2) GFX.draw(PIPE.ambient, this.quad, null, Math.round((1200 + 2200 * Sky.glow) * q), new Float32Array([2, 30, .4 + Sky.glow * .6, 0, 0, 0, 0, 0])); }
    if (dist3(Cam.pos, POI.vents) < 260 && uw) GFX.draw(PIPE.ambient, this.quad, null, Math.round(900 * q), new Float32Array([3, 14, 1, 0, POI.vents[0], heightAt(POI.vents[0], POI.vents[2]), POI.vents[2], 0]));
  },
};
Hooks.pipelines.push(P => { P('particle', 'particle', { blend: 'premul', write: false }); P('ambient', 'ambient', { blend: 'premul', write: false }); });
Hooks.late.push(ev => { if (ev === 'init') Effects.init(); });
Hooks.update.push(dt => Effects.update(dt));
Hooks.transparent.push(() => { Effects.upload(); Effects.draw(); });
