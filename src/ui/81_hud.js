/* ───────── ui：HUD、工具列、指南針、準星提示、生物圖鑑（即時 3D 預覽）、世界地圖、設定 ─────────
   圖鑑預覽直接使用世界裡的同一份骨架網格與程序化動畫：在 CPU 上做蒙皮，再用 Canvas 2D 以畫家演算法繪製，
   因此 WebGPU 與 WebGL2 都能用，也不必在主畫面另開一個 3D 視窗。 */
const CODEX_CATS = ['飛行生物', '空中巨獸', '地面草食生物', '地面掠食生物', '昆蟲及微型生物', '兩棲生物', '淺海生物', '遠洋生物', '深海生物', '植物及菌類'];
const PLANT_INFO = {
  '巨木': ['巨木原始森林', '高 50～90 公尺，板根與多層樹冠，樹皮夜間有細微的發光紋。'], '巨木（青）': ['林緣、浮空島頂', '樹冠帶青藍色調的另一種巨木，枝條較疏。'],
  '發光柳樹': ['溪流與湖邊', '大量垂落的發光枝條，隨風擺動，夜間發出紫藍色光。'], '巨型傘狀菌': ['森林地面', '半透明傘蓋與放射狀發光紋路，可長到十多公尺。'],
  '發光孢子樹': ['森林', '週期性釋放漂浮光點的樹。'], '紅樹林': ['南方海岸潮間帶', '氣生根插入淺水，形成迷宮般的根系。'], '棕櫚': ['沙灘後方', '耐鹽的海岸樹木。'],
  '巨石': ['草原、高地', '冰河與侵蝕留下的巨岩，上面長著苔蘚。'], '灌木': ['森林與林緣', '低矮叢生植物。'], '感應蕨類': ['森林地面', '生物經過時會收縮捲起。'],
  '燈籠花': ['森林地面', '懸掛囊狀的發光花苞（Glowcap）。'], '捕食植物': ['森林', '大型花瓣與觸鬚，會緩慢開合捕捉小型生物（Hungerbloom）。'],
  '夢幻花': ['花海與森林', '大型虹彩半透明花瓣（Dreamflower）。'], '螺旋植物': ['森林', '接近時沿螺旋方向迅速收縮。'], '夜光草': ['森林與草地', '腳步經過時產生擴散的光波。'],
  '草原草': ['草原', '隨風起伏的長草。'], '火炬花': ['花海高原', '橙色的高莖花，形成大片花海。'], '紫花': ['花海高原', '低矮的紫色花叢。'], '發光菌類': ['森林地面', '成群的小型發光菇。'],
  '分枝珊瑚': ['珊瑚礁', '多種分枝結構的發光珊瑚。'], '暖色珊瑚': ['珊瑚礁淺處', '橙紅色調的分枝珊瑚。'], '海扇': ['珊瑚礁', '扇形的柔軟珊瑚，隨水流擺動。'], '盤狀珊瑚': ['珊瑚礁', '層層疊疊的盤狀珊瑚。'],
  '腦紋珊瑚': ['珊瑚礁', '球狀表面布滿迷宮般的溝紋。'], '發光珊瑚花': ['珊瑚礁外緣', '花瓣型的發光珊瑚，有規律的開合與發光週期。'], '巨型海草': ['海草森林', '長條葉片隨海流彎曲，可高達十多公尺。'],
  '海草床': ['淺海', '淺海草食生物的食物來源。'], '捕食海葵': ['礁岩', '觸鬚隨水流擺動，捕食小型生物。'], '熱泉管群': ['深海熱泉', '密集排列的發光管狀共生生物。'], '礁岩': ['海底', '覆蓋藻類的岩塊。'],
  '水晶': ['洞穴', '洞穴內的大型水晶柱，發出冷光。'], '垂藤': ['浮空島底部', '從浮空島垂落的長藤。'], '氣囊植物': ['浮空島周圍', '具有浮力的囊狀植物，部分漂浮在空中。'], '生命樹': ['森林中心', '數百公尺高、多層樹冠、根系發光的巨樹。'],
};
// ── CPU 預覽繪製器 ──
const Preview = {
  cv: null, ctx: null, rotY: .6, rotX: .25, drag: null, item: null, ent: null, geo: null, bones: new Float32Array(MAXB * 12), t: 0, R: 1, C: [0, 0, 0], tris: null, buf: null,
  init() {
    this.cv = document.createElement('canvas'); this.cv.style.cssText = 'width:100%;height:100%;display:block;border-radius:10px'; $('cxPrev').prepend(this.cv); this.ctx = this.cv.getContext('2d');
    const c = this.cv;
    c.addEventListener('pointerdown', e => { this.drag = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', e => { if (!this.drag) return; this.rotY += (e.clientX - this.drag[0]) * .01; this.rotX = clamp(this.rotX + (e.clientY - this.drag[1]) * .01, -1.2, 1.2); this.drag = [e.clientX, e.clientY]; });
    c.addEventListener('pointerup', () => { this.drag = null; });
    c.addEventListener('wheel', e => { this.zoom = clamp((this.zoom || 1) * Math.pow(1.1, Math.sign(e.deltaY)), .4, 3); e.preventDefault(); }, { passive: false });
  },
  set(item) {
    this.item = item; this.zoom = 1;
    if (item.sp) {
      const sp = item.sp; this.geo = sp.geo0; this.skin = true;
      // 預覽個體放在世界中平坦的地點，讓步態的足部 IK 有真實地面可貼（只用來算姿勢，不加入世界）
      const p = sp.loco === 'walk' ? [POI.herd[0], heightAt(POI.herd[0], POI.herd[2]), POI.herd[2]] : [0, 3000, 0];
      this.ent = Fauna.make(sp, p, { scale: 1, yaw: 0 }); this.ent.ai = false;
      this.origin = p;
    } else {
      this.skin = false; this.ent = null; R.seed(7 + item.fk.id); this.geo = item.fk.build(11, 1); this.origin = [0, 0, 0];
    }
    const b = this.geo.bounds(); this.C = [(b.mn[0] + b.mx[0]) / 2, (b.mn[1] + b.mx[1]) / 2, (b.mn[2] + b.mx[2]) / 2]; this.R = Math.max(b.mx[0] - b.mn[0], b.mx[1] - b.mn[1], b.mx[2] - b.mn[2]) * .5 + 1e-3;
    this.tv = new Float32Array(this.geo.n * 6);
    const nt = this.geo.i.length / 3; this.order = new Uint32Array(nt); this.depth = new Float32Array(nt);
  },
  frame(dt) {
    if (!this.item || !this.ctx) return;
    const c = this.cv, w = c.clientWidth | 0, h = c.clientHeight | 0; if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio || 1); if (c.width !== w * dpr) { c.width = w * dpr; c.height = h * dpr; }
    const ctx = this.ctx, W = c.width, H = c.height;
    const g = this.geo, S = g.S, V = g.v, tv = this.tv; this.t += dt;
    if (!this.drag) this.rotY += dt * .25;
    // 姿勢：讓每種移動方式都展示典型動作
    let M = null;
    if (this.skin) {
      const e = this.ent, sp = e.sp, mv = sp.mv, f = [0, 0, 1];
      e.yaw = 0; e.pitch = 0; e.roll = 0; e.pos = this.origin.slice();
      if (sp.loco === 'walk') {
        // 讓個體真的往前走（腳掌鎖在地面上），畫的時候再扣掉位移
        const v = sp.id === 'human' ? 1.4 : mv.walk * 1.2; e.vel = scl(f, v);
        this.walkZ = ((this.walkZ || 0) + v * dt) % 40; const z = this.origin[2] + this.walkZ; e.pos = [this.origin[0], heightAt(this.origin[0], z), z];
      }
      else if (sp.loco === 'fly') { e.vel = scl(f, mv.cruise); e.spd = mv.cruise; e.flapK = .55 + .45 * Math.sin(this.t * .4); e.fold = 0; e.perched = false; }
      else { e.vel = scl(f, mv.cruise || 1); e.spd = mv.cruise || 1; e.thrust = .5; }
      LOCO[sp.loco].anim(e, sp, dt || .016);
      e.pose.write(this.bones, 0, 1); M = this.bones;
    }
    // 變換頂點（蒙皮）並投影
    const cy = Math.cos(this.rotY), sy = Math.sin(this.rotY), cx = Math.cos(this.rotX), sx = Math.sin(this.rotX);
    const sc = Math.min(W, H) * .5 / this.R / (this.zoom || 1), C = this.C, O = this.ent ? [this.ent.pos[0], this.origin[1], this.ent.pos[2]] : this.origin;
    for (let i = 0; i < g.n; i++) {
      const o = i * S; let px = V[o], py = V[o + 1], pz = V[o + 2], nx = V[o + 3], ny = V[o + 4], nz = V[o + 5];
      if (M) {
        let X = 0, Y = 0, Z = 0, NX = 0, NY = 0, NZ = 0;
        for (let k = 0; k < 3; k++) { const wgt = V[o + 20 + k]; if (wgt < .001) continue; const m = V[o + 16 + k] * 12;
          X += wgt * (M[m] * px + M[m + 1] * py + M[m + 2] * pz + M[m + 3]); Y += wgt * (M[m + 4] * px + M[m + 5] * py + M[m + 6] * pz + M[m + 7]); Z += wgt * (M[m + 8] * px + M[m + 9] * py + M[m + 10] * pz + M[m + 11]);
          NX += wgt * (M[m] * nx + M[m + 1] * ny + M[m + 2] * nz); NY += wgt * (M[m + 4] * nx + M[m + 5] * ny + M[m + 6] * nz); NZ += wgt * (M[m + 8] * nx + M[m + 9] * ny + M[m + 10] * nz); }
        px = X - O[0]; py = Y - O[1]; pz = Z - O[2]; nx = NX; ny = NY; nz = NZ;
      }
      px -= C[0]; py -= C[1]; pz -= C[2];
      // 旋轉：先繞 y 再繞 x
      let x1 = px * cy + pz * sy, z1 = -px * sy + pz * cy, y1 = py * cx - z1 * sx, z2 = py * sx + z1 * cx;
      let nx1 = nx * cy + nz * sy, nz1 = -nx * sy + nz * cy, ny1 = ny * cx - nz1 * sx, nz2 = ny * sx + nz1 * cx;
      const persp = 1 / (1 + z2 / (this.R * 6));
      tv[i * 6] = W / 2 + x1 * sc * persp; tv[i * 6 + 1] = H / 2 - y1 * sc * persp; tv[i * 6 + 2] = z2; tv[i * 6 + 3] = nx1; tv[i * 6 + 4] = ny1; tv[i * 6 + 5] = nz2;
    }
    const I = g.i, nt = I.length / 3, ord = this.order, dep = this.depth;
    for (let t = 0; t < nt; t++) { ord[t] = t; dep[t] = tv[I[t * 3] * 6 + 2] + tv[I[t * 3 + 1] * 6 + 2] + tv[I[t * 3 + 2] * 6 + 2]; }
    const oa = Array.from(ord); oa.sort((a, b) => dep[b] - dep[a]);
    // 背景
    const night = Sky.night > .5, grd = ctx.createRadialGradient(W / 2, H * .45, 0, W / 2, H / 2, Math.max(W, H) * .7);
    grd.addColorStop(0, night ? '#14223a' : '#1d3550'); grd.addColorStop(1, '#050a12'); ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    const P = this.item.sp ? this.item.sp.pal : null, fp = this.item.fk ? PAL[this.item.fk.pal] : null;
    const L = norm([-.4, .7, -.6]);
    for (const t of oa) {
      const a = I[t * 3], b = I[t * 3 + 1], c3 = I[t * 3 + 2];
      const ax = tv[a * 6], ay = tv[a * 6 + 1], bx = tv[b * 6], by = tv[b * 6 + 1], cxp = tv[c3 * 6], cyp = tv[c3 * 6 + 1];
      const area = (bx - ax) * (cyp - ay) - (by - ay) * (cxp - ax);
      const o = a * S, mat = Math.round(V[o + 12]), crr = V[o + 8];
      const two = mat === 11 || mat === 14 || mat === 17 || mat === 1 || mat === 4 || mat === 7;
      if (area > 0 && !two) continue;
      let n0 = (tv[a * 6 + 3] + tv[b * 6 + 3] + tv[c3 * 6 + 3]), n1 = (tv[a * 6 + 4] + tv[b * 6 + 4] + tv[c3 * 6 + 4]), n2 = (tv[a * 6 + 5] + tv[b * 6 + 5] + tv[c3 * 6 + 5]);
      const nl = Math.hypot(n0, n1, n2) || 1; n0 /= nl; n1 /= nl; n2 /= nl; if (area > 0) { n0 = -n0; n1 = -n1; n2 = -n2; }
      const dif = Math.max(0, -(n0 * L[0] + n1 * L[1] + n2 * L[2])) * .85 + .22, rim = Math.pow(1 - Math.abs(n2), 3) * .35;
      let col, al = 1, em = 0;
      if (P) {
        col = mat === 10 ? mix3(P.pa, P.pc, .25) : mat === 11 || mat === 14 ? P.pc : mat === 12 ? [.02, .02, .03] : mat === 13 ? [.62, .58, .5] : mat === 3 ? P.pg : mix3(P.pa, P.pb, crr);
        if (mat === 11 || mat === 14) al = .78; if (mat === 3) em = P.gi * .5; if (V[o + 13] > .3 && (mat === 9 || mat === 11)) em = Math.max(em, V[o + 13] * .25 * (night ? 1.5 : .6));
        if (mat === 15 || mat === 16 || mat === 17) col = [V[o + 8], V[o + 9], V[o + 10]];
        if (mat === 16) { em = V[o + 13] * .35 * (night ? 1.4 : .9); col = scl(col, .3); }
        if (mat === 17) { al = .8; if (V[o + 13] > .3) em = Math.max(em, V[o + 13] * .12 * (night ? 1.5 : .6)); }
        if (P.jelly) al = .55;
      } else {
        const c0 = [V[o + 8], V[o + 9], V[o + 10]];
        col = mat === 0 ? [.32 * c0[0] + .1, .24 * c0[1] + .07, .18 * c0[2] + .05] : mat === 2 ? fp.a : mat === 3 ? fp.g : mat === 8 ? fp.a : mix3(fp.a, fp.b, .5);
        if (mat === 3) em = Math.min(1.2, fp.gi * .4);
      }
      const k = dif + rim, ec = mat === 16 ? [V[o + 8], V[o + 9], V[o + 10]] : P ? P.pg : fp.g;
      const r = Math.min(255, (col[0] * k + em * ec[0]) * 300), gg = Math.min(255, (col[1] * k + em * ec[1]) * 300), bb = Math.min(255, (col[2] * k + em * ec[2]) * 300);
      ctx.fillStyle = 'rgba(' + (r | 0) + ',' + (gg | 0) + ',' + (bb | 0) + ',' + al + ')'; ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = .6;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cxp, cyp); ctx.closePath(); ctx.fill(); if (al === 1) ctx.stroke();
    }
  },
};
function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
const UI = {
  clean: false, cat: CODEX_CATS[0], sel: null, mapBase: null, hintT: 0,
  init() {
    const on = (id, f) => $(id).addEventListener('click', e => { e.stopPropagation(); f(); $(id).blur(); });
    on('bQ', () => this.cycleQuality()); on('bT', () => { Sky.setMode((Sky.mode + 1) % TIME_MODES.length); this.toast('時間：' + TIME_MODES[Sky.mode].n); this.sync(); });
    on('bW', () => { Sky.setWeather((Sky.weather + 1) % WEATHERS.length); this.toast('天氣：' + WEATHERS[Sky.weather].n); this.sync(); });
    on('bV', () => Player.cycleView()); on('bC', () => Player.toggleFree()); on('bB', () => this.toggleCodex()); on('bM', () => this.toggleMap());
    on('bS', () => this.togglePanel('settings')); on('bH', () => this.toggleClean());
    on('cxX', () => this.togglePanel('codex', false)); on('mapX', () => this.togglePanel('map', false)); on('setX', () => this.togglePanel('settings', false));
    addEventListener('keydown', e => { if (e.code === 'Escape') ['codex', 'map', 'settings'].forEach(p => this.togglePanel(p, false)); });
    // 設定
    const S = SETTINGS, bind = (id, key, conv, after) => { const el = $(id); if (el.type === 'checkbox') el.checked = !!S[key]; else el.value = S[key]; el.addEventListener('input', () => { S[key] = el.type === 'checkbox' ? el.checked : conv ? conv(el.value) : +el.value; S.save(); after && after(); }); };
    bind('sVol', 'volume', null, () => Audio3D.setVolume()); bind('sMute', 'muted', null, () => Audio3D.setVolume()); bind('sShake', 'shake'); bind('sFov', 'fov', null, () => Cam.fov = S.fov);
    bind('sSens', 'sens'); bind('sInv', 'invertY'); bind('sCol', 'collideFree'); bind('sRes', 'autoRes', null, () => { if (!S.autoRes) Frame.dynScale = 1; });
    $('sTime').value = Sky.speed; $('sTime').addEventListener('input', () => { Sky.speed = +$('sTime').value; });
    Cam.fov = S.fov;
    // 圖鑑
    const tabs = $('cxTabs');
    for (const c of CODEX_CATS) { const b = document.createElement('button'); b.type = 'button'; b.textContent = c; b.onclick = () => { this.cat = c; this.buildList(); }; tabs.appendChild(b); }
    Preview.init();
    $('mapCv').addEventListener('click', e => { const r = $('mapCv').getBoundingClientRect(); const x = (e.clientX - r.left) / r.width * WORLD - HALF, z = (e.clientY - r.top) / r.height * WORLD - HALF; Player.teleport(x, z); this.togglePanel('map', false); });
    // 觸控：額外的自由攝影機與圖鑑按鈕
    const tb = $('tbtn'); for (const [k, t] of [['KeyC', '攝影機'], ['KeyB', '圖鑑']]) { const b = document.createElement('button'); b.type = 'button'; b.dataset.k = k; b.textContent = t; b.addEventListener('touchstart', e => { e.preventDefault(); Player.action(k); }, { passive: false }); tb.appendChild(b); }
    this.buildCompass(); this.sync(); this.qualityLabel();
  },
  start() { ['hud', 'bar', 'compass', 'xhair', 'stats', 'hint'].forEach(i => $(i).classList.remove('hide')); this.hintT = 14; },
  panelOpen() { return ['codex', 'map', 'settings'].some(p => !$(p).classList.contains('hide')); },
  togglePanel(id, force) {
    const el = $(id), show = force === undefined ? el.classList.contains('hide') : force;
    if (show) { ['codex', 'map', 'settings'].forEach(p => p !== id && $(p).classList.add('hide')); document.exitPointerLock && document.exitPointerLock(); }
    el.classList.toggle('hide', !show);
    return show;
  },
  toggleCodex() { if (this.togglePanel('codex')) { if (!this.sel) { const sp = Player.species(); if (sp && sp.cat !== '玩家') this.cat = sp.cat; } this.buildList(); } },
  toggleMap() { if (this.togglePanel('map')) this.drawMap(true); },
  toggleClean() { this.clean = !this.clean; document.body.classList.toggle('clean', this.clean); ['stats'].forEach(i => $(i).style.opacity = this.clean ? 0 : ''); if (!this.clean) this.toast('介面已顯示'); },
  toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), 2200); },
  qualityLabel() { $('bQ').textContent = '畫質 ' + (qAuto ? '自動（' + Q.name + '）' : Q.name); },
  cycleQuality() {
    // 自動 → 低 → 中 → 高 → 極致 → 自動
    if (qAuto) { setQuality(0, false); SETTINGS.quality = 0; }
    else if (qLevel < 3) { setQuality(qLevel + 1, false); SETTINGS.quality = qLevel; }
    else { setQuality(guessQuality(GFX.kind), true); SETTINGS.quality = -1; }
    SETTINGS.save(); this.qualityLabel(); this.toast('畫質：' + (qAuto ? '自動（' + Q.name + '）' : Q.name));
  },
  sync() { $('bT').textContent = '時間 ' + TIME_MODES[Sky.mode].n; $('bW').textContent = '天氣 ' + WEATHERS[Sky.weather].n; },
  buildCompass() {
    const names = ['北', '東北', '東', '東南', '南', '西南', '西', '西北']; let h = '';
    for (let r = 0; r < 3; r++) for (let d = 0; d < 360; d += 15) h += d % 45 === 0 ? '<b>' + names[d / 45] + '</b>' : '<i>' + d + '</i>';
    $('cstrip').innerHTML = h;
  },
  aim(hit) {
    const el = $('aim');
    if (!hit || this.panelOpen()) { el.classList.remove('show'); return; }
    const sp = hit.e ? hit.e.sp : SPECIES[hit.swarm.kind === 0 ? 'reeffish' : 'rilak'];
    let s = sp.name + (hit.swarm ? '群' : '') + '　<kbd>R</kbd>化身';
    if (hit.e && sp.ride && Player.mode === 'human' && dist3(hit.e.pos, Player.human.pos) - sp.size * hit.e.scale * .55 < 3.5) s += '　<kbd>E</kbd>騎乘';
    el.innerHTML = s; el.classList.add('show');
  },
  hint() {
    const m = Player.mode, e = Player.controlled(), sp = e && e.sp;
    let h;
    if (m === 'free') h = ['WASD 飛行', 'Space／Q 上下', 'Shift 加速', '滾輪 速度', 'R 化身準星生物', 'B 圖鑑', 'C 切換探索者'];
    else if (m === 'follow' || m === 'cine') h = ['滑鼠 轉動視角', '滾輪 距離', 'C 返回'];
    else if (m === 'human') h = ['WASD 步行', 'Shift 奔跑', 'Space 跳躍', 'Ctrl 蹲下', 'E 騎乘', 'R 化身', 'V 視角', 'B 圖鑑'];
    else if (sp.loco === 'fly') h = ['滑鼠 飛行方向', 'W 加速', 'Space 振翅上升', 'Q 俯衝', 'Shift 全速', 'Ctrl 減速降落', m === 'ride' ? 'E 下座騎' : 'R 返回'];
    else if (sp.loco === 'walk') h = ['WASD 移動', 'Ctrl 慢走', '持續前進＝奔跑', 'Shift 衝刺', m === 'ride' ? 'E 下座騎' : 'R 返回'];
    else h = ['滑鼠 方向', 'W 前進', 'Space／Q 上浮／下潛', 'Shift 加速', sp.loco === 'swim' ? '水面 Space 躍出' : '', 'R 返回'];
    $('hint').innerHTML = h.filter(Boolean).map(x => { const [k, ...r] = x.split(' '); return '<span><kbd>' + k + '</kbd>' + r.join(' ') + '</span>'; }).join('');
  },
  hud(dt) {
    if (this.hintT > 0) { this.hintT -= dt; $('hint').classList.toggle('off', this.hintT <= 0); }
    if (!$('codex').classList.contains('hide')) Preview.frame(dt);
    if (!$('map').classList.contains('hide') && Frame.n % 6 === 0) this.drawMap(false);
    // 指南針：yaw 0 = 北，向右轉 yaw 減少
    const head = ((-Cam.yaw / DEG) % 360 + 360) % 360; $('cstrip').style.left = (-(head / 15) * 40 - 24 * 40 + $('compass').clientWidth / 2 - 20) + 'px';
    if (Frame.n % 8) return;
    const e = Player.controlled(), wl = Water.levelAt(Cam.pos[0], Cam.pos[2]), p = e ? e.pos : Cam.pos;
    $('hSp').textContent = e ? e.sp.name : '—'; $('hMode').textContent = Player.modeName();
    $('hVel').textContent = Math.round(Player.speed() * 3.6);
    $('hAlt').textContent = Math.round(p[1]);
    const dep = Water.levelAt(p[0], p[2]) - p[1]; $('hDepW').style.display = dep > .3 ? '' : 'none'; $('hDep').textContent = Math.round(dep);
    $('hTime').textContent = Sky.timeStr(); $('hWx').textContent = WEATHERS[Sky.weather].n; $('hFps').textContent = Math.round(Frame.fps);
    $('hReg').textContent = regionName(p[0], p[1], p[2]);
    $('stats').textContent = (GFX.kind === 'webgpu' ? 'WebGPU' : 'WebGL2') + ' · ' + Q.name + ' · 繪製 ' + GFX.stats.draws + ' · 三角形 ' + (GFX.stats.tris / 1e6).toFixed(2) + 'M · 地形塊 ' + Terrain.nodes.size + ' · 生物 ' + Fauna.ents.length + '（顯示 ' + Fauna.rows + '）· 粒子 ' + Effects.n + ' · ' + Frame.w + '×' + Frame.h;
    if (Frame.n % 32 === 0) this.hint();
  },
  // ── 圖鑑 ──
  items(cat) {
    if (cat === '植物及菌類') return FK.filter(f => PLANT_INFO[f.n]).map(fk => ({ fk, name: fk.n }));
    return SPECIES_LIST.filter(s => !s.hidden && s.cat === cat).map(sp => ({ sp, name: sp.name }));
  },
  buildList() {
    $('cxTabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.textContent === this.cat));
    const L = $('cxList'); L.innerHTML = ''; const its = this.items(this.cat);
    if (!its.length) { L.innerHTML = '<div class="dim">此分類的物種尚未加入<small>將在後續階段實作</small></div>'; $('cxInfo').innerHTML = ''; $('cxAct').innerHTML = ''; return; }
    for (const it of its) {
      const d = document.createElement('div'); d.innerHTML = it.name + '<small>' + (it.sp ? it.sp.en : '植物及菌類') + '</small>';
      d.onclick = () => { this.select(it); L.querySelectorAll('div').forEach(x => x.classList.remove('sel')); d.classList.add('sel'); };
      L.appendChild(d);
    }
    L.firstChild.click();
  },
  select(it) {
    this.sel = it; Preview.set(it);
    const A = $('cxAct'); A.innerHTML = '';
    const btn = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = () => { f(); this.togglePanel('codex', false); }; A.appendChild(b); };
    if (it.sp) {
      const sp = it.sp, mv = sp.mv, vmax = mv.sprint || mv.max;
      const size = sp.span ? '體長 ' + sp.size + ' 公尺，翼展 ' + sp.span + ' 公尺' : '體長 ' + sp.size + ' 公尺';
      $('cxInfo').innerHTML = '<h4>' + sp.name + '</h4><div class="en">' + sp.en + '</div><table>' +
        '<tr><td>體型</td><td>' + size + '（個體 ±12%）</td></tr><tr><td>分類</td><td>' + sp.cat + '</td></tr><tr><td>棲息地</td><td>' + sp.habitat + '</td></tr>' +
        '<tr><td>最大速度</td><td>' + Math.round(vmax * 3.6) + ' km/h</td></tr><tr><td>可騎乘</td><td>' + (sp.ride === 'air' ? '是（飛行座騎）' : sp.ride ? '是（地面座騎）' : '否') + '</td></tr>' +
        '<tr><td>目前數量</td><td>' + Fauna.ents.filter(e => e.sp === sp).length + (sp.swarm ? '（另有群體）' : '') + '</td></tr></table>' + (sp.desc || '');
      btn('化身為' + sp.name, () => Player.avatarSpecies(sp));
      btn('尋找附近個體', () => Player.findSpecies(sp, false));
      if (!sp.swarm) btn('自動跟隨', () => Player.findSpecies(sp, true));
    } else {
      const inf = PLANT_INFO[it.fk.n];
      $('cxInfo').innerHTML = '<h4>' + it.fk.n + '</h4><div class="en">植物及菌類</div><table><tr><td>棲息地</td><td>' + inf[0] + '</td></tr><tr><td>移動能力</td><td>固著（提供觀察視角）</td></tr></table>' + inf[1];
      btn('前往觀察', () => this.observePlant(it.fk));
    }
  },
  observePlant(fk) {
    // 找附近適合的位置（依該植物的生長規則），以自由攝影機觀察
    for (let k = 0; k < 400; k++) {
      const a = Math.random() * TAU, d = 30 + Math.random() * 2500, x = Cam.pos[0] + Math.cos(a) * d, z = Cam.pos[2] + Math.sin(a) * d;
      if (!inWorld(x, z) || !fk.rule) continue; const y = heightAt(x, z);
      R.seed(k * 7 + 1); if (!fk.rule(x, z, y, biomeAt(x, z), slopeAt(x, z))) continue;
      if (Player.mode !== 'free') { Player.prev = Player.mode; Player.setMode('free'); }
      const s = (fk.cell === 256 ? 40 : 6); Cam.pos = [x + s, Math.max(y, Water.levelAt(x, z) > y ? y : y) + s * .5 + 1.5, z + s]; Cam.yaw = Math.atan2(1, 1); Cam.pitch = -.25;
      this.toast(fk.n + '的生長區域（自由攝影機，按 C 返回）'); return;
    }
    if (fk === FK_LIFE) { Player.goView(7); return; }
    this.toast('附近找不到' + fk.n + '的生長區域');
  },
  // ── 世界地圖 ──
  drawMap(full) {
    const cv = $('mapCv'), ctx = cv.getContext('2d'), N = cv.width;
    if (!this.mapBase) {
      const off = document.createElement('canvas'); off.width = off.height = N; const o = off.getContext('2d'), img = o.createImageData(N, N), d = img.data;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const x = (i + .5) / N * WORLD - HALF, z = (j + .5) / N * WORLD - HALF, h = heightCoarse(x, z), h2 = heightCoarse(x + 12, z - 12), wl = waterLevelAt(x, z), b = biomeAt(x, z);
        const sh = clamp(1 + (h - h2) * .04, .5, 1.4); let c;
        if (h < wl) { const dd = clamp((wl - h) / 400, 0, 1); c = [mix(60, 6, dd), mix(170, 30, dd), mix(190, 70, dd)]; if (b[3] > .25 && dd < .1) c = [70, 180, 170]; }
        else if (flagAt(x, z) & 8 && h < 10) c = [215, 205, 185];
        else { const g = [mix(90, 30, b[0]), mix(120, 80, b[0]), mix(70, 50, b[0])]; c = h > 350 ? [150, 145, 140] : b[1] > .35 ? [170, 110, 90] : g; c = c.map(v => v * sh); }
        const k = (j * N + i) * 4; d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
      }
      o.putImageData(img, 0, 0);
      // 浮空島
      o.fillStyle = 'rgba(255,255,255,.35)'; o.strokeStyle = 'rgba(255,255,255,.7)';
      for (const f of World.islands) { o.beginPath(); o.arc((f.pos[0] + HALF) / WORLD * N, (f.pos[2] + HALF) / WORLD * N, Math.max(2, f.R / WORLD * N), 0, TAU); o.fill(); o.stroke(); }
      o.font = '13px sans-serif'; o.fillStyle = '#fff'; o.textAlign = 'center';
      VIEWPOINTS.forEach((v, i) => { const x = (v.p[0] + HALF) / WORLD * N, y = (v.p[2] + HALF) / WORLD * N; o.fillStyle = 'rgba(0,0,0,.5)'; o.fillRect(x - 9, y - 9, 18, 18); o.fillStyle = '#ffcf8a'; o.fillText(i + 1, x, y + 5); });
      this.mapBase = off;
    }
    ctx.drawImage(this.mapBase, 0, 0);
    const P = (p) => [(p[0] + HALF) / WORLD * N, (p[2] + HALF) / WORLD * N];
    for (const e of Fauna.ents) { if (e.sp.size < 4) continue; const [x, y] = P(e.pos); ctx.fillStyle = e.sp.size > 30 ? '#ff8a5a' : '#a0f0ff'; ctx.beginPath(); ctx.arc(x, y, e.sp.size > 30 ? 4 : 2, 0, TAU); ctx.fill(); }
    const [px, py] = P(Player.focusPos()), yaw = Cam.yaw;
    ctx.save(); ctx.translate(px, py); ctx.rotate(-yaw); ctx.fillStyle = '#7ff3e6'; ctx.strokeStyle = '#000'; ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  },
};
