/* ───────── audio：環境音效（Web Audio API，全部即時合成，不需要外部音檔） ─────────
   環境層：森林（蟲鳴與遠方鳥叫）、風（隨速度與高度）、海浪（靠近海岸）、瀑布與河流（依最近的瀑布距離）、雨、水下低頻。
   事件：生物叫聲（音高與體型成反比，巨獸是遠距低頻）、雷聲（依閃電距離延遲）、腳步、振翅、水花。
   空間：依方向做左右聲道定位、依距離衰減；相機在水下時總輸出經過低通濾波（高頻被水吸收）。
   瀏覽器自動播放限制：按下「進入潘朵拉」之後才建立 AudioContext。 */
const Audio3D = {
  ctx: null, master: null, lp: null, layers: {}, callT: 2, stepAcc: 0, flapPh: 0, started: false,
  start() {
    if (this.started) return; this.started = true;
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 18000;
    this.comp = c.createDynamicsCompressor(); this.master.connect(this.lp); this.lp.connect(this.comp); this.comp.connect(c.destination);
    this.setVolume();
    // 共用的噪聲緩衝（白噪聲與粉紅噪聲）
    const N = c.sampleRate * 3, wb = c.createBuffer(1, N, c.sampleRate), pb = c.createBuffer(1, N, c.sampleRate), w = wb.getChannelData(0), p = pb.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0; for (let i = 0; i < N; i++) { const x = Math.random() * 2 - 1; w[i] = x; b0 = .997 * b0 + x * .029; b1 = .985 * b1 + x * .032; b2 = .95 * b2 + x * .048; p[i] = (b0 + b1 + b2) * .55; }
    this.white = wb; this.pink = pb;
    const layer = (buf, type, f, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = .9 + Math.random() * .2; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.master); s.start(); return { g, fl }; };
    this.layers.wind = layer(this.pink, 'bandpass', 500, .6);
    this.layers.ocean = layer(this.pink, 'lowpass', 700, .5);
    this.layers.falls = layer(this.white, 'bandpass', 1400, .4);
    this.layers.rain = layer(this.white, 'highpass', 2500, .3);
    this.layers.forest = layer(this.white, 'bandpass', 5200, 3);       // 細碎的蟲鳴底噪
    this.layers.deep = layer(this.pink, 'lowpass', 120, .7);
    // 水下低頻（兩個略為失諧的正弦波）
    const dg = c.createGain(); dg.gain.value = 0; dg.connect(this.master); this.layers.drone = { g: dg };
    for (const f of [41, 43.3]) { const o = c.createOscillator(); o.frequency.value = f; const g = c.createGain(); g.gain.value = .5; o.connect(g); g.connect(dg); o.start(); }
  },
  setVolume() { if (!this.master) return; this.master.gain.setTargetAtTime(SETTINGS.muted ? 0 : SETTINGS.volume * .9, this.ctx.currentTime, .1); },
  set(name, v, tc = .4) { const L = this.layers[name]; if (L) L.g.gain.setTargetAtTime(Math.max(0, v), this.ctx.currentTime, tc); },
  // 空間化：回傳 [增益, 聲道位置 -1..1]
  spatial(p, ref) {
    const d = sub(p, Cam.pos), dist = len(d) + 1e-3;
    const pan = clamp(dot(scl(d, 1 / dist), Cam.r), -1, 1);
    return [clamp(ref / dist, 0, 1), pan * .85, dist];
  },
  voice(p, ref, build) {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const [gain, pan, dist] = this.spatial(p, ref); if (gain < .01) return;
    const out = c.createGain(); out.gain.value = gain; const pn = c.createStereoPanner ? c.createStereoPanner() : null;
    // 遠方的聲音高頻較少
    const air = c.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = clamp(20000 * Math.exp(-dist / 900), 400, 20000);
    if (pn) { pn.pan.value = pan; out.connect(pn); pn.connect(air); } else out.connect(air);
    air.connect(this.master);
    // 聲音傳播延遲（遠方巨獸與雷聲）
    build(out, c.currentTime + Math.min(dist / 343, 6));
  },
  // ── 生物叫聲：依體型決定音高、長度與音色 ──
  call(e) {
    const sp = e.sp, s = sp.size * e.scale, big = s > 25, uw = e.pos[1] < SEA;
    const base = clamp(1800 / Math.pow(s + .3, .75), 18, 3200) * (.85 + e.seed * .3);
    const ref = big ? 900 : clamp(s * 12, 8, 160);
    this.voice(e.pos, ref, (out, t0) => {
      const c = this.ctx, o = c.createOscillator(), g = c.createGain(), dur = big ? 2.5 + e.seed * 3 : .15 + Math.min(1.2, s * .12);
      o.type = big ? 'sawtooth' : sp.loco === 'fly' ? 'triangle' : 'sine';
      const f0 = base, f1 = base * (sp.ai === 'predator' || sp.ai === 'apex' ? .6 : big ? 1.25 : 1.4 + e.seed);
      o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur * .6); o.frequency.exponentialRampToValueAtTime(f0 * .9, t0 + dur);
      // 鳥類：快速的顫音
      if (sp.loco === 'fly' && !big) { const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 18 + e.seed * 20; lg.gain.value = base * .08; lfo.connect(lg); lg.connect(o.frequency); lfo.start(t0); lfo.stop(t0 + dur); }
      const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = big ? base * 6 : base * 4; if (uw) fl.frequency.value = Math.min(fl.frequency.value, 900);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(big ? .5 : .25, t0 + dur * .15); g.gain.exponentialRampToValueAtTime(.001, t0 + dur);
      o.connect(fl); fl.connect(g); g.connect(out); o.start(t0); o.stop(t0 + dur + .05);
      // 巨獸：疊一個低八度
      if (big) { const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.setValueAtTime(f0 / 2, t0); o2.frequency.exponentialRampToValueAtTime(f1 / 2, t0 + dur * .6); const g2 = c.createGain(); g2.gain.setValueAtTime(0, t0); g2.gain.linearRampToValueAtTime(.6, t0 + dur * .2); g2.gain.exponentialRampToValueAtTime(.001, t0 + dur); o2.connect(g2); g2.connect(out); o2.start(t0); o2.stop(t0 + dur + .05); }
    });
  },
  burst(p, ref, f, q, dur, vol, type = 'bandpass') {
    this.voice(p, ref, (out, t0) => { const c = this.ctx, s = c.createBufferSource(); s.buffer = this.white; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(.001, t0 + dur); s.connect(fl); fl.connect(g); g.connect(out); s.start(t0, Math.random() * 2); s.stop(t0 + dur + .05); });
  },
  thunder(delay) {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const t0 = c.currentTime + delay, s = c.createBufferSource(); s.buffer = this.pink; const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 180 + Math.random() * 200;
    const g = c.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1.2, t0 + .08); g.gain.exponentialRampToValueAtTime(.4, t0 + .8); g.gain.exponentialRampToValueAtTime(.001, t0 + 4 + Math.random() * 3);
    s.connect(fl); fl.connect(g); g.connect(this.master); s.start(t0); s.stop(t0 + 8);
  },
  splash(p, size) { if (this.ctx) this.burst(p, 40 + size * 10, 900, .6, .6 + size * .05, .8, 'lowpass'); },
  update(dt) {
    const c = this.ctx; if (!c) return;
    if (c.state === 'suspended' && Frame.started) c.resume();
    const cp = Cam.pos, uw = Player.underwater, gh = heightAt(cp[0], cp[2]), alt = cp[1] - Math.max(gh, SEA), e = Player.controlled();
    const spd = Player.speed(), b = biomeAt(cp[0], cp[2]), night = Sky.night;
    this.lp.frequency.setTargetAtTime(uw ? 650 : 18000, c.currentTime, .15);
    // 風：飛行速度、高度、天氣
    const wind = clamp(spd / 50, 0, 1) * (uw ? 0 : 1) * .5 + (uw ? 0 : clamp(alt / 600, 0, 1) * .12) + Sky.wCur.wind * .05;
    this.set('wind', wind, .3); this.layers.wind.fl.frequency.setTargetAtTime(300 + spd * 25, c.currentTime, .3);
    // 海浪：離海岸越近越大
    const coastD = Math.abs(cp[0] - coastX(cp[2]));
    this.set('ocean', uw ? 0 : clamp(1 - coastD / 900, 0, 1) * clamp(1 - alt / 400, 0, 1) * .35 * (.75 + .25 * Math.sin(Frame.t * .4)));
    // 瀑布
    const nf = Falls.nearest(cp); this.set('falls', nf ? clamp(nf.F.w * 18 / (nf.d + 20), 0, .5) * (uw ? .3 : 1) : 0);
    this.set('rain', Sky.wCur.rain * (uw ? .1 : .35) * (cp[1] < 1800 ? 1 : .2));
    // 森林底噪：夜晚蟲鳴較多
    this.set('forest', uw ? 0 : b[0] * clamp(1 - alt / 150, 0, 1) * (.02 + night * .05));
    this.set('deep', uw ? clamp(-cp[1] / 300, 0, 1) * .5 : 0); this.set('drone', uw ? .04 + clamp(-cp[1] / 400, 0, 1) * .08 : 0);
    // 偶發的生物叫聲：從附近個體中挑一個
    this.callT -= dt;
    if (this.callT <= 0) {
      this.callT = .6 + Math.random() * 2.5;
      const cand = Fauna.ents.filter(x => !x.dead && x !== e && dist3(x.pos, cp) < (x.sp.size > 25 ? 3000 : 250));
      if (cand.length) { const x = cand[Math.floor(Math.random() * cand.length)]; const quietNight = x.sp.ai === 'herd' && night > .6; if (!quietNight) this.call(x); }
      // 森林裡的遠方鳥叫
      else if (!uw && b[0] > .4 && Math.random() < .6) this.call({ sp: SPECIES.rilak, scale: 1, seed: Math.random(), pos: add(cp, [Math.random() * 200 - 100, 30, Math.random() * 200 - 100]) });
    }
    // 腳步與振翅（被操控的生物）
    if (e) {
      const sp = e.sp, s = sp.size * e.scale;
      if (sp.loco === 'walk' && !e.swimming && !e.air) {
        const hs = Math.hypot(e.vel[0], e.vel[2]); this.stepAcc += hs * dt;
        const stride = (sp.mv.stride || .8) * e.scale * (sp.id === 'human' ? 1 : .5);
        if (this.stepAcc > stride) { this.stepAcc = 0; const sand = flagAt(e.pos[0], e.pos[2]) & 8; this.burst(e.pos, 6 + s * 4, sand ? 1800 : 500 / Math.sqrt(s + .5) + 120, .8, .09 + s * .02, .25 + Math.min(.5, s * .05), sand ? 'highpass' : 'bandpass'); }
      }
      if (sp.loco === 'fly' && !e.perched && (e.flapK || 0) > .3) {
        this.flapPh += dt * (sp.mv.flap || 2) * (.6 + (e.flapK || 0) * .6);
        if (this.flapPh > 1) { this.flapPh = 0; this.burst(e.pos, 30 + s * 6, 300 / Math.sqrt(s) + 80, .7, .25 + s * .01, .5, 'lowpass'); }
      }
    }
  },
};
Hooks.update.push(dt => { if (!Audio3D.ctx) return; Audio3D.acc = (Audio3D.acc || 0) + dt; if (Audio3D.acc >= 1 / 30) { Audio3D.update(Audio3D.acc); Audio3D.acc = 0; } });
