/* ───────── camera：攝影機 ─────────
   模式：free 自由攝影機、fp 第一人稱（依生物眼睛位置）、tp 第三人稱追尾、orbit 自由環繞、follow 自動跟隨選定生物、cine 電影式漫遊。
   第三人稱：平滑跟隨＋慣性、距離可調、碰撞避障（不穿入地形、岩體與水面下的地形）、預設距離依體型。 */
const Cam = {
  pos: [POI.spawn[0], 80, POI.spawn[2]], yaw: 0, pitch: -.05, roll: 0, fov: 70, near: .1, far: 60000,
  mode: 'free', view: M4.id(), proj: M4.id(), vp: M4.id(), ivp: M4.id(), planes: null,
  f: [0, 0, -1], r: [1, 0, 0], u: [0, 1, 0], speed: 30, shake: 0, dist: 8, distT: 8, orbitYaw: 0, orbitPitch: .25, vel: [0, 0, 0],
  smoothPos: null, cineT: 0, cineIdx: 0, followTarget: null, collide: true,
  dirs() {
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    this.f = [-sy * cp, sp, -cy * cp];                           // yaw 0 = 朝北（-z）
    let r = norm(cross(this.f, [0, 1, 0])); if (!isFinite(r[0])) r = [1, 0, 0];
    let u = cross(r, this.f);
    if (this.roll) { const c = Math.cos(this.roll), s = Math.sin(this.roll); const r2 = add(scl(r, c), scl(u, s)), u2 = add(scl(u, c), scl(r, -s)); r = r2; u = u2; }
    this.r = r; this.u = u;
  },
  matrices(asp) {
    this.dirs();
    let p = this.pos;
    if (this.shake > 0 && SETTINGS.shake) { const t = now() * 31, k = this.shake * .05; p = [p[0] + Math.sin(t) * k, p[1] + Math.sin(t * 1.3 + 1) * k, p[2] + Math.cos(t * .9) * k]; }
    this.eye = p;
    M4.view(p, this.f, this.u, this.view);
    M4.persp(this.fov * DEG, asp, this.near, this.far, GFX.reversedZ, this.proj);
    M4.mul(this.proj, this.view, this.vp); M4.inv(this.vp, this.ivp);
    this.planes = frustumPlanes(this.vp, this.planes);
  },
  lookInput(k = 1) {
    const s = .0022 * SETTINGS.sens * (this.fov / 70) * k;
    this.yaw -= Input.look[0] * s; this.pitch -= Input.look[1] * s * (SETTINGS.invertY ? -1 : 1);
    this.pitch = clamp(this.pitch, -1.53, 1.53);
  },
  // 自由攝影機：有慣性，可高速或極慢速；可選擇是否碰撞
  free(dt) {
    this.lookInput();
    if (Input.wheel) this.speed = clamp(this.speed * Math.pow(1.25, -Input.wheel), .3, 2000);
    const mv = Input.axis(), k = Input.fast ? 6 : Input.slow ? .12 : 1, sp = this.speed * k;
    const tgt = add(add(scl(this.f, mv[1] * sp), scl(this.r, mv[0] * sp)), [0, ((Input.up ? 1 : 0) - (Input.dn ? 1 : 0)) * sp, 0]);
    damp3(this.vel, tgt, 6, dt);
    this.pos = add(this.pos, scl(this.vel, dt));
    if (SETTINGS.collideFree) {
      const gh = heightAt(this.pos[0], this.pos[2]) + 1.2; if (this.pos[1] < gh) { this.pos[1] = gh; this.vel[1] = Math.max(0, this.vel[1]); }
      const sd = World.sdf(this.pos); if (sd < 1.2) { const n = World.sdfNormal(this.pos); this.pos = add(this.pos, scl(n, 1.2 - sd)); }
    }
    this.roll = damp(this.roll, 0, 4, dt);
    this.pos[0] = clamp(this.pos[0], -HALF * 1.6, HALF * 1.6); this.pos[2] = clamp(this.pos[2], -HALF * 1.6, HALF * 1.6); this.pos[1] = clamp(this.pos[1], -900, 9000);
  },
  // 第三人稱：target 提供 center（觀察點）、size（體型公尺）、yaw（朝向）
  thirdPerson(dt, tgt, orbitFree) {
    if (Input.wheel) this.distT = clamp(this.distT * Math.pow(1.15, Input.wheel), tgt.size * .9, tgt.size * 14 + 6);
    this.dist = damp(this.dist, this.distT, 6, dt);
    this.lookInput();
    const c = tgt.center;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const back = [sy * cp, -sp, cy * cp];
    let want = add(c, scl(back, this.dist));
    // 碰撞避障：沿視線找地形／岩體交點，拉近攝影機
    let dmax = this.dist; const steps = 16;
    for (let i = 1; i <= steps; i++) {
      const t = this.dist * i / steps, p = add(c, scl(back, t));
      const gh = heightAt(p[0], p[2]) + .6, sd = World.sdf(p);
      if (p[1] < gh || sd < .6) { dmax = Math.max(tgt.size * .35, t - this.dist / steps); break; }
    }
    want = add(c, scl(back, Math.min(this.dist, dmax)));
    const gh = heightAt(want[0], want[2]) + .5; if (want[1] < gh) want[1] = gh;
    if (!this.smoothPos) this.smoothPos = want.slice();
    damp3(this.smoothPos, want, 14, dt);
    this.pos = this.smoothPos.slice();
    this.roll = damp(this.roll, tgt.roll ? tgt.roll * .35 : 0, 3, dt);
  },
  firstPerson(dt, eye, roll) { this.lookInput(); this.pos = eye.slice(); this.smoothPos = null; this.roll = damp(this.roll, roll || 0, 5, dt); },
};
// 開場視點（自由攝影機；p[1] 為離地高度）
const OPENING = { p: [-214, 18, 644], yaw: -.15, pitch: -.06 };
// 預設景觀視點（1–9）
const VIEWPOINTS = [
  { n: '森林出生點', p: [-150, 3, 480], yaw: -.8, pitch: .05 },
  { n: '峽谷與浮空島', p: [560, 470, -980], yaw: .15, pitch: .02 },
  { n: '雲海之上', p: [300, 620, -1500], yaw: -.6, pitch: -.12 },
  { n: '潟湖海岸', p: [-1210, 16, 240], yaw: 1.4, pitch: -.06 },
  { n: '珊瑚礁（水下）', p: [-1450, -9, 380], yaw: 1.2, pitch: -.15 },
  { n: '深海溝', p: [-3200, -320, 420], yaw: 1.5, pitch: -.3 },
  { n: '花海高原', p: [1900, 230, 1300], yaw: -2.4, pitch: -.02 },
  { n: '生命樹', p: [330, 120, 380], yaw: .8, pitch: .3 },
  { n: '山脈全景', p: [-200, 900, -600], yaw: -.3, pitch: -.2 },
];
