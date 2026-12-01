/* ───────── ui：HUD（暫時版本） ───────── */
const UI = {
  init() {}, start() { ['hud', 'bar', 'compass', 'xhair', 'stats'].forEach(i => $(i).classList.remove('hide')); }, panelOpen() { return false; },
  toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), 1800); },
  hud(dt) { if (Frame.n % 10) return; $('hFps').textContent = Math.round(Frame.fps); $('hAlt').textContent = Math.round(Cam.pos[1]); $('hTime').textContent = Sky.timeStr(); $('hReg').textContent = regionName(Cam.pos[0], Cam.pos[1], Cam.pos[2]); $('stats').textContent = 'draws ' + GFX.stats.draws + ' · tris ' + (GFX.stats.tris / 1e6).toFixed(2) + 'M · terrain ' + Terrain.nodes.size + ' · ' + Frame.w + '×' + Frame.h; },
};
