/* ───────── controller：玩家 ─────────
   模式：human 人形探索（步行／奔跑／跳躍／蹲下／游泳與潛水）、ride 騎乘（地面或飛行座騎）、avatar 化身任意生物、
         free 自由攝影機、follow 自動跟隨選定生物、cine 電影式自動漫遊。
   玩家只把輸入翻譯成「意圖」寫進實體的 e.in，實際移動由與 AI 共用的移動控制器（Move.*）完成，
   所以化身後的速度、慣性、轉向、步態與 AI 控制時完全相同。
   視角：fp 第一人稱（依物種的頭部骨頭與網格自動算出眼睛位置）、tp 第三人稱追尾（移動方向跟著攝影機）、
         orbit 自由環繞（攝影機自由轉動，方向鍵直接操控生物的朝向）。 */
const Player = {
  mode: 'human', view: 'tp', human: null, mount: null, avatar: null, prev: null, underwater: false, lamp: false,
  holdT: 0, cine: { t: 0, i: 0 }, followE: null, lastPick: null, pickT: 0,
  init() {
    const sp = SPECIES.human;
    const x = POI.spawn[0], z = POI.spawn[2];
    this.human = Fauna.make(sp, [x, heightAt(x, z), z], { scale: 1 });
    Object.assign(this.human, { ai: false, vy: 0, seed: .3, hue: .5 });
    // 面向附近的六足馬群
    const d = sub(POI.herd, POI.spawn); this.human.yaw = Math.atan2(d[0], d[2]);
    Cam.yaw = this.human.yaw + Math.PI; Cam.pitch = -.08; Cam.distT = Cam.dist = 5.5;
    Input.onAction = (code, ev) => this.action(code, ev);
    const vp = location.hash.match(/vp=(\d)/);
    if (vp) this.goView(+vp[1] - 1);
    else {
      // 開場：自由攝影機，懸在林緣上方，望向浮空岩柱群與氣態巨行星（按 C 切回探索者）
      this.prev = 'human'; this.setMode('free');
      const o = OPENING; Cam.pos = [o.p[0], heightAt(o.p[0], o.p[2]) + o.p[1], o.p[2]]; Cam.yaw = o.yaw; Cam.pitch = o.pitch; Cam.speed = 22;
    }
    this.frameUpdate(0);
  },
  controlled() { return this.mode === 'human' ? this.human : this.mode === 'ride' ? this.mount : this.mode === 'avatar' ? this.avatar : null; },
  focusPos() { const e = this.controlled(); return e ? e.pos : Cam.pos; },
  speed() { const e = this.controlled(); return e ? len(e.vel) : len(Cam.vel); },
  species() { const e = this.controlled(); return e ? e.sp : null; },
  modeName() {
    const e = this.controlled();
    if (this.mode === 'free') return '自由攝影機'; if (this.mode === 'follow') return '自動跟隨'; if (this.mode === 'cine') return '電影漫遊';
    if (this.mode === 'human') return this.human.diving ? '潛水' : this.human.swimming ? '游泳' : this.human.crouch > .5 ? '蹲下' : '步行';
    if (this.mode === 'ride') return e.sp.loco === 'fly' ? (e.perched ? '飛行座騎（停棲）' : '飛行騎乘') : '地面騎乘';
    return { walk: e.swimming ? '化身・游泳' : '化身・步行', fly: e.perched ? '化身・停棲' : '化身・飛行', swim: '化身・游動', swimAir: '化身・空中游動', drift: '化身・漂浮', driftAir: '化身・漂浮', hover: '化身・懸停' }[e.sp.loco];
  },
  // ── 按鍵動作（按下瞬間） ──
  action(code) {
    if (!Frame.started || UI.panelOpen() && !['KeyB', 'KeyM', 'Escape'].includes(code)) return;
    switch (code) {
      case 'KeyE': this.toggleRide(); break;
      case 'KeyR': this.avatarAim(); break;
      case 'KeyV': this.cycleView(); break;
      case 'KeyC': this.toggleFree(); break;
      case 'KeyK': this.toggleCine(); break;
      case 'KeyF': this.lamp = !this.lamp; UI.toast(this.lamp ? '探照燈 開' : '探照燈 關'); break;
      case 'KeyN': Sky.setMode((Sky.mode + 1) % TIME_MODES.length); UI.toast('時間：' + TIME_MODES[Sky.mode].n); UI.sync(); break;
      case 'KeyH': UI.toggleClean(); break;
      case 'KeyB': UI.toggleCodex(); break;
      case 'KeyM': UI.toggleMap(); break;
      default: { const m = code.match(/^Digit([1-9])$/); if (m) this.goView(+m[1] - 1); }
    }
  },
  cycleView() {
    if (!this.controlled()) { UI.toast('自由攝影機沒有第一／第三人稱'); return; }
    this.view = this.view === 'tp' ? 'fp' : this.view === 'fp' ? 'orbit' : 'tp';
    UI.toast({ fp: '第一人稱', tp: '第三人稱追尾', orbit: '第三人稱自由環繞' }[this.view]);
    if (this.view === 'fp') { const e = this.controlled(); Cam.yaw = e.yaw + Math.PI; }
  },
  setMode(m) {
    // 進入自由攝影機等「不操控」模式時，被操控的生物暫時交回自主 AI；探索者則原地待命
    const was = this.controlled();
    if (was && was !== this.human && !['human', 'ride', 'avatar'].includes(m)) was.ai = true;
    this.mode = m;
    const now = this.controlled();
    if (now && now !== this.human) { now.ai = false; now.in.speed = 0; }
    if (this.human && this.mode !== 'human') { this.human.in.speed = 0; this.human.in.dir = [0, 0, 0]; }
    Cam.smoothPos = null; Cam.vel = [0, 0, 0];
  },
  toggleFree() {
    if (this.mode === 'free' || this.mode === 'follow' || this.mode === 'cine') { this.setMode(this.prev || 'human'); if (this.mode === 'ride' && !this.mount) this.setMode('human'); if (this.mode === 'avatar' && !this.avatar) this.setMode('human'); UI.toast('返回：' + this.modeName()); }
    else { this.prev = this.mode; this.setMode('free'); Cam.speed = 30; UI.toast('自由攝影機（再按 C 返回）'); }
  },
  toggleCine() {
    if (this.mode === 'cine') { this.toggleFree(); return; }
    if (this.mode !== 'free' && this.mode !== 'follow') this.prev = this.mode;
    this.setMode('cine'); this.cine = { t: 0, i: Math.floor(Math.random() * VIEWPOINTS.length) }; UI.toast('電影式漫遊（按 C 或 K 結束）');
  },
  follow(e) { if (this.mode !== 'free' && this.mode !== 'follow' && this.mode !== 'cine') this.prev = this.mode; this.setMode('follow'); this.followE = e; Cam.distT = e.sp.size * e.scale * 2.5 + 4; UI.toast('自動跟隨：' + e.sp.name + '（按 C 返回）'); },
  goView(i) {
    const v = VIEWPOINTS[i]; if (!v) return;
    if (this.mode !== 'free') { this.prev = this.mode === 'follow' || this.mode === 'cine' ? this.prev : this.mode; this.setMode('free'); }
    Cam.pos = v.p.slice(); Cam.pos[1] = Math.max(Cam.pos[1], heightAt(v.p[0], v.p[2]) + 2); Cam.yaw = v.yaw; Cam.pitch = v.pitch; Cam.vel = [0, 0, 0];
    if (Frame.started) UI.toast((i + 1) + '．' + v.n + '（按 C 返回角色）');
  },
  // ── 騎乘 ──
  toggleRide() {
    if (this.mode === 'ride') { this.dismount(); return; }
    if (this.mode === 'avatar') { UI.toast('化身狀態下無法騎乘，按 R（不瞄準生物）返回探索者'); return; }
    if (this.mode !== 'human') { UI.toast('請先回到探索者（按 C）'); return; }
    const h = this.human; let best = null, bd = 1e9;
    for (const e of Fauna.ents) {
      if (e.dead || !e.sp.ride) continue;
      const d = dist3(e.pos, h.pos) - e.sp.size * e.scale * .55;
      if (d < 3.5 && d < bd) { bd = d; best = e; }
    }
    if (!best) { const n = this.nearestRideable(); UI.toast(n ? '附近沒有可騎乘的生物（最近：' + n.e.sp.name + '，' + Math.round(n.d) + ' 公尺）' : '附近沒有可騎乘的生物'); return; }
    this.mount = best; best.ai = false; best.in.speed = 0; best.state = 'ridden';
    h.riding = true; h.swimming = h.diving = false; h.vel = [0, 0, 0];
    this.setMode('ride'); Cam.distT = best.sp.size * best.scale * 1.5 + 4;
    UI.toast('騎乘：' + best.sp.name + (best.sp.ride === 'air' ? '（Space 起飛、Ctrl 降落、E 離開）' : '（Shift 衝刺、E 離開）'));
  },
  nearestRideable() { let best = null, bd = 1e9; for (const e of Fauna.ents) if (!e.dead && e.sp.ride) { const d = dist3(e.pos, this.human.pos); if (d < bd) { bd = d; best = e; } } return best ? { e: best, d: bd } : null; },
  safeSpot(p, r) {
    // 在 p 附近找能站立的地點（不在深水、坡度不陡）
    for (let k = 0; k < 10; k++) {
      const a = k / 10 * TAU, x = p[0] + Math.cos(a) * r, z = p[2] + Math.sin(a) * r;
      const [gh] = World.groundBelow(x, p[1] + 4, z, 60); if (gh < -1e8) continue;
      if (Water.levelAt(x, z) - gh > 1.2) continue;
      if (World.sdf([x, gh + 1, z]) < .5) continue;
      return [x, gh, z];
    }
    return null;
  },
  dismount(force) {
    const m = this.mount, h = this.human; if (!m) return;
    const air = m.sp.loco === 'fly';
    if (!force && air && !m.perched) { const [gh] = World.groundBelow(m.pos[0], m.pos[1], m.pos[2], 50); if (m.pos[1] - gh > 4) { UI.toast('請先降落（按住 Ctrl 減速貼近地面）'); return; } }
    let spot = this.safeSpot(m.pos, m.sp.rad * m.scale + 1.2) || this.safeSpot(m.pos, m.sp.size * m.scale * .6 + 2);
    if (!spot && !force) { UI.toast('這裡無法安全下座騎'); return; }
    if (!spot) { const [gh] = World.groundBelow(m.pos[0], m.pos[1], m.pos[2], 4000); spot = [m.pos[0], Math.max(gh, Water.levelAt(m.pos[0], m.pos[2]) - 1), m.pos[2]]; }
    h.riding = false; h.rideQ = null; h.pos = spot; h.vy = 0; h.vel = [0, 0, 0]; h.yaw = m.yaw;
    m.ai = true; m.state = 'idle'; m.stT = 3; if (m.sp.loco === 'fly' && !m.perched) m.state = 'soar';
    this.mount = null; this.setMode('human'); Cam.distT = 5.5;
    if (!force) UI.toast('離開座騎');
  },
  // ── 化身 ──
  avatarAim() {
    const hit = Fauna.pick(Cam.pos, Cam.f, 2500);
    if (!hit) { if (this.mode === 'avatar') this.exitAvatar(); else UI.toast('準星沒有對準任何生物'); return; }
    let e = hit.e;
    if (hit.swarm) e = this.fromSwarm(hit.swarm, add(Cam.pos, scl(Cam.f, hit.t)));
    if (e === this.human) { if (this.mode === 'avatar') this.exitAvatar(); return; }
    this.enterAvatar(e);
  },
  fromSwarm(S, p) {
    const sp = SPECIES[S.kind === 0 ? 'reeffish' : 'rilak'];
    const e = Fauna.spawn(sp, S.c.slice(), { scale: S.kind === 0 ? .9 : 1 });
    e.fromSwarm = S; S.hidden = 0; e.yaw = Math.atan2(S.v[0], S.v[2]); e.spd = sp.mv.cruise; e.home = S.c.slice();
    return e;
  },
  enterAvatar(e) {
    if (this.mode === 'ride') { if (e === this.mount) { this.mount = null; this.human.riding = false; this.dropHuman(e.pos); } else this.dismount(true); }
    if (this.avatar && this.avatar !== e) this.releaseAvatar();
    this.avatar = e; this.prev = null; this.setMode('avatar');
    e.ai = false; e.state = 'player'; e.in = { dir: fwdOf(e.yaw), speed: 0, up: 0 };
    const s = e.sp.size * e.scale; Cam.distT = s * (e.sp.loco === 'swim' ? .9 : 1.6) + 3; Cam.dist = Cam.distT;
    Cam.yaw = e.yaw + Math.PI;
    UI.toast('化身：' + e.sp.name + '（再按 R 不瞄準生物即可返回）');
  },
  dropHuman(p) { const s = this.safeSpot(p, 3) || this.safeSpot(p, 12); const h = this.human; if (s) h.pos = s; else { const [gh] = World.groundBelow(p[0], p[1], p[2], 4000); h.pos = [p[0], gh, p[2]]; } h.vy = 0; h.vel = [0, 0, 0]; h.riding = false; h.rideQ = null; },
  releaseAvatar() {
    const e = this.avatar; if (!e) return;
    if (e.fromSwarm) { e.fromSwarm.hidden = 1e6; Fauna.remove(e); }
    else { e.ai = true; e.state = 'idle'; e.stT = 2; e.in = { dir: [0, 0, 0], speed: 0, up: 0 }; e.home = e.pos.slice(); if (e.group) e.group.c = e.pos.slice(), e.group.target = e.pos.slice(); }
    this.avatar = null;
  },
  exitAvatar() {
    const e = this.avatar; if (!e) return;
    // 探索者出現在化身附近能站立的地點；找不到（例如在海上或高空）就回到原本的位置
    const sp = this.safeSpot([e.pos[0], Math.max(e.pos[1], heightAt(e.pos[0], e.pos[2])), e.pos[2]], e.sp.rad * e.scale + 2);
    const near = sp && Math.abs(sp[1] - e.pos[1]) < 40;
    if (near) { this.human.pos = sp; this.human.vy = 0; }
    this.releaseAvatar(); this.setMode('human'); Cam.distT = 5.5;
    UI.toast(near ? '返回探索者' : '返回探索者原本的位置');
  },
  // 圖鑑：化身／尋找某物種
  nearestOf(sp) { let best = null, bd = 1e12; for (const e of Fauna.ents) if (!e.dead && e.sp === sp && e !== this.avatar) { const d = dist3(e.pos, Cam.pos); if (d < bd) { bd = d; best = e; } } return best; },
  ensureNear(sp) {
    let e = this.nearestOf(sp);
    if (sp.swarm) { let bS = null, bd = 1e12; for (const S of Fauna.swarms) if ((S.kind === 0) === (sp.swarm === 'fish')) { const d = dist3(S.c, Cam.pos); if (d < bd) { bd = d; bS = S; } } if (bS) return { swarm: bS }; }
    if (!e || (dist3(e.pos, Cam.pos) > 1500 && !(sp.pop && sp.pop.global))) {
      const hab = sp.pop && sp.pop.habitat;
      const p = hab && Fauna.habitatPoint(hab, Cam.pos, 30, 900) || (hab && Fauna.habitatPoint(hab, POI[{ reef: 'reef', reefDeep: 'reef', beach: 'coast', shore: 'lake', ocean: 'reef', islands: 'islandCenter', islandsAir: 'islandCenter', flowers: 'spawn', forest: 'spawn', forestEdge: 'herd', meadow: 'grass' }[hab]] || POI.spawn, 0, 1200));
      if (p) { if (sp.loco === 'walk') p[1] = heightAt(p[0], p[2]); e = Fauna.spawn(sp, p, { perched: sp.loco === 'fly' }); }
    }
    return e ? { e } : null;
  },
  avatarSpecies(sp) {
    const r = this.ensureNear(sp); if (!r) { UI.toast('找不到' + sp.name); return; }
    const e = r.swarm ? this.fromSwarm(r.swarm) : r.e; this.enterAvatar(e);
  },
  findSpecies(sp, followIt) {
    const r = this.ensureNear(sp); if (!r) { UI.toast('找不到' + sp.name); return; }
    if (r.swarm) { const S = r.swarm; this.prev = this.prev || this.mode; this.setMode('free'); Cam.pos = add(S.c, [0, 2, S.rad * 3 + 6]); Cam.yaw = 0; Cam.pitch = -.15; UI.toast(sp.name + '群（自由攝影機）'); return; }
    const e = r.e;
    if (followIt) { this.follow(e); return; }
    if (this.mode !== 'free') { this.prev = this.mode; this.setMode('free'); }
    const s = e.sp.size * e.scale; const back = fwdOf(e.yaw + Math.PI); Cam.pos = add(e.pos, add(scl(back, s * 2 + 6), [0, s * .6 + 2, 0])); Cam.pos[1] = Math.max(Cam.pos[1], heightAt(Cam.pos[0], Cam.pos[2]) + 1.5);
    const d = sub(e.pos, Cam.pos); Cam.yaw = Math.atan2(-d[0], -d[2]); Cam.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]));
    UI.toast('附近的' + e.sp.name + '（' + Math.round(dist3(e.pos, this.human.pos)) + ' 公尺外，按 C 返回）');
  },
  teleport(x, z) {
    const gh = heightAt(x, z), wl = Water.levelAt(x, z), e = this.controlled();
    if (!e) { Cam.pos = [x, Math.max(gh, wl) + 80, z]; Cam.vel = [0, 0, 0]; return; }
    const sp = e.sp;
    if (sp.loco === 'walk' && !sp.mv.amphib && wl - gh > sp.mv.hip) { UI.toast(sp.name + '無法前往水域'); return; }
    if ((sp.loco === 'swim' || sp.loco === 'drift') && wl - gh < sp.size * e.scale * .3 + 2) { UI.toast(sp.name + '只能前往足夠深的水域'); return; }
    let y = gh;
    if (sp.loco === 'fly' || sp.loco === 'hover') y = Math.max(gh, wl) + (sp.loco === 'fly' ? 60 + sp.size * e.scale : 2);
    else if (sp.loco === 'swim' || sp.loco === 'drift') y = Math.max(gh + sp.size * e.scale * .2 + 1, wl - 8);
    else if (sp.loco === 'swimAir' || sp.loco === 'driftAir') y = Math.max(gh + 200, 400);
    e.pos = [x, y, z]; e.vel = [0, 0, 0]; if (sp.loco === 'fly') { e.perched = false; e.spd = sp.mv.cruise; }
    if (this.mode === 'ride') this.attachRider();
    Cam.smoothPos = null; UI.toast('傳送');
  },
  // ── 每個固定步長：移動探索者（不在生態實體清單內） ──
  fixed(dt) {
    const h = this.human; if (!h) return;
    if (h.riding) return;
    if (this.mode !== 'human') { h.in.speed = 0; h.in.dir = [0, 0, 0]; h.in.jump = false; }
    if (h.diving) this.dive(h, dt);
    else { Move.walk(h, h.sp, dt); if (h.swimming && this.mode === 'human' && Input.dn) { h.diving = true; h.vel = [0, -.5, 0]; } }
    h.in.jump = false;
  },
  // 探索者潛水：3D 慣性游動，Space 上浮、Q 下潛，回到水面自動變成水面游泳
  dive(h, dt) {
    const I = h.in, wl = Water.levelAt(h.pos[0], h.pos[2]);
    const tv = add(scl(I.dir, I.speed), [0, (Input.up && this.mode === 'human' ? 1 : 0) * 1.4 - (Input.dn && this.mode === 'human' ? 1 : 0) * 1.4, 0]);
    damp3(h.vel, tv, 2.5, dt);
    let p = add(h.pos, scl(h.vel, dt));
    const [gh] = World.groundBelow(p[0], p[1] + 1.5, p[2], 40); if (p[1] < gh + .2) { p[1] = gh + .2; h.vel[1] = Math.max(0, h.vel[1]); }
    const c = add(p, [0, 1, 0]), sd = World.sdf(c); if (sd < .5) { const n = World.sdfNormal(c); p = add(p, scl(n, .5 - sd)); }
    const hs = Math.hypot(h.vel[0], h.vel[2]); if (hs > .1) h.yaw = lerpAng(h.yaw, Math.atan2(h.vel[0], h.vel[2]), dt * 3);
    h.pitch = damp(h.pitch, clamp(Math.atan2(h.vel[1], hs + .3), -1, 1), 3, dt);
    h.swimming = true; h.crouch = 0;
    if (p[1] > wl - 1.2 && h.vel[1] >= -.05 && !(Input.dn && this.mode === 'human')) { h.diving = false; h.pitch = 0; p[1] = wl - 1; }
    if (wl - gh < 1.2) { h.diving = false; h.swimming = false; }
    h.pos = p;
  },
  // ── 把輸入翻成意圖 ──
  basis(e) {
    const orbit = this.view === 'orbit' && e;
    const yaw = orbit ? e.yaw : Cam.yaw + Math.PI;           // 實體 yaw 慣例：+z 為 0
    const f = [Math.sin(yaw), 0, Math.cos(yaw)], r = [-Math.cos(yaw), 0, Math.sin(yaw)];
    const p = orbit ? e.pitch : Cam.pitch, f3 = [f[0] * Math.cos(p), Math.sin(p), f[2] * Math.cos(p)];
    return { f, r, f3 };
  },
  intent(e, dt) {
    const sp = e.sp, mv = sp.mv, s = e.scale, I = e.in, ax = Input.axis(), B = this.basis(e), moving = Math.hypot(ax[0], ax[1]) > .05;
    const up = (Input.up ? 1 : 0) - (Input.dn ? 1 : 0);
    I.boost = Input.fast; I.brake = false; I.land = false; I.up = 0;
    if (moving) this.holdT += dt; else this.holdT = 0;
    switch (sp.loco) {
      case 'walk': {
        const d = this.view === 'orbit' ? add(scl(B.f, Math.max(ax[1], 0) + (ax[1] < 0 ? -1 : 0)), scl(B.r, ax[0] * .8)) : add(scl(B.f, ax[1]), scl(B.r, ax[0]));
        I.dir = moving ? norm(d) : [0, 0, 0];
        if (e === this.human) {
          e.crouch = damp(e.crouch || 0, Input.slow ? 1 : 0, 8, dt);
          I.speed = !moving ? 0 : Input.slow ? mv.walk : Input.fast ? mv.sprint : mv.trot;
          if (Input.hit('Space')) I.jump = true; e.lookPitch = Cam.pitch;
        } else {
          // 慢走（Ctrl）、小跑（預設）、持續前進兩秒後奔跑、Shift 高速衝刺
          I.speed = !moving ? 0 : (Input.slow ? mv.walk : Input.fast ? mv.sprint : this.holdT > 2 ? mv.run : mv.trot) * s;
        }
        break;
      }
      case 'fly': {
        I.dir = norm(add(B.f3, scl(B.r, ax[0] * .9)));
        if (e.perched) { const go = ax[1] > .1 || up > 0; I.speed = go ? mv.cruise : 0; I.land = !go; I.up = up > 0 ? 1 : 0; if (!go && moving) I.dir = norm(add(B.f, scl(B.r, ax[0]))); break; }
        I.speed = Input.fast ? mv.max : Input.slow || ax[1] < -.1 ? mv.min * 1.05 : ax[1] > .1 ? mv.cruise * 1.35 : mv.cruise;
        I.brake = Input.slow || ax[1] < -.1; I.land = Input.slow; I.up = up;
        break;
      }
      case 'swim': case 'swimAir': {
        I.dir = norm(add(B.f3, scl(B.r, ax[0] * .8)));
        I.speed = ax[1] > .1 ? (Input.fast ? mv.max : mv.cruise * 1.4) : ax[1] < -.1 ? 0 : Math.abs(ax[0]) > .1 ? mv.cruise * .6 : (e.spd > mv.cruise * .3 ? mv.cruise * .3 : 0);
        I.up = up;
        // 巨鯨與魚：在水面附近按 Space 衝出水面
        if (sp.loco === 'swim' && Input.hit('Space') && !e.breach && e.pos[1] > Water.levelAt(e.pos[0], e.pos[2]) - sp.size * s * .25 - 1 && e.spd > mv.cruise * .7) { e.breach = true; e.vy = Math.min(24, 6 + e.spd * 1.2); Effects.splash(e.pos, sp.size * s * .3); }
        break;
      }
      case 'drift': case 'driftAir': {
        I.dir = norm(add(scl(B.f3, Math.max(ax[1], 0)), scl(B.r, ax[0] * .7))); I.speed = moving ? (Input.fast ? mv.max : mv.cruise * 1.5) : 0; I.up = up; break;
      }
      case 'hover': {
        const d = add(scl(B.f3, ax[1]), scl(B.r, ax[0])); I.dir = moving ? norm(d) : [0, 0, 0]; I.speed = moving ? (Input.fast ? mv.max : mv.cruise) : 0; I.up = up; break;
      }
    }
  },
  // 座騎上的探索者：貼在座騎根骨的鞍座位置（使用本幀剛算好的座騎姿勢）
  attachRider() {
    const m = this.mount, h = this.human; if (!m) return;
    if (m.posedFrame !== Frame.n) { LOCO[m.sp.loco].anim(m, m.sp, Frame.dt || .016); m.posedFrame = Frame.n; }
    const q0 = m.pose.wrot(0), p0 = m.pose.wpos(0);
    const saddle = add(p0, qRot(q0, scl(m.sp.mount || [0, m.sp.size * .2, 0], m.scale)));
    h.rideQ = q0; h.riding = true; h.yaw = m.yaw; h.vel = m.vel.slice();
    h.pos = sub(saddle, qRot(q0, [0, 1.02, 0]));
  },
  eyeOf(e) {
    if (e === this.human) { const P = e.pose, hb = e.sp.rig.i('head'), hq = P.wrot(hb); return add(P.wpos(hb), qRot(hq, [0, .09, .11])); }
    const P = e.pose, hb = e.sp.headBone, hq = P.wrot(hb), s = e.scale;
    return add(add(P.wpos(hb), qRot(hq, scl(e.sp.eyeL, s))), qRot(hq, [0, e.sp.size * s * .02 + .01, 0]));
  },
  centerOf(e) { const P = e.pose; if (e === this.human) return add(e.pos, [0, e.diving ? 1 : e.riding ? 1.3 : 1.45, 0]); const c = P.wpos(0); return add(c, [0, e.sp.size * e.scale * .12, 0]); },
  frameUpdate(dt) {
    const h = this.human;
    // 準星提示：瞄準的生物（每 0.15 秒更新）
    this.pickT -= dt; if (this.pickT <= 0) { this.pickT = .15; const hit = this.controlled() || this.mode === 'free' ? Fauna.pick(Cam.pos, Cam.f, 2500) : null; this.lastPick = hit; UI.aim(hit); }
    const e = this.controlled();
    if (e) {
      if (this.mode === 'human' || this.mode === 'avatar' || this.mode === 'ride') this.intent(e, dt);
      // 先算好被操控生物（與騎手）的姿勢，攝影機才不會落後一幀
      if (this.mode === 'ride') this.attachRider();
      else if (e.posedFrame !== Frame.n) { LOCO[e.sp.loco].anim(e, e.sp, dt || .016); e.posedFrame = Frame.n; }
      if (h && (this.mode === 'ride' || e !== h)) { LOCO.walk.anim(h, h.sp, dt || .016); h.posedFrame = Frame.n; }
      const size = Math.max(e.sp.size * e.scale, 1.2);
      h.hideModel = this.view === 'fp' && (e === h || this.mode === 'ride');
      Cam.near = clamp(e.sp.size * e.scale * .02, .004, .4); if (e === h || this.mode === 'ride') Cam.near = .06;
      if (this.view === 'fp') {
        const eye = this.mode === 'ride' ? this.eyeOf(h) : this.eyeOf(e);
        Cam.firstPerson(dt, eye, (e.sp.loco === 'fly' ? e.roll * .5 : 0));
      } else {
        Cam.thirdPerson(dt, { center: this.centerOf(this.mode === 'ride' ? e : e), size: this.mode === 'ride' ? size + 1.5 : size, roll: e.sp.loco === 'fly' ? e.roll : 0 });
      }
      // 運動時的輕微晃動（設定可關閉）
      Cam.shake = damp(Cam.shake, (e.sp.loco === 'walk' && Math.hypot(e.vel[0], e.vel[2]) > e.sp.mv.run * e.scale * .9 && this.view === 'fp') ? .5 : 0, 4, dt);
    } else {
      if (h) { h.hideModel = false; LOCO.walk.anim(h, h.sp, dt || .016); h.posedFrame = Frame.n; }
      Cam.near = .1;
      if (this.mode === 'free') Cam.free(dt);
      else if (this.mode === 'follow') this.updateFollow(dt);
      else if (this.mode === 'cine') this.updateCine(dt);
    }
    this.underwater = Cam.pos[1] < Water.levelAt(Cam.pos[0], Cam.pos[2]) - .02;
  },
  updateFollow(dt) {
    const e = this.followE; if (!e || e.dead || Fauna.ents.indexOf(e) < 0) { UI.toast('跟隨的個體已離開'); this.toggleFree(); return; }
    if (!Input.look[0] && !Input.look[1]) Cam.yaw += dt * .07;
    Cam.thirdPerson(dt, { center: this.centerOf(e), size: Math.max(e.sp.size * e.scale, 1.2) * 1.4, roll: 0 });
  },
  // 電影式漫遊：在預設景觀視點之間以平滑曲線移動，鏡頭緩慢轉向下一站
  updateCine(dt) {
    const C = this.cine, N = VIEWPOINTS.length, seg = 26;
    C.t += dt / seg; if (C.t >= 1) { C.t -= 1; C.i = (C.i + 1) % N; }
    const P = k => { const v = VIEWPOINTS[(C.i + k + N) % N]; return v.p; };
    const t = C.t, t2 = t * t, t3 = t2 * t, p0 = P(-1), p1 = P(0), p2 = P(1), p3 = P(2);
    const cr = k => .5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
    let p = [cr(0), cr(1), cr(2)];
    // 兩站之間抬高，避免穿過山體
    const lift = Math.sin(t * Math.PI) * Math.min(600, dist3(p1, p2) * .25);
    p[1] = Math.max(p[1] + lift, heightAt(p[0], p[2]) + 8);
    const sd = World.sdf(p); if (sd < 6) p = add(p, scl(World.sdfNormal(p), 6 - sd));
    damp3(Cam.pos, p, 3, dt);
    const v1 = VIEWPOINTS[C.i], v2 = VIEWPOINTS[(C.i + 1) % N], k = sstep(.55, 1, t);
    Cam.yaw = lerpAng(Cam.yaw, lerpAng(v1.yaw, v2.yaw, k), dt * .8); Cam.pitch = damp(Cam.pitch, mix(v1.pitch, v2.pitch, k), .8, dt);
    Cam.roll = damp(Cam.roll, 0, 2, dt);
  },
};
Hooks.update.push(dt => Player.fixed(dt));
