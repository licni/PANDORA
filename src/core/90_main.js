/* ───────── core：啟動、主迴圈、渲染流程 ─────────
   每幀：固定步長更新（物理、AI、控制器）→ 地形分塊 → 全域常數 → 陰影 → 天空 LUT → 不透明場景 → 天空
        → 複製場景色/深度 → 水面、瀑布、透明物 → 體積雲 → Bloom → 色調映射 → FXAA → 畫面 */
let GFX = null;
const RT = {};
const PIPE = {};
const G = new Float32Array(G_SIZE);
const DEBUG = { mode: 0 };   // 1 陰影值、2 陰影層級、3 法線
const Frame = { n: 0, t: 0, dt: 0, fps: 60, acc: 0, last: 0, scale: 1, dynScale: 1, frameMs: [], started: false, w: 0, h: 0, cw: 0, ch: 0, cloudsOn: true };
function gset(name, v, off = 0) { G.set(v, G_OFF[name] + off); }
function gset4(name, a, b, c, d) { const o = G_OFF[name]; G[o] = a; G[o + 1] = b; G[o + 2] = c; G[o + 3] = d; }
// 填入全域常數（vp 可替換成光源矩陣，用在陰影）
function fillGlobals(vp, ivp) {
  gset('vp', vp || Cam.vp); gset('ivp', ivp || Cam.ivp); gset('view', Cam.view);
  const e = Cam.eye || Cam.pos;
  gset4('cam', e[0], e[1], e[2], Frame.t);
  gset4('camF', Cam.f[0], Cam.f[1], Cam.f[2], Cam.near); gset4('camR', Cam.r[0], Cam.r[1], Cam.r[2], Cam.far);
  gset4('camU', Cam.u[0], Cam.u[1], Cam.u[2], Math.tan(Cam.fov * DEG / 2));
  gset4('res', Frame.w, Frame.h, 1 / Frame.w, 1 / Frame.h);
  gset4('sun', Sky.sun[0], Sky.sun[1], Sky.sun[2], Sky.dusk);  // w：暮光強度
  gset4('sunC', Sky.sunC[0], Sky.sunC[1], Sky.sunC[2], Sky.glow);  // w：生物發光強度
  gset4('moon', PLANET_DIR[0], PLANET_DIR[1], PLANET_DIR[2], 1); gset4('moonC', Sky.moonC[0], Sky.moonC[1], Sky.moonC[2], 0);
  gset4('amb', Sky.amb[0], Sky.amb[1], Sky.amb[2], Sky.expo); gset4('ambG', Sky.ambG[0], Sky.ambG[1], Sky.ambG[2], Sky.wCur.rain);
  gset('fog', Sky.fog); gset('fogC', Sky.fogC);
  const wa = Sky.wCur.wind; gset4('wind', Math.cos(.6) * wa, Math.sin(.6) * wa, .5 + .5 * Math.sin(Frame.t * .7) * Math.sin(Frame.t * .23), Frame.t);
  gset4('wthr', Sky.wCur.cov, Sky.wCur.rain, Sky.flash, Sky.wCur.fog);
  gset4('water', Water.ampK, Water.t, SEA, Player.underwater ? 1 : 0);
  gset4('planet', PLANET_DIR[0], PLANET_DIR[1], PLANET_DIR[2], PLANET_R);
  gset4('grade', Sky.grade[0], Sky.grade[1], Sky.grade[2], Sky.grade[3]);
  gset4('misc', Frame.n, DEBUG.mode, GFX.reversedZ ? 1 : 0, qLevel);
  gset4('lamp', Cam.f[0], Cam.f[1], Cam.f[2], Player.lamp ? 1 : 0);
  gset4('lampP', e[0] + Cam.r[0] * .3 - Cam.u[0] * .2, e[1] + Cam.r[1] * .3 - Cam.u[1] * .2, e[2] + Cam.r[2] * .3 - Cam.u[2] * .2, 0);
  gset4('cld', Sky.cloudOff[0], Sky.cloudOff[1], Sky.aur, Frame.cloudsOn ? .85 : .5);
  gset4('cld2', POI.islandCenter[0], Q.cloudSteps, POI.islandCenter[2], 1450);
  const md = Sky.moonDir || [0, 1, 0]; gset4('moonD', md[0], md[1], md[2], .022);
  gset4('meteor', Sky.meteor[0], Sky.meteor[1], Math.max(0, Sky.meteor[3]), 0);
  Lights.write();
}
const Lights = {
  list: [], dist: [],
  begin() { this.list.length = 0; this.dist.length = 0; },
  add(p, r, c, i) { this.list.push([p[0], p[1], p[2], r, c[0], c[1], c[2], i]); },
  disturb(p, r) { if (this.dist.length < NDIST) this.dist.push([p[0], p[1], p[2], r]); },
  write() {
    const e = Cam.pos; this.list.sort((a, b) => ((a[0] - e[0]) ** 2 + (a[1] - e[1]) ** 2 + (a[2] - e[2]) ** 2) - ((b[0] - e[0]) ** 2 + (b[1] - e[1]) ** 2 + (b[2] - e[2]) ** 2));
    const n = Math.min(NLIGHT, this.list.length); const o = G_OFF.lights;
    for (let i = 0; i < n; i++) G.set(this.list[i], o + i * 8);
    gset4('lightN', n, 0, 0, 0);
    const od = G_OFF.dist; for (let i = 0; i < NDIST; i++) G.set(this.dist[i] || [0, -1e5, 0, 0], od + i * 4);
  },
};
function makeTargets() {
  const dpr = Math.min(devicePixelRatio || 1, qLevel >= 3 ? 2 : 1.5);
  const cw = Math.max(320, Math.round(innerWidth * dpr)), ch = Math.max(200, Math.round(innerHeight * dpr));
  const s = Q.scale * Frame.dynScale;
  const w = Math.max(160, Math.round(cw * s)), h = Math.max(100, Math.round(ch * s));
  if (w === Frame.w && h === Frame.h && cw === Frame.cw && ch === Frame.ch && RT.hdr) return;
  for (const k of ['hdr', 'ldr', 'cloud', 'sceneC']) if (RT[k]) GFX.freeRT(RT[k]);
  if (RT.bloom) RT.bloom.forEach(b => GFX.freeRT(b));
  if (RT.sceneD) GFX.free(RT.sceneD);
  Frame.w = w; Frame.h = h; Frame.cw = cw; Frame.ch = ch;
  GFX.resizeCanvas(cw, ch);
  RT.hdr = GFX.rt({ w, h, color: ['rgba16f'], depth: true });
  RT.sceneC = GFX.rt({ w, h, color: ['rgba16f'] });
  RT.sceneD = GFX.depthTex(w, h);
  RT.ldr = GFX.rt({ w, h, color: ['rgba8'] });
  RT.cloud = GFX.rt({ w: Math.ceil(w / 2), h: Math.ceil(h / 2), color: ['rgba16f'] });
  RT.bloom = [];
  let bw = w, bh = h; for (let i = 0; i < 6; i++) { bw = Math.max(4, Math.ceil(bw / 2)); bh = Math.max(4, Math.ceil(bh / 2)); RT.bloom.push(GFX.rt({ w: bw, h: bh, color: ['rgba16f'] })); }
  GFX.setGlobalTex('tSceneC', RT.sceneC.color[0]); GFX.setGlobalTex('tSceneD', RT.sceneD); GFX.setGlobalTex('tCloud', RT.cloud.color[0]);
}
function makePipelines() {
  const P = (name, prog, st) => { PIPE[name] = GFX.pipe(prog, st); };
  P('skyLut', 'skyLut', { target: 'lut', depth: 'none' });
  P('terrain', 'terrain', { cull: 'back' });
  P('terrainSh', 'terrainShadow', { target: 'shadow', cull: 'none' });
  P('sky', 'sky', { write: false });
  P('ocean', 'ocean', { cull: 'none' });
  P('inland', 'inland', { cull: 'none' });
  P('waterfall', 'waterfall', { blend: 'premul', write: false });
  P('clouds', 'clouds', { target: 'half', depth: 'none' });
  P('cloudComp', 'cloudComp', { blend: 'premul', depth: 'none' });
  P('bloomPre', 'bloomPre', { target: 'half', depth: 'none' });
  P('bloomDown', 'bloomDown', { target: 'half', depth: 'none' });
  P('bloomUp', 'bloomUp', { target: 'half', depth: 'none', blend: 'add' });
  P('final', 'final', { target: 'ldr', depth: 'none' });
  P('fxaa', 'fxaa', { target: 'screen', depth: 'none' });
  Hooks.pipelines.forEach(f => f(P));
}
const FS = { count: 3 };     // 全螢幕三角形（不需頂點緩衝）
function setQuality(i, auto) {
  qAuto = !!auto; qLevel = clamp(i, 0, 3); Q = QUALITY[qLevel];
  Frame.dynScale = 1; Frame.w = 0; makeTargets();
  Shadows.resize && Shadows.resize();
  Terrain.clear();
  Hooks.late.forEach(f => f('quality'));
  UI.qualityLabel && UI.qualityLabel();
}
function frame() {
  requestAnimationFrame(frame);
  if (GFX.lost() || Frame.paused || GFX.inflight > 2) return;
  const tn = performance.now() * .001; let dt = Math.min(.1, tn - (Frame.last || tn)); Frame.last = tn;
  Frame.dt = dt; Frame.t += dt; Frame.n++;
  Frame.frameMs.push(dt * 1000); if (Frame.frameMs.length > 60) Frame.frameMs.shift();
  // 固定步長邏輯
  Frame.acc += dt; let steps = 0;
  while (Frame.acc >= FIXED_DT && steps < 5) { Hooks.update.forEach(f => f(FIXED_DT)); Frame.acc -= FIXED_DT; steps++; }
  if (steps >= 5) Frame.acc = 0;
  Sky.update(dt, Cam.pos[1]); Water.update(dt);
  Player.frameUpdate(dt);
  Input.endFrame();
  dynamicRes();
  makeTargets();
  Cam.matrices(Frame.w / Frame.h);
  render();
  UI.hud(dt);
}
// 動態解析度：維持目標幀率（自動模式時也會升降畫質）
function dynamicRes() {
  if (Frame.n % 30 !== 0 || Frame.frameMs.length < 30) return;
  const avg = Frame.frameMs.reduce((a, b) => a + b) / Frame.frameMs.length; Frame.fps = 1000 / avg;
  if (SETTINGS.autoRes) {
    const target = Input.touch ? 33 : 16.9;
    let s = Frame.dynScale;
    if (avg > target * 1.18) s = Math.max(.6, s - .06); else if (avg < target * .8) s = Math.min(1, s + .04);
    if (Math.abs(s - Frame.dynScale) > .01) { Frame.dynScale = s; }
    if (qAuto && Frame.n > 400) {
      if (avg > target * 1.6 && Frame.dynScale <= .62 && qLevel > 0) { setQuality(qLevel - 1, true); UI.toast('自動畫質：' + Q.name); }
      else if (avg < target * .55 && Frame.dynScale >= 1 && qLevel < 2) { setQuality(qLevel + 1, true); UI.toast('自動畫質：' + Q.name); }
    }
  }
}
function render() {
  Lights.begin();
  Hooks.lights.forEach(f => f());
  const terrList = Terrain.update(Cam.pos, Cam.planes);
  fillGlobals();
  GFX.setGlobals(0, G);
  GFX.begin();
  // 天空 LUT（每兩幀更新一次即可）
  if (Frame.n % 2 === 0 || Frame.n < 4) { GFX.pass({ target: RT.lut, clear: [0, 0, 0, 1] }); GFX.draw(PIPE.skyLut, FS, null, 1, null); }
  Shadows.render(terrList);
  // 不透明場景
  GFX.pass({ target: RT.hdr, clear: [0, 0, 0, 1], clearDepth: true, globals: 0 });
  for (const n of terrList) GFX.draw(PIPE.terrain, n.mesh, null, 1, null);
  Hooks.opaque.forEach(f => f());
  GFX.draw(PIPE.sky, FS, null, 1, null);
  // 折射用的場景複本
  GFX.copyTex(RT.hdr.color[0], RT.sceneC.color[0]); GFX.copyTex(RT.hdr.depth, RT.sceneD);
  GFX.pass({ target: RT.hdr, globals: 0 });
  Water.draw(PIPE.ocean, Cam.pos); Water.drawInland(PIPE.inland);
  Hooks.transparent.forEach(f => f());
  // 體積雲
  Frame.cloudsOn = Q.clouds && !Player.underwater;
  if (Frame.cloudsOn) {
    GFX.copyTex(RT.hdr.depth, RT.sceneD);
    GFX.pass({ target: RT.cloud, clear: [0, 0, 0, 0] }); GFX.draw(PIPE.clouds, FS, null, 1, null);
    GFX.pass({ target: RT.hdr }); GFX.draw(PIPE.cloudComp, FS, null, 1, null);
  }
  // Bloom
  const B = RT.bloom, nb = Q.bloom, ex = Sky.expo;
  GFX.pass({ target: B[0] }); GFX.draw(PIPE.bloomPre, FS, null, 1, new Float32Array([1 / Frame.w, 1 / Frame.h, ex, Player.underwater ? 1 : 0]), { tA: RT.hdr.color[0] });
  for (let i = 1; i < nb; i++) { GFX.pass({ target: B[i] }); GFX.draw(PIPE.bloomDown, FS, null, 1, new Float32Array([1 / B[i - 1].w, 1 / B[i - 1].h, 0, 0]), { tA: B[i - 1].color[0] }); }
  for (let i = nb - 1; i > 0; i--) { GFX.pass({ target: B[i - 1] }); GFX.draw(PIPE.bloomUp, FS, null, 1, new Float32Array([1 / B[i].w, 1 / B[i].h, .85, 0]), { tA: B[i].color[0] }); }
  GFX.pass({ target: RT.ldr }); const shaft = Player.underwater ? 0 : (Sky.sun[1] > -.06 ? .3 + .5 * Sky.dusk : .25) * (1 - Sky.wCur.cov * .6);  // 光束強度：暮光最強
  GFX.draw(PIPE.final, FS, null, 1, new Float32Array([.32, .38, 0, 0, shaft, 0, 0, 0]), { tA: RT.hdr.color[0], tB: B[0].color[0] });
  GFX.pass({ target: 'screen' }); GFX.draw(PIPE.fxaa, FS, null, 1, new Float32Array([1 / Frame.w, 1 / Frame.h, Q.fxaa, 0]), { tA: RT.ldr.color[0] });
  Hooks.late.forEach(f => f('render'));
  GFX.submit();
}
// 啟動：先試 WebGPU，不行就換新畫布改用 WebGL2
async function boot() {
  const cv0 = $('gl'); const errBox = $('err');
  const fail = m => { errBox.textContent += m + '\n'; console.error(m); };
  try {
    BOOT.progress(.02, '初始化繪圖引擎…');
    const forceGL = /gl2/.test(location.hash);
    if (navigator.gpu && !forceGL) { try { GFX = await createGfxGPU(cv0); } catch (e) { console.warn('WebGPU 無法使用，改用 WebGL2：' + (e && e.message || e)); GFX = null; } }
    if (!GFX) { const c = cv0.cloneNode(false); cv0.replaceWith(c); GFX = createGfxGL(c); }
    $('hRend').textContent = GFX.kind === 'webgpu' ? 'WebGPU' : 'WebGL2';
    const qs = location.hash.match(/q=(\d)/);
    if (qs) { qLevel = +qs[1]; qAuto = false; } else if (SETTINGS.quality >= 0) { qLevel = SETTINGS.quality; qAuto = false; } else { qLevel = guessQuality(GFX.kind); qAuto = true; }
    Q = QUALITY[qLevel];
    BOOT.progress(.05, '產生材質…'); await yieldFrame();
    makeTextures();
    RT.lut = GFX.rt({ w: 192, h: 108, color: ['rgba16f'] }); GFX.setGlobalTex('tSky', RT.lut.color[0]);
    GFX.setGlobalTex('tBones', GFX.tex({ w: 4, h: 4, fmt: 'rgba32f', data: new Float32Array(64), filter: 'nearest' }));
    BOOT.progress(.1, '生成地形…');
    await buildHeightGrid(p => BOOT.progress(.1 + p * .35, '生成地形… ' + Math.round(p * 100) + '%'));
    uploadHeightTex();
    BOOT.progress(.46, '建立水面…'); Water.init();
    Shadows.init();
    makeTargets();
    for (const f of Hooks.late) await f('init', p => BOOT.progress(.5 + p * .4));
    BOOT.progress(.92, '編譯著色器…'); await yieldFrame();
    makePipelines();
    Input.init($('gl')); UI.init();
    Player.init();
    Cam.matrices(Frame.w / Frame.h);
    // 開場就有熱鬧的生態：先把相機周圍（偏前方）的族群補滿，不要等每秒補一群
    for (let i = 0; i < 12; i++) Fauna.population();
    Terrain.prewarm(Cam.pos, Cam.planes, 60);
    // 先畫幾幀讓著色器編譯完成（植被也先產生相機附近的部分）
    Flora.unlimited = true;
    for (let i = 0; i < 3; i++) { Cam.matrices(Frame.w / Frame.h); render(); await yieldFrame(); }
    Flora.unlimited = false;
    if (GFX_ERR.length) fail(GFX_ERR.join('\n'));
    BOOT.progress(1, '完成。');
    const go = $('go'); go.disabled = false; go.textContent = '進入潘朵拉';
    go.onclick = () => { $('intro').classList.add('gone'); document.body.classList.add('started'); Frame.started = true; UI.start(); if (!Input.touch) $('gl').requestPointerLock && $('gl').requestPointerLock(); Audio3D.start(); };
    window.PANDORA_READY = true;
    requestAnimationFrame(frame);
  } catch (e) { fail('啟動失敗：' + (e && e.stack || e)); }
}
addEventListener('load', boot);
// 除錯：擷取目前畫面成 PNG（WebGPU 從 LDR 目標讀回；WebGL2 直接讀畫布）
// 測試用：不經 requestAnimationFrame 直接推進模擬（自動化測試在軟體繪圖環境下幀率極低時使用）
window.__step = function (n, dt = 1 / 30, keys) {
  if (keys) { Input.keys = new Set(keys); }
  for (let i = 0; i < n; i++) {
    Frame.dt = dt; Frame.t += dt; Frame.n++;
    for (let k = 0; k < Math.round(dt / FIXED_DT); k++) Hooks.update.forEach(f => f(FIXED_DT));
    Sky.update(dt, Cam.pos[1]); Water.update(dt); Player.frameUpdate(dt); Input.endFrame();
    Cam.matrices(Frame.w / Frame.h); Lights.begin(); Hooks.lights.forEach(f => f());
  }
};
window.__key = function (code) { Input.pressed.add(code); Input.keys.add(code); Player.action(code); };
window.__capture = async function () {
  const c = document.createElement('canvas'); c.width = Frame.w; c.height = Frame.h; const x = c.getContext('2d');
  if (GFX.kind === 'webgpu') {
    Frame.paused = true; await GFX.device.queue.onSubmittedWorkDone();
    Flora.unlimited = true; for (let i = 0; i < 4; i++) { Cam.matrices(Frame.w / Frame.h); render(); await GFX.device.queue.onSubmittedWorkDone(); } Flora.unlimited = false;
    const d = await GFX.readTex(RT.ldr.color[0]); for (let i = 3; i < d.length; i += 4) d[i] = 255; x.putImageData(new ImageData(d, Frame.w, Frame.h), 0, 0); Frame.paused = false;
  }
  else { await new Promise(r => requestAnimationFrame(r)); x.drawImage($('gl'), 0, 0, Frame.w, Frame.h); }
  return c.toDataURL('image/png');
};
addEventListener('resize', () => { if (GFX) makeTargets(); });
