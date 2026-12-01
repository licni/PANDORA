/* ───────── ecology：生物實體、族群、自主行為、群體、繪製 ─────────
   每隻生物都是獨立實體（位置、速度、姿勢、狀態機）。玩家化身時只是把該實體的 ai 關掉，改由玩家輸入寫入同一個 e.in，
   所以模型、動畫、移動控制器完全相同，也不會產生重複或消失的個體。
   族群：每個物種在相機周圍維持目標數量（依畫質），在視野外的棲地生成，遠離後回收；巨獸是全域固定數量。
   行為：待機、漫遊、覓食（低頭）、群體移動、飲水、休息（夜晚）、警戒、逃跑、追逐、捕食（含冷卻）、巡邏、
         停棲／返巢、遷徙（群體中心緩慢移動）、天氣影響（下雨時聚集、少飛）、日夜差異。 */
let ENT_ID = 1;
const Fauna = {
  ents: [], groups: [], swarms: [], bones: null, bonesTex: null, rows: 0, popT: 0, aiT: 0, killed: 0,
  init() {
    for (const sp of SPECIES_LIST) {
      const b0 = sp.build(0), b1 = sp.build(1);
      sp.rig = b0.rig; sp.R = b0.R; sp.mesh = [b0.geo.upload(), b1.geo.upload()];
      if (b0.T) sp.chainIdx = b0.T.map(ch => ch.map(n => sp.rig.i(n)));
      sp.geo0 = b0.geo; this.eyeAnchor(sp, b0);
      if (sp.rig.n > MAXB) console.warn(sp.id + ' 骨頭數超過上限');
      sp.inst = GFX.vbuf(null, 256 * 32); sp.instData = new Float32Array(256 * 8); sp.list = [[], []];
      const P = sp.pal; sp.params = new Float32Array([...P.pa, P.ptype || 0, ...P.pb, P.irid || 0, ...P.pc, P.tr || .8, ...P.pg, P.gi || 1, 0, 0, P.bump || 1, P.jelly ? 1 : 0]);
    }
    this.bones = new Float32Array(MAXB * 12 * BONE_ROWS);
    this.bonesTex = GFX.tex({ w: MAXB * 3, h: BONE_ROWS, fmt: 'rgba32f', filter: 'nearest' }); GFX.setGlobalTex('tBones', this.bonesTex);
    this.initSwarms();
    this.initialPopulation();
  },
  // 第一人稱攝影機錨點：頭骨上方表面附近（由綁定姿勢的網格算出，任何新物種自動適用）
  eyeAnchor(sp, b) {
    const R = b.R || {}, rig = b.rig;
    let hb = R.fr ? rig.i(R.fr[R.fr.length - 1]) : R.fw ? rig.i(R.fw[R.fw.length - 1]) : rig.i('head') !== undefined ? rig.i('head') : rig.i('bell') !== undefined ? rig.i('bell') : 0;
    sp.headBone = hb; const bp = rig.b[hb].pos, g = b.geo, S = g.S;
    let top = -1e9, zs = 0, n = 0; const pts = [];
    for (let i = 0; i < g.n; i++) { const o = i * S; if (g.v[o + 16] !== hb || g.v[o + 20] < .5) continue; pts.push([g.v[o] - bp[0], g.v[o + 1] - bp[1], g.v[o + 2] - bp[2]]); }
    for (const p of pts) top = Math.max(top, p[1]);
    for (const p of pts) if (p[1] > top - Math.max(.02, top * .4)) { zs += p[2]; n++; }
    sp.eyeL = pts.length ? [0, top * .85, n ? zs / n : 0] : [0, sp.size * .1, sp.size * .2];
    if (sp.loco === 'drift' || sp.loco === 'driftAir') sp.eyeL = [0, -sp.size * .15, sp.rad * 1.2];
  },
  spawn(sp, pos, o = {}) { const e = this.make(sp, pos, o); this.ents.push(e); return e; },
  // 建立實體但不加入世界（玩家的探索者、圖鑑預覽）
  make(sp, pos, o = {}) {
    if (typeof sp === 'string') sp = SPECIES[sp];
    const r = Math.random;
    const e = { id: ENT_ID++, sp, pos: pos.slice(), vel: [0, 0, 0], yaw: o.yaw !== undefined ? o.yaw : r() * TAU, pitch: 0, roll: 0, spd: 0, scale: o.scale || (.88 + r() * .24), seed: r(), hue: r(), in: { dir: [0, 0, 0], speed: 0, up: 0 },
      state: 'idle', stT: r() * 4, ai: true, pose: new Pose(sp.rig), group: o.group || null, home: o.home || pos.slice(), hunger: r(), energy: 1, cool: 0, global: !!o.global, perched: !!o.perched, alert: 0, headDown: 0, crouch: 0, animT: 0 };
    if (sp.chainIdx) e.chains = sp.chainIdx;
    if (sp.loco === 'fly') { e.spd = o.perched ? 0 : sp.mv.cruise; }
    return e;
  },
  remove(e) { const i = this.ents.indexOf(e); if (i >= 0) this.ents.splice(i, 1); },
  // ── 棲地取樣：回傳一個合適的位置或 null ──
  habitatPoint(h, near, rmin, rmax) {
    for (let k = 0; k < 24; k++) {
      const a = Math.random() * TAU, d = rmin + Math.random() * (rmax - rmin), x = near[0] + Math.cos(a) * d, z = near[2] + Math.sin(a) * d;
      if (!inWorld(x, z)) continue;
      const y = heightAt(x, z), b = biomeAt(x, z), wl = waterLevelAt(x, z);
      switch (h) {
        case 'forest': if (b[0] > .45 && y > wl + 1 && slopeAt(x, z) < .5) return [x, y, z]; break;
        case 'forestEdge': if (b[0] > .2 && y > wl + 1 && slopeAt(x, z) < .45) return [x, y, z]; break;
        case 'meadow': if ((b[0] < .55 || b[1] > .2) && y > wl + 1 && slopeAt(x, z) < .4) return [x, y, z]; break;
        case 'beach': if ((flagAt(x, z) & 8) && y > -1.5 && y < 4) return [x, y, z]; break;
        case 'shore': if (Math.abs(y - wl) < 2.5 && (wl > 1 || (flagAt(x, z) & 8))) return [x, y, z]; break;
        case 'reef': if (y < -4 && y > -40) return [x, mix(y + 2, SEA - 1.5, Math.random()), z]; break;
        case 'reefDeep': if (y < -12 && y > -120) return [x, mix(y + 6, SEA - 6, Math.random()), z]; break;
        case 'ocean': if (y < -70) return [x, Math.max(y + 20, -45), z]; break;
        case 'flowers': if (b[0] > .2 && y > wl + .5) return [x, y + .6 + Math.random() * 1.5, z]; break;
        case 'islands': case 'islandsAir': { const f = World.islands[Math.floor(Math.random() * World.islands.length)]; if (!f) break; const aa = Math.random() * TAU, dd = f.R * (h === 'islands' ? .6 : 1.3 + Math.random()); return [f.pos[0] + Math.cos(aa) * dd, f.pos[1] + (h === 'islands' ? f.R * .2 + 40 : -f.T * .4 + Math.random() * f.T), f.pos[2] + Math.sin(aa) * dd]; }
      }
    }
    return null;
  },
  initialPopulation() {
    const R = (a, b) => a + Math.random() * (b - a);
    // 出生點附近的六足馬群（驗收流程第 2 步）
    const herd = { id: 1, c: POI.herd.slice(), target: POI.herd.slice(), sp: 'hexsteed', t: 0 }; this.groups.push(herd);
    for (let i = 0; i < 5; i++) { const x = POI.herd[0] + R(-14, 14), z = POI.herd[2] + R(-14, 14); this.spawn('hexsteed', [x, heightAt(x, z), z], { group: herd }); }
    // 開場視點正前方：一群發光角鹿、幾隻浮空水母與飛蛾，第一眼就看得到生物
    { const o = OPENING, f = [Math.sin(-o.yaw), 0, -Math.cos(-o.yaw)], rt = [-f[2], 0, f[0]], at = (d, side = 0) => [o.p[0] + f[0] * d + rt[0] * side, 0, o.p[2] + f[2] * d + rt[2] * side];
      const camY = heightAt(o.p[0], o.p[2]) + o.p[1];
      const c = at(46, -14), g = { id: 2, c: c.slice(), target: c.slice(), sp: 'neravi', t: 40 }; this.groups.push(g);
      for (let i = 0; i < 6; i++) { const x = c[0] + R(-9, 9), z = c[2] + R(-9, 9); this.spawn('neravi', [x, heightAt(x, z), z], { group: g }); }
      for (let i = 0; i < 6; i++) { const q = at(R(22, 75), R(-28, 28)); q[1] = Math.max(heightAt(q[0], q[2]) + 4, camY + R(-7, 9)); this.spawn('nemeth', q); }
      for (let i = 0; i < 8; i++) { const q = at(R(10, 35), R(-10, 10)); q[1] = heightAt(q[0], q[2]) + R(.8, 2.5); this.spawn('glowmoth', q); } }
    // 峽谷觀景點附近停棲的翼龍座騎（驗收流程第 5 步）
    const cv = POI.canyonView; for (let i = 0; i < 3; i++) { const x = cv[0] + R(-25, 25), z = cv[2] + R(-10, 20); this.spawn('vaerun', [x, heightAt(x, z) + 1, z], { perched: true, home: [x, 0, z] }); }
    // 全域巨獸
    for (let i = 0; i < 3; i++) { const C = POI.islandCenter; this.spawn('veltharon', [C[0] + R(-900, 900), R(800, 1300), C[2] + R(-900, 900)], { global: true, home: C.slice() }); }
    for (let i = 0; i < 3; i++) { const p = this.habitatPoint('ocean', [-2500 - i * 300, 0, -300 + i * 500], 0, 500) || [-2900, -45, 200 + i * 400]; this.spawn('veilkhar', p, { global: true }); }
    for (let i = 0; i < 2; i++) this.spawn('nimbora', [POI.islandCenter[0] + (i ? 900 : -900), 420, POI.islandCenter[2] + (i ? 300 : -400)], { global: true });
  },
  // 每秒：維持族群數量、回收遠方個體
  population() {
    const cam = Cam.pos, night = Sky.night;
    for (let i = this.ents.length - 1; i >= 0; i--) { const e = this.ents[i]; if (e.dead || (!e.global && e.ai && e !== Player.mount && dist3(e.pos, cam) > 1900 + e.sp.size * 6)) this.ents.splice(i, 1); }
    for (const sp of SPECIES_LIST) {
      const P = sp.pop; if (!P || !P.n || P.global) continue;
      let want = Math.round(P.n * Q.fauna * (sp.id === 'nemeth' || sp.id === 'glassdrifter' ? .6 + night * .8 : sp.id === 'pollinator' ? 1 - night * .7 : sp.noct ? .2 + Sky.glow : 1));
      const have = this.ents.filter(e => e.sp === sp && dist3(e.pos, cam) < 1500).length;
      if (have >= want) continue;
      // 生成位置：多數在相機前方視野內（讓世界看起來熱鬧），其餘散在四周；都離相機至少一段距離，避免憑空冒出
      const near = P.habitat === 'flowers' ? [20, 70] : P.habitat === 'reef' || P.habitat === 'beach' || P.habitat === 'shore' ? [40, 450] : [90, 750];
      const ahead = P.habitat !== 'flowers' && P.habitat !== 'islands' && P.habitat !== 'islandsAir' && Math.random() < .65;
      const fwd = norm([Cam.f[0], 0, Cam.f[2]]), ctr = ahead ? add(cam, scl(fwd, (near[0] + near[1]) * .5)) : cam;
      let p = this.habitatPoint(P.habitat, ctr, ahead ? 0 : near[0], ahead ? (near[1] - near[0]) * .5 : near[1]);
      if (p && dist3(p, cam) < near[0] * .8) p = null;
      if (!p) continue;
      const g = P.group > 1 ? { id: Math.random(), c: p.slice(), target: p.slice(), sp: sp.id, t: 0 } : null; if (g) this.groups.push(g);
      const n = Math.min(P.group, want - have);
      for (let k = 0; k < n; k++) {
        const q = [p[0] + (Math.random() - .5) * 8 * Math.sqrt(sp.size), p[1], p[2] + (Math.random() - .5) * 8 * Math.sqrt(sp.size)];
        if (sp.loco === 'walk') q[1] = heightAt(q[0], q[2]);
        this.spawn(sp, q, { group: g, perched: sp.loco === 'fly' && Math.random() < .3 });
      }
    }
    this.groups = this.groups.filter(g => this.ents.some(e => e.group === g));
  },
  threatsNear(e, r) {
    let best = null, bd = r;
    for (const o of this.ents) { if (o === e || o.dead) continue; const a = o.sp.ai; if (!(a === 'predator' || a === 'apex') || o.sp === e.sp) continue; const d = dist3(o.pos, e.pos); if (d < bd) { bd = d; best = o.pos; } }
    const pp = Player.focusPos(), pd = dist3(pp, e.pos), fast = Player.speed() > 6;
    if (pd < r * (fast ? .8 : .35) && Player.controlled() !== e && Player.mount !== e) { if (pd < bd) { bd = pd; best = pp; } }
    return best ? { p: best, d: bd } : null;
  },
  // ── AI（玩家控制的個體跳過） ──
  think(e, dt) {
    const sp = e.sp, I = e.in, mv = sp.mv, s = e.scale, night = Sky.night, rain = Sky.wCur.rain;
    e.stT -= dt; e.cool = Math.max(0, e.cool - dt);
    const goTo = (p, speed) => { if (!p) { I.speed = 0; e.stT = Math.min(e.stT, 0); return 0; } const d = sub(p, e.pos); const l = len(d); I.dir = l > .01 ? scl(d, 1 / l) : [0, 0, 0]; I.speed = speed; return l; };
    switch (sp.ai) {
      case 'herd': {
        const g = e.group, th = this.threatsNear(e, 70 * Math.sqrt(s));
        if (g) { g.t -= dt; if (g.t < 0) { g.t = 40 + Math.random() * 60; const p = this.habitatPoint(sp.pop.habitat, g.c, 40, 160) || g.c; g.target = p; } damp3(g.c, g.target, .02, dt); }
        if (th && th.d < 50 * Math.sqrt(s)) { e.state = 'flee'; e.stT = 6; if (g) { g.target = add(g.c, scl(norm(sub(g.c, th.p)), 120)); } }
        else if (th && e.state !== 'flee') { e.state = 'alert'; e.stT = 2; }
        e.alert = damp(e.alert, e.state === 'alert' || e.state === 'flee' ? 1 : 0, 3, dt);
        e.headDown = damp(e.headDown, e.state === 'graze' || e.state === 'drink' ? 1 : 0, 2, dt);
        e.crouch = damp(e.crouch, e.state === 'rest' ? 1 : 0, 1, dt);
        if (e.stT <= 0) {
          const r = Math.random();
          if (night > .6 || rain > .6) { e.state = r < .8 ? 'rest' : 'graze'; e.stT = 10 + r * 20; }
          else if (r < .4) { e.state = 'graze'; e.stT = 4 + Math.random() * 8; }
          else if (r < .5) { const w = this.findWater(e.pos, 120); if (w) { e.state = 'drink'; e.goal = w; e.stT = 30; } else { e.state = 'walk'; e.stT = 8; } }
          else { e.state = 'walk'; e.stT = 6 + Math.random() * 8; const c = g ? g.c : e.home; e.goal = [c[0] + (Math.random() - .5) * 30 * s, 0, c[2] + (Math.random() - .5) * 30 * s]; }
        }
        if (e.state === 'flee' && th) { const away = norm(sub(e.pos, th.p)); I.dir = [away[0], 0, away[2]]; I.speed = mv.run * s * 1.1; }
        else if (e.state === 'walk') { if (goTo(e.goal, mv.walk * s * (g && dist3(e.pos, g.c) > 40 ? 2 : 1)) < 2) e.stT = 0; }
        else if (e.state === 'drink') { const d = goTo(e.goal, mv.walk * s); if (d < 3 * s) { I.speed = 0; e.state = 'graze'; e.headDown = 1; e.stT = 8; } }
        else I.speed = 0;
        // 群體間距
        if (g) for (const o of this.ents) if (o !== e && o.group === g) { const d = sub(e.pos, o.pos), l = len(d); if (l < 3 * s && l > .01 && I.speed > 0) I.dir = norm(add(I.dir, scl(d, .5 / l))); }
        break;
      }
      case 'predator': {
        e.alert = damp(e.alert, e.state === 'stalk' || e.state === 'chase' ? 1 : 0, 2, dt); e.crouch = damp(e.crouch, e.state === 'rest' || e.state === 'feed' ? 1 : e.state === 'stalk' ? .4 : 0, 1.5, dt);
        e.headDown = damp(e.headDown, e.state === 'feed' ? 1 : 0, 2, dt);
        if (e.state === 'chase' && e.prey && !e.prey.dead) {
          const d = goTo(e.prey.pos, mv.sprint * s); e.prey.alert = 1;
          if (d < 2.5 * s) { e.prey.dead = true; this.killed++; e.state = 'feed'; e.stT = 18; e.cool = 90 + Math.random() * 60; e.hunger = 0; I.speed = 0; }
          else if (e.stT <= 0) { e.state = 'rest'; e.stT = 15; e.cool = 40; }
          break;
        }
        if (e.state === 'stalk' && e.prey && !e.prey.dead) { const d = goTo(e.prey.pos, mv.walk * s * .8); if (d < 35 * s) { e.state = 'chase'; e.stT = 10; } if (e.stT <= 0) { e.state = 'patrol'; e.stT = 10; } break; }
        if (e.stT <= 0) {
          e.hunger = Math.min(1, e.hunger + .08);
          let prey = null;
          if (e.cool <= 0 && e.hunger > .4 && (night > .3 || Math.random() < .5)) { let bd = 140 * s; for (const o of this.ents) if (!o.dead && o.sp.ai === 'herd' && o.sp.id !== 'hexsteed' && o.ai && o !== Player.mount) { const d = dist3(o.pos, e.pos); if (d < bd) { bd = d; prey = o; } } }
          if (prey) { e.prey = prey; e.state = 'stalk'; e.stT = 25; }
          else if (Math.random() < .35) { e.state = 'rest'; e.stT = 10 + Math.random() * 15; I.speed = 0; }
          else { e.state = 'patrol'; e.stT = 10 + Math.random() * 10; e.goal = this.habitatPoint('forest', e.home, 20, 200) || e.home; }
        }
        if (e.state === 'patrol') { if (goTo(e.goal, mv.walk * s * 1.3) < 3) e.stT = 0; } else if (e.state === 'rest' || e.state === 'feed') I.speed = 0;
        break;
      }
      case 'critter': case 'amphib': {
        const th = this.threatsNear(e, 9 * s + 3);
        if (th) { const away = norm(sub(e.pos, th.p)); I.dir = sp.id === 'crab' ? norm([-away[2] + away[0], 0, away[0] + away[2]]) : [away[0], 0, away[2]]; I.speed = mv.run * s; e.stT = 1.5; break; }
        if (e.stT <= 0) { e.stT = 2 + Math.random() * 5; if (Math.random() < .45) { e.goal = null; I.speed = 0; } else { e.goal = (sp.ai === 'amphib' && Math.random() < .5 ? this.findWater(e.pos, 30) : null) || [e.home[0] + (Math.random() - .5) * 24, 0, e.home[2] + (Math.random() - .5) * 24]; } }
        if (e.goal) { if (goTo(e.goal, mv.walk * s) < 1) e.goal = null; } else I.speed = 0;
        break;
      }
      case 'flyer': {
        if (e.perched) { I.speed = 0; I.land = true; if (e.stT <= 0 && night < .6 && rain < .5) { I.land = false; I.speed = mv.cruise; I.up = 1; e.state = 'soar'; e.stT = 20 + Math.random() * 40; e.center = add(e.pos, [(Math.random() - .5) * 300, 60 + Math.random() * 120, (Math.random() - .5) * 300]); } else if (e.stT <= 0) e.stT = 20; break; }
        I.up = 0; I.land = false;
        if (!e.center) e.center = add(e.pos, [0, 40, 0]);
        if (e.state === 'land') { const d = goTo(e.goal, mv.cruise * .65); if (d < 30) { I.land = true; I.speed = mv.min * .7; } if (e.stT <= 0) e.state = 'soar'; break; }
        if (e.stT <= 0) {
          if (Math.random() < .4 || night > .6) { const f = World.islands[Math.floor(Math.random() * World.islands.length)]; const [gh] = World.groundBelow(f.pos[0], f.pos[1] + f.R, f.pos[2], f.T); e.goal = [f.pos[0], gh + 2, f.pos[2]]; e.state = 'land'; e.stT = 60; e.home = e.goal; }
          else { e.state = 'soar'; e.stT = 20 + Math.random() * 30; e.center = add(e.center, [(Math.random() - .5) * 400, (Math.random() - .5) * 60, (Math.random() - .5) * 400]); e.center[1] = clamp(e.center[1], heightAt(e.center[0], e.center[2]) + 60, 1300); }
        }
        // 盤旋：繞中心的圓
        const a = Frame.t * mv.cruise / 90 * (e.seed > .5 ? 1 : -1) + e.seed * 9, rr = 70 + e.seed * 60;
        goTo([e.center[0] + Math.cos(a) * rr, e.center[1] + Math.sin(a * .7) * 15, e.center[2] + Math.sin(a) * rr], mv.cruise);
        break;
      }
      case 'apex': {
        if (!e.center) e.center = e.home.slice();
        if (e.state === 'dive') { const d = goTo(e.goal, mv.max); I.boost = true; if (e.pos[1] < SEA + 18 || d < 25) { e.state = 'climb'; e.stT = 20; Effects.splash([e.pos[0], SEA, e.pos[2]], 20); for (const S of this.swarms) if (dist3(S.c, e.pos) < 120) S.scare = 6; } break; }
        if (e.state === 'climb') { I.boost = false; goTo([e.pos[0] + Math.sin(e.yaw) * 200, 900, e.pos[2] + Math.cos(e.yaw) * 200], mv.cruise); if (e.pos[1] > 700 || e.stT <= 0) { e.state = 'soar'; e.stT = 60 + Math.random() * 120; } break; }
        if (e.stT <= 0 && e.cool <= 0) {
          // 狩獵：俯衝到海面魚群
          const sch = this.swarms.filter(S => S.kind === 0 && S.c[1] > -25); const tgt = sch.length ? sch[Math.floor(Math.random() * sch.length)].c : [coastX(0) - 600, SEA, (Math.random() - .5) * 2000];
          e.goal = [tgt[0], SEA + 4, tgt[2]]; e.state = 'dive'; e.cool = 150 + Math.random() * 120; e.stT = 60;
        } else if (e.stT <= 0) e.stT = 30;
        const a = Frame.t * mv.cruise / 600 * (e.seed > .5 ? 1 : -1) + e.seed * 9, rr = 500 + e.seed * 400;
        goTo([e.center[0] + Math.cos(a) * rr, 950 + Math.sin(a * .5) * 200 + e.seed * 200, e.center[2] + Math.sin(a) * rr], mv.cruise);
        break;
      }
      case 'whale': {
        // 換氣：每隔一段時間浮上海面，偶爾躍出水面
        if (e.state === 'surface') { e.surface = true; goTo([e.pos[0] + Math.sin(e.yaw) * 200, SEA, e.pos[2] + Math.cos(e.yaw) * 200], mv.cruise * .8); if (e.pos[1] > SEA - e.sp.size * e.scale * .15) { if (!e.spouted) { Effects.spout(add(e.pos, scl(fwdOf(e.yaw), e.sp.size * e.scale * .3))); e.spouted = true; } if (Math.random() < dt * .02 && !e.breach) { e.breach = true; e.vy = 22; Effects.splash(e.pos, 30); } } if (e.stT <= 0) { e.state = 'cruise'; e.surface = false; e.spouted = false; e.stT = 90 + Math.random() * 90; } break; }
        if (e.stT <= 0) { e.state = 'surface'; e.stT = 25; break; }
        if (!e.goal || dist3(e.goal, e.pos) < 150) { const p = this.habitatPoint('ocean', e.pos, 400, 1200) || [-2200, -40, 0]; e.goal = [p[0], -30 - Math.random() * 40, p[2]]; }
        goTo(e.goal, mv.cruise);
        break;
      }
      case 'skywhale': {
        const C = POI.islandCenter, a = Frame.t * mv.cruise / 1400 * (e.seed > .5 ? 1 : -1) + e.seed * 9, rr = 1100 + e.seed * 500;
        goTo([C[0] + Math.cos(a) * rr, 330 + Math.sin(a * .7) * 140 + e.seed * 200, C[2] + Math.sin(a) * rr], mv.cruise);
        break;
      }
      case 'school': {
        const g = e.group; if (g) { g.t -= dt; if (g.t < 0) { g.t = 30 + Math.random() * 30; g.target = this.habitatPoint('reefDeep', g.c, 60, 300) || g.c; } damp3(g.c, g.target, .03, dt); }
        const c = g ? g.c : e.home, a = Frame.t * .05 + e.seed * 6;
        goTo([c[0] + Math.cos(a) * 25, c[1] + Math.sin(a * 1.3) * 4, c[2] + Math.sin(a) * 25], mv.cruise);
        break;
      }
      case 'fish': { if (e.stT <= 0 || !e.goal) { e.stT = 3 + Math.random() * 4; e.goal = this.habitatPoint('reef', e.pos, 2, 20) || e.pos; } goTo(e.goal, mv.cruise); break; }
      case 'drifter': { if (e.stT <= 0) { e.stT = 4 + Math.random() * 8; const a = Math.random() * TAU; I.dir = [Math.cos(a), (Math.random() - .5) * .6, Math.sin(a)]; I.speed = Math.random() < .5 ? mv.cruise : 0; if (dist3(e.pos, e.home) > 80) I.dir = norm(sub(e.home, e.pos)); } I.up = 0; break; }
      case 'insect': {
        const asleep = sp.noct ? Sky.glow < .45 : night > .7;   // 夜行昆蟲（飛蛾）白天停棲、暮光後才飛
        if (asleep || rain > .5) { I.speed = 0; I.up = -1; e.perched = true; break; } e.perched = false;
        if (e.stT <= 0 || !e.goal) { e.stT = 1 + Math.random() * 3; e.goal = [e.home[0] + (Math.random() - .5) * 8, heightAt(e.home[0], e.home[2]) + .4 + Math.random() * 1.6, e.home[2] + (Math.random() - .5) * 8]; }
        const d = goTo(e.goal, mv.cruise); I.up = 0; if (d < .3) I.speed = 0;
        break;
      }
    }
  },
  findWater(p, r) { for (let k = 0; k < 16; k++) { const a = k / 16 * TAU, x = p[0] + Math.cos(a) * r, z = p[2] + Math.sin(a) * r; const w = waterLevelAt(x, z), h = heightAt(x, z); if (w > h + .2) return [x, h, z]; } return null; },
  update(dt) {
    this.popT -= dt; if (this.popT <= 0) { this.popT = 1; this.population(); }
    const cam = Cam.pos;
    for (const e of this.ents) {
      if (e.dead) continue;
      const d = dist3(e.pos, cam);
      // 遠方個體降低 AI 更新頻率
      e.aiAcc = (e.aiAcc || 0) + dt;
      const aiDt = d < 300 ? 0 : d < 1000 ? .25 : .6;
      if (e.ai && e.aiAcc >= aiDt) { this.think(e, e.aiAcc); e.aiAcc = 0; }
      if (!e.ai || d < 2500 || e.global) LOCO[e.sp.loco].move(e, e.sp, dt);
    }
    this.updateSwarms(dt);
  },
  /* ── 群體：魚群、暮光飛鳥群 ── */
  initSwarms() {
    // 群體個體：魚（側扁身體、背鰭、腹鰭、叉形尾鰭、側線發光）與飛鳥（流線身體、後掠翼、兩條尾帶）。aux.z＝沿身體由頭 0 到尾 1，給頂點著色器做擺動
    const fishG = new Geo(); { const g = fishG;
      g.lathe([[.0, -.5], [.1, -.44], [.2, -.3], [.24, -.08], [.23, .12], [.17, .28], [.09, .4], [.05, .46], [0, .5]], 12, { rmod: (t, a) => .55 + .45 * Math.abs(Math.sin(a)), col: () => [1, 1, 1, 1], aux: (t, a) => [9, Math.abs(Math.cos(a)) > .93 && t > .15 && t < .85 ? .9 : 0, 1 - t, 0] });
      g.xform(0, [0, 0, 0], qAxis([1, 0, 0], Math.PI / 2));
      for (const up of [-1, 1]) g.sheet(3, 2, (u, v) => ({ p: [0, up * (.04 + u * .3) * (1 - v * .3), -.47 - u * .28 - v * .12 + u * u * .05], col: [1, 1, 1, 1], aux: [11, .3 + u * .5, 1, v] }));
      g.sheet(4, 2, (u, v) => ({ p: [0, .2 + v * .17 * Math.sin(Math.PI * u), .2 - u * .5], col: [1, 1, 1, 1], aux: [11, .4 * v, .3 + u * .5, v] }));
      for (const sd of [-1, 1]) g.sheet(2, 1, (u, v) => ({ p: [sd * (.08 + u * .16), -.06 - u * .04, .12 - u * .12 - v * .08], col: [1, 1, 1, 1], aux: [11, .2, .35, v] }));
      g.normals(); }
    const birdG = new Geo(); { const g = birdG;
      g.lathe([[0, -.35], [.05, -.28], [.075, -.12], [.085, .08], [.07, .22], [.04, .34], [0, .44]], 8, { col: () => [1, 1, 1, 1], aux: (t) => [9, t > .3 && t < .7 ? .4 : 0, 0, 0] });
      g.xform(0, [0, 0, 0], qAxis([1, 0, 0], Math.PI / 2));
      for (const sd of [-1, 1]) g.sheet(6, 3, (u, v) => ({ p: [sd * (.05 + u * .8), Math.sin(u * 2.2) * .05 - u * u * .03, .14 - v * .34 * (1 - u * .55) - u * u * .3 + Math.sin(v * Math.PI) * .02], col: [1, 1, 1, 1], aux: [11, .35 + .5 * Math.pow(u, 3) * v, u, v] }));
      for (const sd of [-1, 1]) g.sheet(2, 4, (u, v) => ({ p: [sd * (.01 + v * .08) + (u - .5) * .04, -.01, -.32 - v * .42], col: [1, 1, 1, 1], aux: [11, .6 + .4 * v, u, v] }));
      g.normals(); }
    this.fishMesh = fishG.upload(); this.birdMesh = birdG.upload();
    const mk = (kind, c, n, rad, cols) => {
      const d = new Float32Array(n * 8);
      for (let i = 0; i < n; i++) { const a = Math.random() * TAU, r = Math.cbrt(Math.random()), el = (Math.random() - .5) * (kind === 0 ? .6 : .9); d.set([Math.cos(a) * r, el * r, Math.sin(a) * r, Math.random(), (kind === 0 ? .25 : .7) * (.7 + Math.random() * .6), Math.random(), .6 + Math.random() * .8, Math.random()], i * 8); }
      const S = { kind, c: c.slice(), v: [1, 0, 0], tgt: c.slice(), n, rad, buf: GFX.vbuf(d), cols, scare: 0, hidden: 1e6, threat: [0, -9999, 0, 0] }; this.swarms.push(S); return S;
    };
    const nf = Math.round(160 * Q.fish), nb = Math.round(70 * Q.fauna);
    const fishCols = [[[.1, .45, .9, 1], [1, .75, .2, .6]], [[.95, .4, .15, 1], [.9, .9, .85, .4]], [[.35, .2, .7, 1], [.2, .9, 1, 1]], [[.85, .8, .2, 1], [.15, .2, .6, .3]], [[.6, .7, .8, .3], [.3, .5, .9, .8]]];
    for (let i = 0; i < 20; i++) { const p = this.habitatPoint('reef', POI.reef, 0, 1100) || [POI.reef[0], -8, POI.reef[2]]; mk(0, p, nf, 6 + Math.random() * 8, fishCols[i % fishCols.length]); }
    for (let i = 0; i < 9; i++) { const p = this.habitatPoint('reefDeep', [-2000, 0, 300], 0, 1400) || [-2000, -20, 300]; mk(0, p, nf * 2, 14, fishCols[4]); }
    // 鳥群：浮空島周圍、森林上空、草原、海岸，各有不同配色
    const birdCols = [[[.4, .3, .5, .3], [1, .55, .2, .5]], [[.15, .35, .5, .3], [.2, .9, 1, .6]], [[.5, .15, .35, .3], [1, .4, .8, .6]], [[.3, .4, .2, .3], [1, .85, .3, .5]]];
    const birdAt = [[POI.islandCenter, 500, 1400, 6], [POI.spawn, 120, 900, 4], [POI.herd, 110, 700, 2], [POI.grass, 260, 1200, 3], [POI.coast, 60, 900, 3], [POI.greatTree, 160, 600, 2], [POI.lake, 90, 600, 2]];
    let bi = 0; for (const [C, y0, R0, n] of birdAt) for (let i = 0; i < n; i++, bi++) { const x = C[0] + (Math.random() - .5) * R0, z = C[2] + (Math.random() - .5) * R0; const p = [x, Math.max(heightAt(x, z), SEA) + y0 * (.6 + Math.random() * .7), z]; mk(1, p, nb, 18, birdCols[bi % birdCols.length]); }
  },
  updateSwarms(dt) {
    const pp = Player.focusPos();
    for (const S of this.swarms) {
      // 威脅：最近的掠食者、巨獸或玩家
      let th = null, bd = S.rad * 4;
      for (const e of this.ents) { if (e.dead) continue; const a = e.sp.ai; if (!(a === 'predator' || a === 'apex' || a === 'whale' || a === 'school' || e === Player.controlled())) continue; const d = dist3(e.pos, S.c) - e.sp.size * e.scale * .5; if (d < bd) { bd = d; th = e.pos; } }
      const dp = dist3(pp, S.c); if (dp < S.rad * 2.5 && dp < bd) { bd = dp; th = pp; }
      S.scare = Math.max(0, S.scare - dt);
      if (th) { S.threat = [th[0], th[1], th[2], S.rad * 1.6]; const away = norm(sub(S.c, th)); S.tgt = add(S.c, scl(away, 40)); S.scare = Math.max(S.scare, 2); } else S.threat = [0, -9999, 0, 0];
      if (dist3(S.c, S.tgt) < 6 || Math.random() < dt * .02) {
        const p = S.kind === 0 ? this.habitatPoint(S.c[1] < -12 ? 'reefDeep' : 'reef', S.c, 20, 120) : add(S.c, [(Math.random() - .5) * 300, (Math.random() - .5) * 60, (Math.random() - .5) * 300]);
        if (p) S.tgt = p;
      }
      if (S.kind === 1) S.tgt[1] = clamp(S.tgt[1], heightAt(S.tgt[0], S.tgt[2]) + 40, 1300);
      else { const gh = heightAt(S.tgt[0], S.tgt[2]); S.tgt[1] = clamp(S.tgt[1], gh + 2, SEA - 2); }
      const spd = (S.kind === 0 ? 2.2 : 12) * (S.scare > 0 ? 2.5 : 1);
      const d = sub(S.tgt, S.c), l = len(d); if (l > .1) { const v = scl(d, Math.min(spd, l) / l); damp3(S.v, v, 1.5, dt); }
      S.c = add(S.c, scl(S.v, dt));
      if (S.kind === 0) { const gh = heightAt(S.c[0], S.c[2]); S.c[1] = clamp(S.c[1], gh + 1.5, SEA - 1.2); }
    }
  },
  /* ── 繪製 ──
     prepare：每幀一次（在陰影與主場景之前），計算可見個體的姿勢、寫骨頭貼圖與實例資料；
     draw：主場景與陰影串接共用同一份資料。 */
  prepare(planes) {
    const cam = Cam.pos; this.rows = 0;
    for (const sp of SPECIES_LIST) { sp.list[0].length = 0; sp.list[1].length = 0; }
    const ctl = Player.controlled();
    const all = Player.human ? this.ents.concat([Player.human]) : this.ents;
    for (const e of all) {
      if (e.dead || e.hideModel) continue;
      const sp = e.sp, d = dist3(e.pos, cam), R = sp.size * e.scale, mine = e === ctl || e === Player.human || e === Player.mount;
      if (d > sp.lod.cull * (.6 + qLevel * .25) && !mine) continue;
      // 也保留視野外但可能投影進畫面的近距大型個體
      if (!mine && !sphereVisible(planes, e.pos[0], e.pos[1], e.pos[2], R * 1.2 + 2) && d > R * 3 + 30) continue;
      if (this.rows >= BONE_ROWS) break;
      // 遠方降低動畫頻率；玩家控制的個體已在 Player 內先算好姿勢
      e.animT += Frame.dt;
      if (e.posedFrame !== Frame.n) {
        const every = mine || d < 80 * Math.max(1, sp.size / 4) ? 0 : d < 400 ? Frame.dt * 2 : Frame.dt * 4;
        if (e.animT >= every || !e.posed) { LOCO[sp.loco].anim(e, sp, e.animT || Frame.dt); e.animT = 0; e.posed = true; }
      }
      e.pose.write(this.bones, this.rows * MAXB * 12, e.scale);
      const lod = d > sp.lod.d1 && !mine ? 1 : 0;
      if (sp.list[lod].length < 128 * 8) sp.list[lod].push(this.rows, e.hue, e.seed, e.seed * 6.28, e.pulse || 0, 0, e.alert || 0, 0);
      e.row = this.rows; this.rows++;
    }
    if (this.rows) GFX.writeTex(this.bonesTex, this.bones.subarray(0, this.rows * MAXB * 12), 0, 0, MAXB * 3, this.rows);
    for (const sp of SPECIES_LIST) for (let lod = 0; lod < 2; lod++) { const L = sp.list[lod]; if (!L.length) continue; sp.instData.set(L, lod * 128 * 8); GFX.write(sp.inst, sp.instData.subarray(lod * 128 * 8, lod * 128 * 8 + L.length), lod * 128 * 32); }
  },
  draw(shadowK) {
    for (const sp of SPECIES_LIST) for (let lod = 0; lod < 2; lod++) {
      const L = sp.list[lod]; if (!L.length) continue;
      if (shadowK !== undefined && (shadowK > 1 || sp.size < .5 || (lod && sp.size < 10))) continue;
      GFX.draw(shadowK !== undefined ? PIPE.creatureSh : PIPE.creature, sp.mesh[lod], { buf: sp.inst, off: lod * 128 * 32 }, L.length / 8, sp.params);
    }
    if (shadowK !== undefined) return;
    const cam = Cam.pos;
    for (const S of this.swarms) {
      const d = dist3(S.c, cam); if (d > (S.kind === 0 ? 260 : 1600)) continue;
      if (!sphereVisible(Cam.planes, S.c[0], S.c[1], S.c[2], S.rad * 2.5)) continue;
      GFX.draw(PIPE.swarm, S.kind === 0 ? this.fishMesh : this.birdMesh, { buf: S.buf, off: 0 }, S.n, new Float32Array([S.c[0], S.c[1], S.c[2], 0, S.v[0], S.v[1], S.v[2], S.rad, ...S.threat, S.kind, S.hidden, 0, 0, ...S.cols[0], ...S.cols[1]]));
    }
  },
  // 準星選取：回傳最近被視線穿過的生物（或群體成員）
  pick(ro, rd, maxD) {
    let best = null, bt = maxD;
    for (const e of this.ents) {
      if (e.dead || e === Player.controlled()) continue;
      const R = Math.max(e.sp.rad * e.scale * 1.6, e.sp.size * e.scale * .35) + .3, oc = sub(e.pos, ro), t = dot(oc, rd);
      if (t < 0 || t > bt) continue; const dd = len(sub(oc, scl(rd, t)));
      if (dd < R) { bt = t; best = { e }; }
    }
    for (const S of this.swarms) {
      const oc = sub(S.c, ro), t = dot(oc, rd); if (t < 0 || t > bt) continue; const dd = len(sub(oc, scl(rd, t)));
      if (dd < S.rad * 1.2) { bt = t; best = { swarm: S, t }; }
    }
    return best;
  },
};
Hooks.late.push(ev => { if (ev === 'init') Fauna.init(); });
Hooks.update.push(dt => Fauna.update(dt));
Hooks.pipelines.push(P => { P('creature', 'creature', { cull: 'none' }); P('creatureSh', 'creatureShadow', { target: 'shadow' }); P('swarm', 'swarm', { cull: 'none' }); });
Hooks.opaque.push(() => Fauna.draw());
Hooks.shadow.push(k => Fauna.draw(k));
// 生物推開植物、夜間發光生物照亮周圍
Hooks.lights.push(() => {
  Fauna.prepare(Cam.planes);
  const cam = Cam.pos, near = [];
  for (const e of Fauna.ents) { const d = dist3(e.pos, cam); if (d < 120) near.push([d, e]); }
  if (Player.human) near.push([0, Player.human]);
  near.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < Math.min(8, near.length); i++) { const e = near[i][1]; if (e.sp.loco === 'walk' || e.sp.loco === 'hover') Lights.disturb(e.pos, Math.max(1.2, e.sp.size * e.scale * .45)); }
  const glowK = Math.max(Sky.glow, Player.underwater && Cam.pos[1] < -40 ? 1 : 0);
  if (glowK > .3) for (const [d, e] of near) { const P = e.sp.pal; if (P.gi > 1.3 && d < 90) Lights.add(add(e.pos, [0, e.sp.size * e.scale * .3, 0]), 6 + e.sp.size * e.scale * 2, P.pg, P.gi * glowK * .6); }
});
