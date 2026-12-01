/* ───────── animation：程序化動畫 ─────────
   legged：步態相位（四足／六足三腳架／八足波浪／雙足）、腳掌落地鎖定（避免滑步）、兩骨 IK 貼合地形、
           身體起伏、轉向時脊椎彎曲、尾巴延遲擺動、低頭吃草、呼吸。
   flyer ：振翅（下拍快、上揚慢，頻率依體型）、滑翔展翼、俯衝收翼、轉彎側傾、尾與尾帶跟隨。
   swim  ：沿脊椎的行進波（魚左右、鯨上下）、胸鰭划動；魟魚翼鰭波動。
   drift ：水母傘收縮與觸手延遲擺動。 hover：昆蟲高頻振翅懸停。 */
Pose.prototype.solveBone = function (i, s) {
  const B = this.rig.b, pa = B[i].parent, lq = [this.q[i * 4], this.q[i * 4 + 1], this.q[i * 4 + 2], this.q[i * 4 + 3]];
  const pq = [this.wq[pa * 4], this.wq[pa * 4 + 1], this.wq[pa * 4 + 2], this.wq[pa * 4 + 3]], off = qRot(pq, scl(sub(B[i].pos, B[pa].pos), s));
  this.wp[i * 3] = this.wp[pa * 3] + off[0]; this.wp[i * 3 + 1] = this.wp[pa * 3 + 1] + off[1]; this.wp[i * 3 + 2] = this.wp[pa * 3 + 2] + off[2];
  this.wq.set(qMul(pq, lq), i * 4);
};
const GAIT_OFF = {
  hex: [0, .5, .5, 0, 0, .5],          // L0 R0 L1 R1 L2 R2（交替三腳架）
  quad: [.25, .75, 0, .5],              // 側對步態（L0 前左…）
  oct: [0, .5, .25, .75, .5, 0, .75, .25],
  biped: [0, .5],
};
const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const Anim = {
  legged(e, sp, dt) {
    const P = e.pose, R = sp.R, s = e.scale, t = Frame.t + e.seed * 10;
    const hs = Math.hypot(e.vel[0], e.vel[2]), mv = sp.mv;
    P.reset();
    // 步態頻率：步幅隨速度變長
    const stride = mv.stride * s * (1 + hs / (mv.run * s) * .9);
    const freq = hs > .05 * s ? hs / (stride * 2) : 0;
    e.gp = (e.gp || 0) + freq * dt;
    const runK = clamp(hs / (mv.run * s), 0, 1.4);
    // 脊椎：轉向彎曲、呼吸、低頭吃草／喝水、警戒抬頭
    const bend = clamp(e.turnRate || 0, -1.5, 1.5) * .12;
    const breath = Math.sin(t * (1.4 - runK * .4) * (2 / Math.sqrt(s + .5))) * .02;
    const graze = e.headDown || 0, alert = e.alert || 0;
    R.fr.forEach((b, i) => { if (i === 0) return; const k = i / R.fr.length; const yawQ = qAxis(AX.y, bend * (1 + k)); const pit = (k > .5 ? graze * .32 - alert * .12 : 0) + (i === 1 ? breath : 0) + (k > .5 ? Math.sin(t * .7 + e.seed) * .03 : 0) - (k > .5 ? runK * .08 : 0); P.set(P.rig.i(b), qMul(yawQ, qAxis(AX.x, pit))); });
    R.tl.forEach((b, i) => { if (i === 0) return; const k = i / R.tl.length; const sway = Math.sin(t * (1.2 + runK * 2) - k * 2.4) * (.06 + runK * .05) * k - bend * 1.4 * k; P.set(P.rig.i(b), qMul(qAxis(AX.y, sway), qAxis(AX.x, -runK * .05 * k + Math.sin(t * .9 - k) * .03))); });
    // 身體起伏（每個步態週期兩次）
    const bob = freq > 0 ? Math.abs(Math.sin(e.gp * TAU)) * .03 * s * (1 + runK * 2) - .015 * s * runK : 0;
    const rootQ = qEuler(e.yaw, e.pitch, e.roll);
    const rootP = [e.pos[0], e.pos[1] + bob - (e.crouch || 0) * .3 * s, e.pos[2]];
    P.solve(rootP, rootQ, s);
    // 腳：相位、落地鎖定、IK
    const offs = GAIT_OFF[sp.gait] || GAIT_OFF.quad, duty = mix(.62, .38, clamp(runK, 0, 1));
    if (!e.feet) e.feet = R.legs.map(() => ({ p: null, lift: null, st: true }));
    const fwd = qRot(rootQ, [0, 0, 1]), up = [0, 1, 0];
    R.legs.forEach((L, i) => {
      const F = e.feet[i];
      const hip = P.wpos(L.u);
      // 休息位置：腳趾在髖關節正下方略前
      const restLocal = [L.toe[0], 0, L.toe[2] - L.L.foot * .4];
      const rw = add(e.pos, qRot(qAxis(AX.y, e.yaw), scl(restLocal, s)));
      const lead = scl(e.vel, freq > 0 ? duty / Math.max(freq, .01) * .5 : 0);
      const tx = rw[0] + lead[0], tz = rw[2] + lead[2];
      const [gy] = e.onFeat ? World.groundBelow(tx, e.pos[1] + 2 * s, tz, 6 * s) : [heightAt(tx, tz)];
      const target = [tx, gy, tz];
      if (!F.p) { F.p = target.slice(); F.lift = target.slice(); }
      const ph = freq > 0 ? ((e.gp + offs[i % offs.length]) % 1 + 1) % 1 : 0;
      if (freq <= 0) { damp3(F.p, target, 8, dt); F.st = true; }
      else if (ph < duty) { if (!F.st) { F.st = true; F.p = target.slice(); } F.p[1] = Math.max(F.p[1], (e.onFeat ? F.p[1] : heightAt(F.p[0], F.p[2]))); }
      else { if (F.st) { F.st = false; F.lift = F.p.slice(); } const u = (ph - duty) / (1 - duty), uu = u * u * (3 - 2 * u); F.p = lerp3(F.lift, target, uu); F.p[1] += Math.sin(Math.PI * u) * (.12 + runK * .2) * s * L.L.upper; }
      // 腳太遠（例如被推、轉身）就直接重新落地
      if (dist3(F.p, target) > stride * 1.6) { F.p = target.slice(); F.lift = target.slice(); }
      // IK：踝在腳趾上方，膝蓋朝向依前後腳而不同
      const ankH = (L.ank[1]) * s * .9;
      const toeDir = norm([fwd[0], 0, fwd[2]]);
      const ank = sub(add(F.p, [0, ankH, 0]), scl(toeDir, L.l3 * s * .55));
      const pole = add(scl(fwd, L.L.pole), [L.side * .25, .2, 0]);
      const knee = ik2(hip, ank, L.l1 * s, L.l2 * s, pole);
      aimBone(P, L.u, sub(L.knee, L.hip), sub(knee, hip)); P.solveBone(L.u, s); P.solveBone(L.l, s);
      aimBone(P, L.l, sub(L.ank, L.knee), sub(ank, P.wpos(L.l))); P.solveBone(L.l, s); P.solveBone(L.f, s);
      aimBone(P, L.f, sub(L.toe, L.ank), sub(F.p, P.wpos(L.f))); P.solveBone(L.f, s);
    });
  },
  flyer(e, sp, dt) {
    const P = e.pose, R = sp.R, s = e.scale, mv = sp.mv, t = Frame.t + e.seed * 7;
    P.reset();
    // 振翅頻率依體型：小鳥快、巨獸慢；flapK＝需要推力的程度
    const fk = e.flapK === undefined ? .5 : e.flapK, fold = e.fold || 0, landed = e.perched ? 1 : 0;
    e.fp = (e.fp || 0) + mv.flap * (.6 + fk * .8) * dt;
    const ph = e.fp * TAU, flapAmp = (.15 + fk * .75) * (1 - fold) * (1 - landed);
    // 下拍快、上揚慢的不對稱波形
    const wave = Math.sin(ph) + .25 * Math.sin(2 * ph - .6);
    R.wings.forEach(w => {
      const sd = w.side, wi = w.wi, lag = wi * .7;
      const wv = Math.sin(ph - lag) + .25 * Math.sin(2 * (ph - lag) - .6);
      const dihedral = .08 + .12 * (1 - fk);   // 滑翔時略呈 V 形
      // 停棲時把翼收在身側
      const sh = qMul(qAxis(AX.z, sd * (wv * flapAmp + dihedral) * (1 - landed) + sd * landed * .9), qAxis(AX.y, sd * (fold * .9 + landed * 1.1)));
      P.set(w.a, sh);
      P.set(w.b, qMul(qAxis(AX.z, -sd * wv * flapAmp * .35 * (1 - landed) - sd * landed * 1.6), qAxis(AX.y, -sd * (fold * 1.2 + landed * 1.5))));
      P.set(w.c, qMul(qAxis(AX.z, -sd * Math.max(0, -wv) * flapAmp * .4), qAxis(AX.y, sd * (fold * 1.3 + landed * 1.6))));
      w.fingers.forEach((f, k) => { P.set(f.a, qAxis(AX.y, -sd * (fold + landed) * .5 * k)); P.set(f.b, qAxis(AX.z, -sd * (Math.sin(ph - lag - .5) * flapAmp * .25))); });
    });
    // 頸部穩定（抵消身體俯仰）、頭部張望；尾巴跟隨轉向
    const look = Math.sin(t * .3) * .25 * (1 - fk * .5);
    R.fr.forEach((b, i) => { if (i < 2) return; const k = i / R.fr.length; P.set(P.rig.i(b), qMul(qAxis(AX.y, look * k * .5 + (e.turnRate || 0) * .1 * k), qAxis(AX.x, -e.pitch * .35 * k + Math.sin(ph) * flapAmp * .03))); });
    R.tl.forEach((b, i) => { if (i === 0) return; const k = i / R.tl.length; P.set(P.rig.i(b), qMul(qAxis(AX.y, -(e.turnRate || 0) * .18 * k + Math.sin(t * 1.3 - k * 2) * .05 * k), qAxis(AX.x, e.pitch * .25 * k + Math.sin(ph - k) * flapAmp * .05))); });
    const bob = -wave * flapAmp * .04 * s;
    P.solve([e.pos[0], e.pos[1] + bob, e.pos[2]], qEuler(e.yaw, e.pitch, e.roll), s);
  },
  swim(e, sp, dt) {
    const P = e.pose, R = sp.R, s = e.scale, mv = sp.mv, t = Frame.t + e.seed * 5;
    P.reset();
    const spd = len(e.vel) / s, big = sp.size > 50;
    e.swp = (e.swp || 0) + (big ? .08 : 1.2) * (.4 + spd * (big ? 4 : .9)) * dt;
    const ph = e.swp * TAU, axis = big ? AX.x : AX.y, amp = big ? .045 : .22;
    const n = R.bw.length;
    if (mv.ray) {
      R.fins.forEach(f => { P.set(f.a, qAxis(AX.z, f.side * Math.sin(ph) * .35)); P.set(f.b, qAxis(AX.z, f.side * Math.sin(ph - 1.1) * .45)); });
      R.bw.forEach((b, i) => { if (i === 0) return; P.set(P.rig.i(b), qAxis(AX.x, Math.sin(ph - i * .8) * .05 * i)); });
    } else {
      R.bw.forEach((b, i) => { if (i === 0) return; const k = i / n; P.set(P.rig.i(b), qMul(qAxis(axis, Math.sin(ph - k * 3) * amp * (.3 + k * 1.4)), qAxis(AX.y, -(e.turnRate || 0) * .25 * k))); });
      R.fw.forEach((b, i) => { if (i === 0) return; P.set(P.rig.i(b), qAxis(axis, -Math.sin(ph) * amp * .25)); });
      R.fins.forEach(f => { const fl = Math.sin(ph * (big ? 1 : .7) + f.side) * (big ? .15 : .35); P.set(f.a, qAxis(AX.z, f.side * fl)); P.set(f.b, qAxis(AX.z, f.side * fl * .6)); });
    }
    P.solve(e.pos, qEuler(e.yaw, e.pitch, e.roll), s);
  },
  drift(e, sp, dt) {
    const P = e.pose, s = e.scale, t = Frame.t + e.seed * 9;
    P.reset();
    e.jp = (e.jp || 0) + sp.mv.pulse * dt * (.6 + (e.thrust || .3));
    const c = Math.sin(e.jp * TAU); e.pulse = Math.max(0, c) * Math.max(0, c);
    const v = e.vel;
    sp.build && e.chains && e.chains.forEach((ch, k) => ch.forEach((b, j) => { const a = Math.sin(t * 1.3 + k * 1.7 - j * .8) * .12 * (j + 1) / 5 + e.pulse * .1 * (j === 0 ? 1 : -.3); P.set(b, qMul(qAxis(AX.x, a + v[2] * .15), qAxis(AX.z, Math.cos(t + k * 2.1 - j) * .1 + v[0] * .15))); }));
    P.solve(e.pos, qEuler(e.yaw, e.pitch, e.roll), s);
  },
  hover(e, sp, dt) {
    const P = e.pose, s = e.scale, t = Frame.t * 55 + e.seed * 9;
    P.reset();
    for (const [n, sd, o] of [['wl0', -1, 0], ['wr0', 1, 0], ['wl1', -1, .6], ['wr1', 1, .6]]) P.set(P.rig.i(n), qAxis(AX.z, sd * Math.sin(t + o) * (e.perched ? .05 : .9)));
    P.set(P.rig.i('abd'), qAxis(AX.x, Math.sin(Frame.t * 2 + e.seed) * .1));
    P.solve(e.pos, qEuler(e.yaw, e.pitch, e.roll), s);
  },
  human(e, sp, dt) {
    const P = e.pose, r = HUMAN_RIG, t = Frame.t, hs = Math.hypot(e.vel[0], e.vel[2]);
    P.reset();
    if (e.swimming) {
      const ph = t * 2.2; P.set(r.i('pelvis'), qAxis(AX.x, 1.2));
      for (const s of ['L', 'R']) { const sd = s === 'L' ? -1 : 1; P.set(r.i(s + 'arm'), qMul(qAxis(AX.x, -2.6 + Math.sin(ph + (sd > 0 ? 0 : Math.PI)) * .8), qAxis(AX.z, sd * -.2))); P.set(r.i(s + 'thigh'), qAxis(AX.x, Math.sin(ph * 1.5 + sd) * .35)); P.set(r.i(s + 'shin'), qAxis(AX.x, .25 + Math.sin(ph * 1.5 + sd - 1) * .2)); }
    } else if (e.riding) {
      for (const s of ['L', 'R']) { const sd = s === 'L' ? -1 : 1; P.set(r.i(s + 'thigh'), qMul(qAxis(AX.x, -1.3), qAxis(AX.z, sd * .5))); P.set(r.i(s + 'shin'), qAxis(AX.x, 1.4)); P.set(r.i(s + 'arm'), qMul(qAxis(AX.x, -.8), qAxis(AX.z, -sd * .9))); P.set(r.i(s + 'fore'), qAxis(AX.y, sd * .6)); }
      P.set(r.i('spine'), qAxis(AX.x, .25));
    } else {
      const k = clamp(hs / 6, 0, 1.3); e.wp = (e.wp || 0) + hs / 1.7 * dt; const ph = e.wp * TAU;
      for (const s of ['L', 'R']) {
        const sd = s === 'L' ? -1 : 1, a = Math.sin(ph + (sd > 0 ? 0 : Math.PI));
        P.set(r.i(s + 'thigh'), qAxis(AX.x, -a * (.35 + .35 * k) - (e.crouch || 0) * .9));
        P.set(r.i(s + 'shin'), qAxis(AX.x, Math.max(0, -Math.cos(ph + (sd > 0 ? 0 : Math.PI))) * (.4 + .7 * k) + (e.crouch || 0) * 1.6));
        P.set(r.i(s + 'arm'), qMul(qAxis(AX.x, a * (.25 + .4 * k)), qAxis(AX.z, -sd * 1.25)));
        P.set(r.i(s + 'fore'), qAxis(AX.y, sd * (.2 + .5 * k)));
      }
      P.set(r.i('spine'), qAxis(AX.x, .06 * k + Math.sin(t * 1.5) * .01)); P.set(r.i('head'), qAxis(AX.x, -(e.lookPitch || 0) * .5));
    }
    const bob = e.swimming ? 0 : Math.abs(Math.sin((e.wp || 0) * TAU)) * .04 * clamp(hs / 3, 0, 1) - (e.crouch || 0) * .35;
    P.solve([e.pos[0], e.pos[1] + bob - (e.swimming && !e.diving ? .9 : 0), e.pos[2]], e.riding && e.rideQ ? e.rideQ : qEuler(e.yaw, e.diving ? e.pitch : 0, 0), 1);
  },
  /* GLB 資產（剛體傀儡）：依 sp.R 裡偵測到的部位類型（腿／翅膀鰭／尾／觸手／鉗爪）
     各自用一個簡單的剛性鉸接動畫驅動，沿用與 procedural 動畫相同的相位累加器
     （e.gp 步態、e.fp 振翅、e.swp 游動、e.jp 脈動），讓玩家與 AI 共用同一套邏輯。 */
  glbPuppet(e, sp, dt) {
    const P = e.pose, R = sp.R, s = e.scale, mv = sp.mv, t = Frame.t + e.seed * 8;
    P.reset();
    const hs = Math.hypot(e.vel[0], e.vel[2]);
    let bob = 0;
    if (R.legs.length) {
      const stride = (mv.stride || 1) * s * (1 + hs / Math.max(mv.run || mv.walk || 1, .1) * .9);
      const freq = hs > .05 * s ? hs / (stride * 2) : 0;
      e.gp = (e.gp || 0) + freq * dt;
      const runK = clamp(hs / Math.max(mv.run || (mv.walk || 1) * 2, .1), 0, 1.4);
      const offs = GAIT_OFF[R.gait] || GAIT_OFF.quad, amp = .22 + runK * .4;
      R.legs.forEach((L, i) => {
        const cyc = ((e.gp + offs[i % offs.length]) % 1 + 1) % 1, ph = cyc * TAU;
        const fore = Math.sin(ph) * amp, lift = Math.max(0, Math.sin(ph)) * amp * .5;
        P.set(L.bone, qMul(qAxis(AX.x, fore), qAxis(AX.z, L.side * lift * .3)));
      });
      bob = freq > 0 ? Math.abs(Math.sin(e.gp * TAU * 2)) * .025 * s * (1 + runK) : 0;
    }
    if (R.wings.length) {
      const aerial = sp.loco === 'fly' || sp.loco === 'driftAir' || sp.loco === 'hover';
      if (aerial) {
        const fk = e.flapK === undefined ? .5 : e.flapK, fold = e.fold || 0, landed = e.perched ? 1 : 0;
        e.fp = (e.fp || 0) + (mv.flap || 2) * (.6 + fk * .8) * dt;
        const ph = e.fp * TAU, flapAmp = (.2 + fk * .7) * (1 - fold) * (1 - landed);
        R.wings.forEach(w => {
          const lag = w.seg === 'outer' ? .55 : w.seg === 'rear' ? .4 : 0;
          const wv = Math.sin(ph - lag) + .25 * Math.sin(2 * (ph - lag) - .6);
          const dihedral = .1 + .15 * (1 - fk);
          P.set(w.bone, qMul(qAxis(AX.z, w.side * (wv * flapAmp + dihedral) * (1 - landed) + w.side * landed * .85), qAxis(AX.x, Math.abs(wv) * flapAmp * .25)));
        });
      } else {
        const spd = len(e.vel) / Math.max(s, .01);
        e.swp = (e.swp || 0) + 1.1 * (.4 + spd * .9) * dt;
        const ph = e.swp * TAU;
        R.wings.forEach(w => {
          const lag = w.seg === 'outer' ? .5 : 0;
          const fl = Math.sin(ph - lag + (w.side > 0 ? 0 : Math.PI * .15)) * .3;
          P.set(w.bone, qMul(qAxis(AX.z, w.side * fl), qAxis(AX.y, w.side * fl * .3)));
        });
      }
    }
    if (R.tail !== null) {
      const sway = (sp.loco === 'swim' || sp.loco === 'swimAir') ? Math.sin((e.swp || 0) * TAU) * .25 : Math.sin(t * 1.1) * .06 - (e.turnRate || 0) * .25;
      P.set(R.tail, qAxis(AX.y, clamp(sway, -.6, .6)));
    }
    if (R.tendrils.length) {
      e.jp = (e.jp || 0) + (mv.pulse || .8) * dt * (.6 + (e.thrust || .3));
      const c = Math.sin(e.jp * TAU); e.pulse = Math.max(0, c) * Math.max(0, c);
      const v = e.vel;
      R.tendrils.forEach(T => { const k = T.idx; const a = Math.sin(t * 1.3 + k * 1.7) * .18 + e.pulse * .22 + v[2] * .1; P.set(T.bone, qMul(qAxis(AX.x, a), qAxis(AX.z, Math.cos(t + k * 2.1) * .14 + v[0] * .1))); });
    }
    if (R.claws.length) R.claws.forEach(C => P.set(C.bone, qAxis(AX.y, C.side * (.08 + .05 * Math.sin(t * .8 + C.side)))));
    const rootQ = qEuler(e.yaw, e.pitch, e.roll);
    P.solve([e.pos[0], e.pos[1] + bob, e.pos[2]], rootQ, s);
  },
};
