# AI_HANDOVER — PANDORA 交接文件

給接手維護的人或 AI。描述目前架構、約定、物種資料、完成度與已知問題。內容以實際程式為準，若有出入請以程式碼為主並更新本文件。

**版本沿革**：曾有一版把 42 種生物、植物與地貌改成內嵌的 3D 素材（76 個 PGB 資產，index.html 71 MB），因檔案過大且畫面仍偏寫實白天，已撤回並封存在 `archive-v1-assets-71mb` 分支（commit `fceb562`）。目前版本全部程式生成，index.html 約 0.49 MB，美術方向改為以暮光與夜晚為主的夢幻發光世界（見第 3a 節）。

## 1. 建置與測試

- `python3 build.py`：把 `src/**/NN_*.js` 依數字排序串接，前後加上 `src/page/head.html`、`tail.html`，輸出單一 `index.html`。數字重複會報錯；JS 內不可出現 `</script`。
- 所有模組共用同一個 script 範圍（沒有 import）。**宣告順序很重要**：被其他模組在「載入時」使用的常數（例如 `VIN_*`、`Hooks`）必須放在較小編號的檔案。執行期才呼叫的函式則沒有順序限制。
- 自動化測試（開發時使用）：headless Chrome + Playwright，參數 `--enable-unsafe-webgpu --use-angle=swiftshader --use-webgpu-adapter=swiftshader --enable-features=Vulkan`。SwiftShader 很慢，用 `#q=1` 與 800×450 測試。
  - `window.__step(n, dt, keys)`：不經 requestAnimationFrame 直接推進模擬 n 步，`keys` 是按住的按鍵陣列（例如 `['KeyW','ShiftLeft']`）。
  - `window.__key(code)`：模擬按下一次按鍵（觸發 `Player.action`）。
  - `window.__capture()`：WebGPU 畫布在 headless 擷圖抓不到，這個函式直接讀回 LDR 目標並回傳 PNG data URL。
  - `window.PANDORA_READY`：載入完成旗標。

## 2. 繪圖架構

- `render/11_gfx_gpu.js`、`12_gfx_gl.js` 提供相同 API（`vbuf/ibuf/write/tex/writeTex/rt/pipe/pass/draw/copyTex/submit`）。先錄製、`submit()` 時一次執行。每個 draw 的小型參數（`dr`）放在 256 B 的環形 uniform 緩衝。
- 全域 uniform `G`（欄位見 `10_shaderlib.js` 的 `G_FIELDS`）、全域貼圖表 `GTEX`（`tNoise, tRock, tAtlas, tHeight, tBiome, tSky, tCaus, tShadow, tSceneC, tSceneD, tBones, tCloud`）。
- 著色器以 **PSL**（WGSL 子集）撰寫，`pslToGlsl` 轉成 GLSL ES 3.00。撰寫規則：
  - 變數一律標型別（`let x: f32 = ...`），浮點常數要有小數點。
  - 用 `select(a, b, cond)`，不要三元運算子；不要對 swizzle 指派（`v.xy = ...`）。
  - 取樣巨集：`T2 / T2L / T3L / TF / TFD / SHC / TSZ`。背面判斷 `FRONT_`。
  - 避免 WGSL 保留字當變數或欄位名稱（已踩過：`of`、`floor`、`filter`、`target`）。
- 深度：WebGPU 為 reverse-Z，WebGL2 為一般深度；`linZ()` 統一換算成線性距離。螢幕 UV 用 `ndc2uv()`（內含 `FLIPY`）。
- 繪製順序（`90_main.js` 的 `render()`）：`Hooks.lights`（含 `Fauna.prepare`）→ 天空 LUT → 陰影串接（`Hooks.shadow`）→ 地形與不透明物件（`Hooks.opaque`）→ 天空 → 複製場景色與深度 → 海洋、河湖、`Hooks.transparent`（瀑布、粒子）→ 半解析度體積雲 → Bloom → 色調映射 → FXAA。
- 擴充點 `Hooks`（`core/00_base.js`）：`pipelines, update(固定步長 1/60), opaque, shadow, transparent, lights, late('init' | 'quality' | 'render')`。

## 3. 世界

- 主世界 8192 m × 8192 m（`WORLD`），海平面 `SEA = 0`。高度場 1024²（8 m 間距）＋逐頂點細節噪聲；四元樹地形 LOD（葉節點 64 m，含裙邊）。
- 重要地點 `POI`（`world/30_layout.js`）：出生點、六足馬群、生命樹、湖、峽谷觀景點、浮空島中心、洞穴、珊瑚礁、深海溝、熱泉、花海、紅樹林。
- 浮空島、岩柱、海蝕柱、石拱、洞穴岩體：SDF 定義、Surface Nets 網格化（`terrain/33_features.js`），載入時先建粗網格，近距離再串流細網格。碰撞用 `World.sdf / sdfNormal / groundBelow`。部分島會緩慢漂移（`f.off`），島上植被、湖、瀑布都跟著位移。
- 雲海：浮空島中心半徑約 1450 m 內，高度 150–420 m。
- 瀑布（`water/42_falls.js`）：有湖的浮空島溢流成瀑布落入雲海；峽谷壁與山壁上的瀑布，底部有水霧粒子。

## 3a. 美術方向：暮光與夜晚的發光生態

使用者的目標是「檔案小、但夢幻華麗」，參考概念圖幾乎都是暮光／夜晚的霓虹生物發光場景。相關設計：

- **時間**（`atmosphere/40_sky.js`）：開場 17:54（日落前）；時間流速乘上 `pace = .45 + 1.9 × sstep(.12, .55, 太陽仰角)`，太陽高掛時快轉、暮光與夜晚放慢。`setMode()` 跳時段時把曝光歸零，下一幀直接採用目標曝光。
- **生物發光強度 `Sky.glow`**：太陽仰角低於約 13° 開始升起、日落約 75%、入夜 1，陰雨天至少 `cov × .3`。打包進 uniform `g.sunC.w`，所有發光（植物、生物、魚群、地表苔斑、發光沙灘、水面浪花、岩體礦脈、孢子粒子）都讀它；植物與生物著色器另有白天下限（約 0.3），白天也看得到一點發光。`Sky.night` 仍用在曝光、調色、音效與生態行為。
- **暮光 `Sky.dusk`** 打包進 `g.sun.w`：天空 LUT（`PROGS.skyLut`）裡做暮光調色（地平線桃粉、天頂藍紫、日落方向黃轉橘粉、反日方向粉紫光帶），因此天空、霧色、反射一致；CPU 端 `fogC` 也同步偏粉紫。低角度陽光少一點綠（不會整片變黃）。暮光曝光壓低 40%，夜晚壓低 72%，保留夜色讓發光成為主角。
- **夜晚**：行星反光 `moonC` 為 `.5 × 相位`；夜間環境光與霧帶青藍紫；天空 LUT 的行星散射只取 `moonC × 1.6`（太亮會讓夜空變灰白）；氣態巨行星亮度隨曝光遞減（`wash / (1 + expo × 8)`），夜晚不再過曝成白盤，行星本身改為藍白相間帶暖褐色帶。
- **植被配色**（`flora/51_scatter.js` 的 `PAL`）：樹冠青綠／藍綠／靛紫交錯，林下青、紫、洋紅、琥珀；草原與海岸保留黃綠與暖色。樹皮深紫褐（`barkCol`），樹幹與枝條有沿長度蜿蜒的發光細紋（`25_flora.js` 樹皮分支的 `vline`；注意 tube 的 uv.x 沿長度、uv.y 繞圓周）。
- **地表**（`shaders/21_terrain.js`）：深青草地、紫褐林床（借岩石紋理高頻做落葉明暗）；暮光後青紫兩色發光苔斑；夜晚水線附近的濕沙有藍色光點。**修正**：舊的岩石遮罩 `sstep(m.x - .18, m.x + .18, rh × .6 + .2 + …)` 在平地恆為 1，整片地面都被畫成淺色石灰岩；現改為 `sstep(.42, .62, m.x + (rh - .5) × .7)`。
- **後製**（`shaders/29_post.js`）：飽和度 1.2（暮光、夜晚再加），Bloom 門檻 0.78；新增**光束**：從每個像素朝太陽（夜晚為行星）對 Bloom 高亮做 24 點徑向取樣，每點限亮、只在太陽附近畫面範圍內出現，強度由 `90_main.js` 傳入（暮光最強，陰天減弱）。
- **孢子光點**（`fx/65_effects.js` 環境粒子 mode 2）：數量與亮度隨 `Sky.glow` 增加，四色（青綠、紫、洋紅、琥珀），中心亮外圈柔。
- **雲**：雲海超過約 2 km、積雲超過約 10 km 漸隱（遠處平視取樣太稀會變成方塊）；卷雲覆蓋略降。星雲改用投影座標（舊版 atan2 在正西方有接縫）。
- **截圖工具**：`tools/shots_tod.py`（出生點，依時段）、`tools/shots_views.py`（景觀視點 × 時段，可覆寫 yaw/pitch）、`tools/check_species.py`（傳送到物種附近）。headless SwiftShader 每秒不到一幀，切換時段後要等夠久，否則截到的可能是舊狀態的幀。

## 3b. 開場、族群密度與植被覆蓋（2026-12）

- **開場**：直接進入自由攝影機，位置在 `camera/68_camera.js` 的 `OPENING`（林中、望向浮空島與行星）；按 C 切回探索者。`Fauna.initialPopulation` 在開場視點正前方放一群發光角鹿、浮空水母與飛蛾；開機時先呼叫 12 次 `Fauna.population()` 把族群補滿。網址加 `#vp=1~9` 時改從指定視點開始。
- **族群**：各物種 `pop.n` 約為原本 2.5～3 倍；`population()` 有 65% 機率在相機前方的扇形區生成（離相機至少 `near[0] × .8`，避免憑空冒出），鳥群 20 群、魚群 29 群分布在浮空島、森林、草原、海岸、湖泊。生物繪製上限：每物種每 LOD 128 隻、骨頭貼圖 320 列。
- **生物細節**（`shaders/26_creature.js` 皮膚分支）：細部明暗噪聲、背側螢光雀斑（每隻分布不同、各自明滅）、所有材質的輪廓微光（隨 `glowK`）。
- **植被**：灌木、蕨類、燈籠花、捕食植物、夢幻花、火炬花、紫花、發光菌類改用 128 m 格（`dens` 仍以每 64² m 計），密度與距離拉高但繪製次數不暴增；草的距離 125～150 m；128 m 格同樣依畫質縮放距離。林床地表改為深青綠苔蘚夾紫色落葉斑，遠看是植被而不是裸土。
- 截圖工具 `tools/closeup.py`：傳送到物種最近個體並把相機放在側前方。

## 4. 生物系統

### 4.1 共用架構

- `SPECIES` / `SPECIES_LIST`（`fauna/61_species_land.js`、`62_species_airsea.js`）是物種註冊表。每個物種：

| 欄位 | 說明 |
|---|---|
| `id, name, en, cat, habitat, desc` | 識別與圖鑑資料（`cat` 對應圖鑑分類） |
| `size, span` | 體長、翼展（公尺），個體縮放 ±12% |
| `loco` | 移動方式：`walk / fly / swim / swimAir / drift / driftAir / hover` |
| `mv` | 移動參數（速度、轉向率、加速度、髖高、步幅、質量、是否兩棲…） |
| `pal` | 材質色盤：主色、腹色、翼膜色、發光色與強度、花紋種類、虹彩、透光、是否水母 |
| `rad` | 碰撞半徑 |
| `eye` / 自動算出的 `eyeL` | 第一人稱眼睛位置（`Fauna.eyeAnchor` 由頭骨附近的網格頂點自動計算） |
| `mount` | 騎乘鞍座位置（相對根骨） |
| `ride` | `'ground'` 或 `'air'`，可騎乘 |
| `ai` | 行為：`herd / predator / critter / amphib / flyer / apex / whale / skywhale / school / fish / drifter / insect` |
| `gait` | 步態相位表：`hex / quad / oct / biped` |
| `pop` | 族群：目標數量、群體大小、棲地、是否全域（巨獸） |
| `swarm` | `'fish'` 或 `'bird'`：主要以 GPU 群體呈現，化身時才產生單一實體 |
| `lod` | `d1` 換低模距離、`cull` 剔除距離 |
| `build(lod)` | 回傳 `{ rig, geo, R }`：骨架、蒙皮網格、建模中間資料（腿、翼、鰭鏈） |

- 骨架與蒙皮（`fauna/60_rig.js`）：綁定姿勢的骨頭軸向與模型座標一致（+z 前、+y 上）。`Pose` 存局部四元數，`solve()` 累積世界變換，`write()` 寫入 3×4 蒙皮矩陣。每隻可見個體占 `tBones` 一列（`MAXB=64` 骨、`BONE_ROWS=320` 列）。
- 建模器 `CB`：沿骨鏈掃掠身體（`sweep`）、剛性附件（`rigid`）、翼膜／鰭（`membrane`）。關節處的權重對稱混合，避免折痕。**membrane 的第二條邊若只有座標點（沒有骨頭名稱），權重會沿用第一條邊**（曾因此出現 NaN 骨頭索引，已修正）。
- 動畫（`animation/63_anim.js`）：步態相位＋腳掌鎖定＋兩骨 IK 貼地；振翅（下拍快上揚慢、頻率依體型）、滑翔、俯衝收翼、轉彎側傾；身體行進波（魚左右、鯨上下）；水母傘收縮與觸手延遲。實體上的動畫狀態欄位不可與 `e.sp`（物種）等核心欄位同名。
- 移動控制器（`physics/66_move.js`）：AI 與玩家共用，輸入是意圖 `e.in = { dir, speed, up, land, jump, boost, brake }`。`LOCO[loco] = { move, anim }`。
- 生態（`ecology/64_ecology.js`）：`Fauna.ents` 為世界中的實體。每秒維持相機周圍各物種的數量（依畫質 `Q.fauna`、日夜），遠離 1.9 km 後回收；全域巨獸不回收。遠方個體降低 AI 與動畫更新頻率。掠食者有潛行、追逐、進食、冷卻；草食獸群體移動、吃草、飲水、夜間休息、遇威脅逃跑；天空霸主會俯衝海面捕魚並驚散魚群；巨鯨定期浮上換氣、噴氣、偶爾躍出水面。被捕食的個體會被標記移除，族群系統會在視野外補充。
- 群體（魚群、暮光飛鳥群）：每群一個實例緩衝，個體位置在頂點著色器中由群心、隊形偏移與擺動算出，並避開掠食者或玩家。

### 4.2 已實作的物種（18 種＋玩家探索者）

| id | 名稱 | 移動 | 行為 | 騎乘 |
|---|---|---|---|---|
| hexsteed | 異星六足馬 | walk（六足） | herd | 地面 |
| tharel | 六足草食獸 | walk（六足） | herd | 地面 |
| sarnex | 森林獵獸 | walk（六足） | predator | 地面 |
| crab | 晶背蟹 | walk（八足） | critter | — |
| amphib | 河岸兩棲獸 | walk（四足，兩棲） | amphib | — |
| vaerun | 翼龍座騎 | fly | flyer | 飛行 |
| veltharon | 天空霸主（52 m 翼展） | fly | apex（全域） | — |
| rilak | 暮光飛鳥 | fly | 鳥群 | — |
| pollinator | 授粉飛蟲 | hover | insect | — |
| veilkhar | 海洋巨鯨（150 m） | swim | whale（全域） | — |
| nimbora | 雲海巨鯨（220 m） | swimAir | skywhale（全域） | — |
| lumenray | 光翼魟魚 | swim | school | — |
| reeffish | 虹彩礁魚 | swim | 魚群 | — |
| glassdrifter | 玻璃水母 | drift | drifter | — |
| nemeth | 浮空水母 | driftAir | drifter | — |
| neravi | 發光角鹿（四足、分枝發光長角、背脊螢光點） | walk（quad） | herd | — |
| korun | 重甲犀獸（四足、重疊背甲與發光甲縫、鼻角與額角） | walk（quad） | herd | — |
| glowmoth | 發光飛蛾（寬翅、發光眼斑、羽狀觸角；夜行，`noct: 1`） | hover（`mv.hz` 控制振翅頻率） | insect | — |
| human | 探索者（玩家） | walk（雙足、游泳、潛水） | — | — |

### 4.3 新增物種的步驟

1. 在 `61_` 或 `62_` 用 `regSpecies({...})` 註冊，`build(lod)` 用現有的 `leggedRig/leggedMesh`、`wingRig/wingMesh`、`swimRig`、`jellyBody` 或自寫 `Rig + CB`。
2. 選一個 `loco` 與 `ai`（或在 `Fauna.think` 新增一個行為分支）。
3. 設定 `pop.habitat`（`Fauna.habitatPoint` 支援：`forest, forestEdge, meadow, beach, shore, reef, reefDeep, ocean, flowers, islands, islandsAir`）。
4. 玩家控制、圖鑑、第一人稱眼睛位置、騎乘（若有 `ride` 與 `mount`）都會自動套用，不必修改其他系統。

## 5. 玩家（`controller/67_player.js`）

- 模式：`human`（步行、奔跑、跳躍、蹲下、水面游泳、Q 潛水）、`ride`（地面或飛行座騎）、`avatar`（化身任意實體）、`free`、`follow`（圖鑑自動跟隨）、`cine`（K，電影式漫遊）。
- 化身：被選中的實體 `ai=false`，由玩家意圖驅動同一套移動控制器；離開時恢復 AI。化身魚群或鳥群時從群體中「取出」一隻（群體隱藏一個個體），離開時放回。探索者在化身期間留在原地；返回時若化身附近有可站立地點則移到那裡，否則回到原位置。
- 座騎：探索者貼在座騎根骨的鞍座位置（使用當幀剛算好的姿勢，避免攝影機與騎手落後一幀）。飛行座騎需先停棲（Ctrl 減速貼近地面）才能下座騎。
- 攝影機：第一人稱眼睛位置依頭骨＋網格自動計算；近裁切面依體型調整（昆蟲 4 mm）。第三人稱有碰撞避障、平滑跟隨、距離依體型。

## 6. 介面、音效、粒子

- `ui/81_hud.js`：HUD、工具列（畫質切換會記在 localStorage）、指南針、準星提示、圖鑑（10 類；預覽用 CPU 蒙皮 + Canvas 2D 繪製世界中同一份網格與動畫）、世界地圖（點擊傳送）、設定。
- `audio/70_audio.js`：Web Audio 即時合成，按下「進入潘朵拉」才啟動。
- `fx/65_effects.js`：CPU 粒子池（水花、噴氣、塵土、草屑、氣泡、翼尖氣流、瀑布水霧）＋著色器內產生的環境粒子（雨、海中微粒、花粉／夜間孢子、熱泉）。

## 7. 完成度

依原始需求的開發階段，本輪目標是第 1～3 階段：

- 第 1 階段（引擎、連續天空陸地海洋、操作、碰撞、日夜、打包）：完成。WebGPU 與 WebGL2 都測過（SwiftShader 軟體繪圖）。
- 第 2 階段（地貌）：浮空島、石橋、瀑布、巨木森林與植被、峽谷、海岸、海洋、珊瑚礁、深海溝、洞穴岩體：完成第一版。
- 第 3 階段（代表性生物與操控）：15 種生物、步態與飛行／游動／漂浮動畫、第一與第三人稱、騎乘、任意生物化身：完成。
- 第 4～7 階段：部分完成（生態行為、音效、粒子、天氣已有基礎版本）。美術方向已依使用者要求重新定調為暮光／夜晚的發光世界（第 3a 節）；物種為精選的 18 種程式化生物（2026-12 加入發光角鹿、重甲犀獸、發光飛蛾），優先做精緻而非數量。

驗收流程（森林出生 → 六足馬 → 騎乘 → 峽谷 → 翼龍起飛 → 浮空島降落 → 化身天空霸主 → 海岸 → 海洋生物 → 珊瑚礁 → 深海 → 巨鯨 → 日落 → 夜間森林）的每一步都能在同一頁面內完成，已用自動化步進測試過各個轉換點。

## 8. 尚未完成

- 物種：需求表中的其餘物種尚未加入，包括 Rilak 以外的大部分空中生物（絲帶飛鳥、天空魟魚、峭壁獵鷹、骨甲獵獸、暗影翼獸、雷暴飛龍、天空巨龍）、地面的長頸森林巨獸、重甲犀獸、發光角鹿、掘地獸、森林泰坦、脊帆奔跑獸、樹冠攀爬獸、多足獵蟲、水晶甲蟲、藤蔓爬蟲、飛蛾；海洋的雷電海龍、礁岩巨獸、珊瑚巨龜、海洋獵食者、絲帶海馬等；**所有深海生物**。圖鑑中對應分類會顯示「尚未加入」。
- 植物：需求中的大部分植物已有模型；感應發光（腳步光波）有實作，捕食植物的開合動畫較簡單。
- 地貌：地下洞穴只有一處岩體洞穴與水晶；洞穴內地下湖未做。山脈表面仍偏平滑，缺少大型侵蝕細節。
- 天空：積雲近中距離仍偏塊狀（遠處已漸隱）。
- 花海高原：花朵密度與尺寸已提高，但仍不到概念圖「整片花海」的程度。
- 生物之間沒有互相碰撞（只與地形、岩體、水面碰撞）。
- 掠食成功時獵物直接消失，沒有捕捉動畫。
- 植物固定觀察視角以「前往觀察」（自由攝影機）實作，不是真正的化身。
- 效能：只在 SwiftShader（軟體）環境測試過功能，**沒有在實體顯示卡上量測幀率**，無法宣稱 1080p 60 FPS 或行動裝置 30 FPS 達標。畫質自動模式會依幀率升降。
- 觸控操作：按鈕與搖桿已實作，未在實機上測試。

## 9. 已知問題

- 第三人稱攝影機距離巨大生物很遠時，在水下會因能見度只剩模糊輪廓（水下能見度約 60–100 m）。
- 雲海範圍內的峽谷霧很濃。
- 浮空島在粗網格階段看起來像圓石，細網格串流完成後才有細節（約 1.1 km 內）。
- 圖鑑預覽為 Canvas 2D 平面著色，與遊戲內材質不同（只用來辨識外形與動作）。

## 10. 調整重點參數的位置

| 想調整 | 位置 |
|---|---|
| 畫質等級內容 | `core/01_quality.js` 的 `QUALITY` |
| 時間流速、天氣、曝光 | `atmosphere/40_sky.js` |
| 水下顏色與能見度 | `shaders/20_core.js` 的 `WSIG / WKD / waterTint / uwScatter` |
| 族群數量與棲地 | 各物種 `pop`、`ecology/64_ecology.js` 的 `population / habitatPoint` |
| 預設景觀視點 | `camera/68_camera.js` 的 `VIEWPOINTS` |
| 初始生物配置（驗收流程用） | `Fauna.initialPopulation` |
