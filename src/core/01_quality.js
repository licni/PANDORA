/* ───────── 畫質與設定 ─────────
   四檔畫質＋自動。每一檔決定：渲染解析度、地形精細度、植被密度、生物數量、陰影、遠景距離、粒子、後製、雲。 */
const QUALITY = [
  { name: '低', scale: .62, terrLod: 1.4, terrRes: 32, flora: .32, grass: .25, fauna: .45, shadow: 1024, cascades: 1, shadowDist: 160, view: 9000, particles: .3, bloom: 3, clouds: 0, cloudSteps: 0, fxaa: 1, featRes: .55, ssr: 0, godrays: 0, fish: .3 },
  { name: '中', scale: .8, terrLod: 2.0, terrRes: 48, flora: .6, grass: .55, fauna: .7, shadow: 2048, cascades: 2, shadowDist: 380, view: 14000, particles: .6, bloom: 4, clouds: 1, cloudSteps: 20, fxaa: 1, featRes: .75, ssr: 0, godrays: 1, fish: .6 },
  { name: '高', scale: 1, terrLod: 2.6, terrRes: 64, flora: 1, grass: 1, fauna: 1, shadow: 2048, cascades: 3, shadowDist: 900, view: 20000, particles: 1, bloom: 5, clouds: 1, cloudSteps: 36, fxaa: 1, featRes: 1, ssr: 1, godrays: 1, fish: 1 },
  { name: '極致', scale: 1, terrLod: 3.4, terrRes: 64, flora: 1.6, grass: 1.8, fauna: 1.35, shadow: 4096, cascades: 4, shadowDist: 1800, view: 30000, particles: 1.6, bloom: 6, clouds: 1, cloudSteps: 64, fxaa: 1, featRes: 1.35, ssr: 1, godrays: 1, fish: 1.6 },
];
const SETTINGS = (function () {
  const d = { quality: -1, volume: .7, muted: false, shake: true, fov: 70, invertY: false, sens: 1, autoRes: true, collideFree: true };
  try { const s = JSON.parse(localStorage.getItem('pandora.settings') || '{}'); Object.assign(d, s); } catch (e) { }
  d.save = function () { try { const o = {}; for (const k in this) if (typeof this[k] !== 'function') o[k] = this[k]; localStorage.setItem('pandora.settings', JSON.stringify(o)); } catch (e) { } };
  return d;
})();
let Q = QUALITY[2], qLevel = 2, qAuto = true;
// 依裝置猜測起始畫質（自動模式）：行動裝置→低，WebGL2 後備→中，WebGPU 桌機→高
function guessQuality(kind) {
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 820);
  if (mobile) return 0;
  return kind === 'webgpu' ? 2 : 1;
}
