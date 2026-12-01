/* ───────── physics / controller：移動控制器（AI 與玩家共用） ─────────
   輸入（意圖）e.in = { dir:[x,y,z] 期望移動方向（世界座標）, speed 期望速度（m/s）, up -1..1, land 是否準備降落, jump, boost, brake }
   walk  ：沿地面（地形或岩體頂）行走；轉向率限制、只朝面向前進（不橫移）、坡度限制、深水擋住（兩棲可游）、岩體碰撞。
   fly   ：有慣性與簡化升力：速度低於失速速度會下沉、俯衝收翼加速、爬升耗速、轉彎側傾；接近地面且減速可停棲。
   swim  ：3D 慣性游動，限制在海床與海面之間（巨鯨會上浮換氣）。swimAir：雲海巨鯨在大氣中游動。
   drift ：傘收縮產生推力、阻力與緩慢下沉，隨海流／氣流飄移。hover：昆蟲高加速懸停。 */
const GRAV = 9.8;
function fwdOf(yaw, pitch = 0) { const cp = Math.cos(pitch); return [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp]; }
const Move = {
  walk(e, sp, dt) {
    const mv = sp.mv, s = e.scale, I = e.in;
    const want = I.dir && (I.dir[0] || I.dir[2]) ? Math.atan2(I.dir[0], I.dir[2]) : e.yaw;
    const dy = wrapPi(want - e.yaw), tr = mv.turn * (1 + (I.speed > 0 ? 0 : .5)) * dt * Math.min(1, 2.2 / Math.sqrt(Math.max(s, .3)));
    const turn = clamp(dy, -tr, tr); e.yaw = wrapPi(e.yaw + turn); e.turnRate = damp(e.turnRate || 0, turn / dt, 8, dt);
    // 只朝面向前進：轉得越大越慢
    let target = (I.speed || 0) * Math.max(0, Math.cos(dy)) * (e.swimming ? .55 : 1);
    const f = fwdOf(e.yaw);
    // 坡度限制
    const ahead = [e.pos[0] + f[0] * 1.5 * s, e.pos[2] + f[2] * 1.5 * s];
    const [gA] = World.groundBelow(ahead[0], e.pos[1] + 3 * s, ahead[1], 8 * s);
    const slope = (gA - e.pos[1]) / (1.5 * s);
    if (slope > (mv.maxSlope || 1.1) && !e.swimming) target *= .1;
    // 深水：非兩棲生物不進入
    const wlA = Water.levelAt(ahead[0], ahead[1]);
    if (!mv.amphib && wlA - gA > mv.hip * s * .9) target = Math.min(target, 0);
    const acc = mv.accel * s * dt;
    e.spd = (e.spd || 0) + clamp(target - (e.spd || 0), -acc * 1.6, acc);
    e.vel = [f[0] * e.spd, 0, f[2] * e.spd];
    let nx = e.pos[0] + e.vel[0] * dt, nz = e.pos[2] + e.vel[2] * dt;
    // 岩體碰撞（水平推出）
    const probe = [nx, e.pos[1] + mv.hip * s * .7, nz], sd = World.sdf(probe);
    if (sd < sp.rad * s) { const n = World.sdfNormal(probe); if (n[1] < .6) { nx += n[0] * (sp.rad * s - sd); nz += n[2] * (sp.rad * s - sd); e.spd *= .7; } }
    nx = clamp(nx, -HALF + 20, HALF - 20); nz = clamp(nz, -HALF + 20, HALF - 20);
    const [gh, feat] = World.groundBelow(nx, e.pos[1] + 2.5 * s, nz, 30 * s);
    e.onFeat = feat; if (feat && feat.vel) { nx += feat.vel[0] * dt; nz += feat.vel[2] * dt; }
    const wl = Water.levelAt(nx, nz), depth = wl - gh;
    e.swimming = !!(mv.amphib && depth > mv.hip * s * 1.1);
    let ny;
    if (e.swimming) { ny = wl - mv.hip * s * .7 + Math.sin(Frame.t * 1.5 + e.seed) * .05 * s; e.pitch = damp(e.pitch, 0, 4, dt); e.roll = damp(e.roll, 0, 4, dt); }
    else {
      // 跳躍與重力（人形）
      if (e.vy !== undefined) { e.vy -= GRAV * dt; ny = e.pos[1] + e.vy * dt; if (ny <= gh) { ny = gh; e.vy = 0; e.air = false; } else e.air = true; if (I.jump && !e.air) { e.vy = 5.2; e.air = true; } }
      else ny = damp(e.pos[1], gh, 14, dt);
      if (ny < gh) ny = gh;
      // 依前後左右的地面高度決定俯仰與側傾
      const L = sp.size * s * .35, r = qAxis(AX.y, e.yaw);
      const pf = add([nx, 0, nz], qRot(r, [0, 0, L])), pb = add([nx, 0, nz], qRot(r, [0, 0, -L])), pl = add([nx, 0, nz], qRot(r, [-L * .5, 0, 0])), pr = add([nx, 0, nz], qRot(r, [L * .5, 0, 0]));
      const hf = feat ? gh : heightAt(pf[0], pf[2]), hb = feat ? gh : heightAt(pb[0], pb[2]), hl = feat ? gh : heightAt(pl[0], pl[2]), hr = feat ? gh : heightAt(pr[0], pr[2]);
      e.pitch = damp(e.pitch, clamp(Math.atan2(hf - hb, 2 * L), -.5, .5), 5, dt); e.roll = damp(e.roll, clamp(Math.atan2(hl - hr, L), -.4, .4), 5, dt);
    }
    e.pos = [nx, ny, nz];
  },
  fly(e, sp, dt) {
    const mv = sp.mv, s = e.scale, I = e.in;
    if (e.perched) {
      e.vel = [0, 0, 0]; e.flapK = 0; e.spd = 0;
      const [gh, feat] = World.groundBelow(e.pos[0], e.pos[1] + 2, e.pos[2], 8); e.pos[1] = damp(e.pos[1], gh + sp.size * s * .12, 6, dt); if (feat && feat.vel) { e.pos[0] += feat.vel[0] * dt; e.pos[2] += feat.vel[2] * dt; }
      e.pitch = damp(e.pitch, .1, 3, dt); e.roll = damp(e.roll, 0, 3, dt);
      if ((I.speed > .1 && !I.land) || I.up > 0) { e.perched = false; e.spd = mv.min * 1.1; e.pitch = .5; e.vy = 0; e.takeoff = 1.2; }
      else { if (I.dir && (I.dir[0] || I.dir[2])) e.yaw = lerpAng(e.yaw, Math.atan2(I.dir[0], I.dir[2]), dt * 1.5); return; }
    }
    const d = I.dir && len(I.dir) > .01 ? norm(I.dir) : fwdOf(e.yaw, 0);
    const wantYaw = Math.atan2(d[0], d[2]), wantPitch = clamp(Math.asin(clamp(d[1], -1, 1)) + (I.up || 0) * .6, -1.2, 1.0);
    // 轉向率：低速轉得快、巨獸轉得慢
    const tr = mv.turn * (1.3 - .5 * clamp(e.spd / mv.max, 0, 1)) * dt;
    const dy = wrapPi(wantYaw - e.yaw), turn = clamp(dy, -tr, tr);
    e.yaw = wrapPi(e.yaw + turn); e.turnRate = damp(e.turnRate || 0, turn / dt, 4, dt);
    e.pitch = damp(e.pitch, wantPitch, 1.8 * Math.min(1, 3 / Math.sqrt(s)), dt);
    // 側傾：與轉彎率和速度成正比
    e.roll = damp(e.roll, clamp(-e.turnRate * (e.spd / (mv.cruise)) * .55, -1.1, 1.1), 3, dt);
    // 速度：目標速度＋重力分量（俯衝加速、爬升減速）＋阻力
    const tgt = clamp(I.speed || mv.cruise, 0, mv.max * (I.boost ? 1 : .8));
    e.spd = (e.spd || mv.cruise) + ((tgt - e.spd) * (I.brake ? .9 : .45) - GRAV * Math.sin(e.pitch) * .9) * dt;
    e.spd = clamp(e.spd, 0, mv.max * 1.25);
    // 振翅需求（爬升、低速）、俯衝收翼
    e.flapK = clamp(Math.max(0, e.pitch) * 1.4 + Math.max(0, (mv.cruise - e.spd) / mv.cruise) + (I.up > 0 ? .6 : 0) + (e.takeoff > 0 ? 1 : 0), 0, 1) * (I.boost ? 1 : .9);
    e.fold = clamp(-e.pitch * 1.6 - .25, 0, 1) * (I.up < 0 || e.pitch < -.5 ? 1 : .5);
    if (e.takeoff > 0) e.takeoff -= dt;
    const f = fwdOf(e.yaw, e.pitch);
    // 失速：低於最低速度會下沉
    const stall = clamp((mv.min - e.spd) / mv.min, 0, 1);
    e.vy = damp(e.vy || 0, -stall * 6 * Math.sqrt(s) * (e.takeoff > 0 ? 0 : 1) + (e.takeoff > 0 ? 3 : 0), 2, dt);
    e.vel = [f[0] * e.spd, f[1] * e.spd + e.vy, f[2] * e.spd];
    let p = add(e.pos, scl(e.vel, dt));
    // 地面與岩體：太近就拉起；準備降落且夠慢時停棲
    const [gh, feat] = World.groundBelow(p[0], p[1] + 2, p[2], 400);
    const clear = sp.size * s * .25 + 1;
    const wl = Water.levelAt(p[0], p[2]);
    if (p[1] < wl + clear * .5 && gh < wl) { p[1] = wl + clear * .5; e.pitch = Math.max(e.pitch, .05); }
    if (p[1] < gh + clear) {
      if ((I.land || I.brake) && e.spd < mv.cruise * .9) { e.perched = true; p[1] = gh + sp.size * s * .12; e.spd = 0; }
      else { p[1] = gh + clear; e.pitch = Math.max(e.pitch, .25); }
    }
    const sd = World.sdf(p); if (sd < sp.rad * s * 1.2) { const n = World.sdfNormal(p); p = add(p, scl(n, sp.rad * s * 1.2 - sd)); e.spd *= .97; }
    p[0] = clamp(p[0], -HALF * 1.3, HALF * 1.3); p[2] = clamp(p[2], -HALF * 1.3, HALF * 1.3); p[1] = Math.min(p[1], 4500);
    e.pos = p;
  },
  swim(e, sp, dt, air) {
    const mv = sp.mv, s = e.scale, I = e.in;
    const d = I.dir && len(I.dir) > .01 ? norm(I.dir) : fwdOf(e.yaw, e.pitch);
    let wantYaw = Math.atan2(d[0], d[2]); const wantPitch = clamp(Math.asin(clamp(d[1], -1, 1)) + (I.up || 0) * .5, -1.1, 1.1);
    // 大型海洋生物：前方水太淺就轉向較深的一側（避免擱淺）
    if (!air && sp.size * s > 8) {
      const L = sp.size * s * .7, need = sp.size * s * .3 + 2, dep = a => { const x = e.pos[0] + Math.sin(e.yaw + a) * L, z = e.pos[2] + Math.cos(e.yaw + a) * L; return Water.levelAt(x, z) - heightAt(x, z); };
      if (dep(0) < need) { const l = dep(.7), r = dep(-.7); wantYaw = e.yaw + (l > r ? 1.2 : -1.2); e.shallow = true; } else e.shallow = false;
    }
    const tr = mv.turn * dt * (1 + (I.speed > 0 ? 0 : .3)) * (e.shallow ? 2.5 : 1), dy = wrapPi(wantYaw - e.yaw), turn = clamp(dy, -tr, tr);
    e.yaw = wrapPi(e.yaw + turn); e.turnRate = damp(e.turnRate || 0, turn / dt, 3, dt);
    e.pitch = damp(e.pitch, wantPitch, mv.turn * 2, dt); e.roll = damp(e.roll, clamp(-e.turnRate * .6, -.5, .5), 2, dt);
    const tgt = clamp(I.speed === undefined ? mv.cruise : I.speed, 0, mv.max * (I.boost ? 1 : .75));
    const inertia = 1 / (1 + Math.log10(1 + mv.mass));
    e.spd = (e.spd || 0) + (tgt - (e.spd || 0)) * Math.min(1, dt * 1.5 * inertia);
    const f = fwdOf(e.yaw, e.pitch); e.vel = scl(f, e.spd);
    let p = add(e.pos, scl(e.vel, dt));
    const gh = heightAt(p[0], p[2]), half = sp.size * s * .12 + .3;
    if (air) {
      p[1] = clamp(p[1], Math.max(gh + 120 + sp.size * s * .3, 260), 1600);
    } else {
      const wl = Water.levelAt(p[0], p[2]);
      if (e.breach) { e.vy = (e.vy || 0) - GRAV * dt; p[1] += e.vy * dt; if (p[1] < wl - half && e.vy < 0) { e.breach = false; e.vy = 0; Effects && Effects.splash([p[0], wl, p[2]], sp.size * s * .3); } }
      else {
        const top = wl - half * (e.surface ? .3 : 1.2);
        if (p[1] > top) { p[1] = top; e.pitch = Math.min(e.pitch, e.surface ? .05 : 0); }
        if (p[1] < gh + half) { p[1] = gh + half; e.pitch = Math.max(e.pitch, .15); }
      }
      const sd = World.sdf(p); if (sd < sp.rad * s) { const n = World.sdfNormal(p); p = add(p, scl(n, sp.rad * s - sd)); }
    }
    p[0] = clamp(p[0], -HALF * 1.3, HALF * 1.3); p[2] = clamp(p[2], -HALF * 1.3, HALF * 1.3);
    e.pos = p;
  },
  drift(e, sp, dt, air) {
    const mv = sp.mv, s = e.scale, I = e.in;
    const pulse = e.pulse || 0, d = I.dir && len(I.dir) > .01 ? norm(I.dir) : [0, 0, 0];
    e.thrust = clamp((I.speed || 0) / mv.max, 0, 1);
    const push = scl(d, pulse * mv.max * 2.4 * (.3 + e.thrust) * dt);
    e.vel = add(scl(e.vel, Math.exp(-dt * 1.2)), push);
    e.vel[1] += ((I.up || 0) * 1.2 - .12 + (air ? .1 * Math.sin(Frame.t * .2 + e.seed * 9) : 0)) * dt;
    // 海流／氣流
    e.vel[0] += Math.sin(Frame.t * .05 + e.pos[2] * .002) * .05 * dt; e.vel[2] += Math.cos(Frame.t * .04 + e.pos[0] * .002) * .05 * dt;
    let p = add(e.pos, scl(e.vel, dt));
    const gh = heightAt(p[0], p[2]);
    if (air) p[1] = clamp(p[1], gh + 8, 2200);
    else { const wl = Water.levelAt(p[0], p[2]); p[1] = clamp(p[1], gh + 1.5 * s, wl - .6 * s); }
    const sd = World.sdf(p); if (sd < sp.rad * s) { const n = World.sdfNormal(p); p = add(p, scl(n, sp.rad * s - sd)); }
    if (len(d) > .01) e.yaw = lerpAng(e.yaw, Math.atan2(d[0], d[2]), dt * .5);
    e.pitch = damp(e.pitch, 0, 1, dt); e.roll = damp(e.roll, 0, 1, dt);
    e.pos = p;
  },
  hover(e, sp, dt) {
    const mv = sp.mv, I = e.in, d = I.dir && len(I.dir) > .01 ? norm(I.dir) : [0, 0, 0];
    const tv = add(scl(d, I.speed || 0), [0, (I.up || 0) * mv.climb, 0]);
    damp3(e.vel, tv, 5, dt);
    let p = add(e.pos, scl(e.vel, dt));
    const gh = heightAt(p[0], p[2]); if (p[1] < gh + .15) p[1] = gh + .15;
    const sd = World.sdf(p); if (sd < .2) { const n = World.sdfNormal(p); p = add(p, scl(n, .2 - sd)); }
    if (Math.hypot(e.vel[0], e.vel[2]) > .1) e.yaw = lerpAng(e.yaw, Math.atan2(e.vel[0], e.vel[2]), dt * 6);
    e.pitch = damp(e.pitch, -e.vel[1] * .1, 4, dt); e.roll = damp(e.roll, 0, 4, dt);
    e.pos = p;
  },
};
// 依移動方式選控制器與動畫
const LOCO = {
  walk: { move: (e, sp, dt) => Move.walk(e, sp, dt), anim: (e, sp, dt) => sp.glb ? Anim.glbPuppet(e, sp, dt) : sp.id === 'human' ? Anim.human(e, sp, dt) : Anim.legged(e, sp, dt) },
  fly: { move: (e, sp, dt) => Move.fly(e, sp, dt), anim: (e, sp, dt) => sp.glb ? Anim.glbPuppet(e, sp, dt) : Anim.flyer(e, sp, dt) },
  swim: { move: (e, sp, dt) => Move.swim(e, sp, dt, false), anim: (e, sp, dt) => sp.glb ? Anim.glbPuppet(e, sp, dt) : Anim.swim(e, sp, dt) },
  swimAir: { move: (e, sp, dt) => Move.swim(e, sp, dt, true), anim: (e, sp, dt) => sp.glb ? Anim.glbPuppet(e, sp, dt) : Anim.swim(e, sp, dt) },
  drift: { move: (e, sp, dt) => Move.drift(e, sp, dt, false), anim: (e, sp, dt) => sp.glb ? Anim.glbPuppet(e, sp, dt) : Anim.drift(e, sp, dt) },
  driftAir: { move: (e, sp, dt) => Move.drift(e, sp, dt, true), anim: (e, sp, dt) => sp.glb ? Anim.glbPuppet(e, sp, dt) : Anim.drift(e, sp, dt) },
  hover: { move: (e, sp, dt) => Move.hover(e, sp, dt), anim: (e, sp, dt) => sp.glb ? Anim.glbPuppet(e, sp, dt) : Anim.hover(e, sp, dt) },
};
