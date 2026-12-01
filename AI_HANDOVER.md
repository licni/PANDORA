# AI_HANDOVER — PANDORA 交接文件

給接手維護的人或 AI。描述目前架構、約定、物種資料、完成度與已知問題。內容以實際程式為準，若有出入請以程式碼為主並更新本文件。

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
| `build(lod)` | 回傳 `{ rig, geo, R }`：骨架、蒙皮網格、建模中間資料（腿、翼、鰭鏈）；也可以直接 `return glbBuild(assetId, K)` 改用美術資產（見 4.1a） |
| `glb` | 選填，資產 id（純文件用途，`build()` 裡才是實際接到哪個資產） |

- 骨架與蒙皮（`fauna/60_rig.js`）：綁定姿勢的骨頭軸向與模型座標一致（+z 前、+y 上）。`Pose` 存局部四元數，`solve()` 累積世界變換，`write()` 寫入 3×4 蒙皮矩陣。每隻可見個體占 `tBones` 一列（`MAXB=64` 骨、`BONE_ROWS=320` 列）。
- 建模器 `CB`：沿骨鏈掃掠身體（`sweep`）、剛性附件（`rigid`）、翼膜／鰭（`membrane`）。關節處的權重對稱混合，避免折痕。**membrane 的第二條邊若只有座標點（沒有骨頭名稱），權重會沿用第一條邊**（曾因此出現 NaN 骨頭索引，已修正）。
- 動畫（`animation/63_anim.js`）：步態相位＋腳掌鎖定＋兩骨 IK 貼地；振翅（下拍快上揚慢、頻率依體型）、滑翔、俯衝收翼、轉彎側傾；身體行進波（魚左右、鯨上下）；水母傘收縮與觸手延遲。實體上的動畫狀態欄位不可與 `e.sp`（物種）等核心欄位同名。
- 移動控制器（`physics/66_move.js`）：AI 與玩家共用，輸入是意圖 `e.in = { dir, speed, up, land, jump, boost, brake }`。`LOCO[loco] = { move, anim }`。
- 生態（`ecology/64_ecology.js`）：`Fauna.ents` 為世界中的實體。每秒維持相機周圍各物種的數量（依畫質 `Q.fauna`、日夜），遠離 1.9 km 後回收；全域巨獸不回收。遠方個體降低 AI 與動畫更新頻率。掠食者有潛行、追逐、進食、冷卻；草食獸群體移動、吃草、飲水、夜間休息、遇威脅逃跑；天空霸主會俯衝海面捕魚並驚散魚群；巨鯨定期浮上換氣、噴氣、偶爾躍出水面。被捕食的個體會被標記移除，族群系統會在視野外補充。
- 群體（魚群、暮光飛鳥群）：每群一個實例緩衝，個體位置在頂點著色器中由群心、隊形偏移與擺動算出，並避開掠食者或玩家。

### 4.1a GLB 資產管線（取代手繪程序化建模）

使用者在檔案庫中提供了大量美術生物／植物／地貌資產（Blender 匯出的 `.glb`），比起純程式硬畫，直接用這批資產能大幅提升細節與可信度。整條管線：

1. **美術資產約定**：每個身體部位＝一個獨立物件（無骨骼蒙皮），物件原點（pivot）＝該部位的鉸接點。部位命名有固定慣例（同一批資產一致）：
   `Body`（軀幹，可能拆成多個子網格）、`legL10/29/48/67`＋`legR…`（左右腿，數字＝前後位置，越大越靠後；同一隻腳常見拆成 2 個子網格）、`wingL/wingR`（單段翼／鰭）、`wingL1/wingL-1`＋`wingR1/wingR-1`（雙段翼／鰭，1＝內段、-1＝外段）、`wingRearL/wingRearR`（四翅生物後翅）、`tail`、`tendril0..3`（觸手／觸鬚）、`claw-1/claw1`（左右鉗爪）。
2. **`tools/glb2pgb.py`**：Python 標準庫（`struct`/`json`，不依賴 `pygltflib`）直接剖析 glTF/GLB 二進位，把每個部位的頂點（量化成 u16 位置 / i8 法線 / u8 顏色）、材質（`baseColor`、`emissive`，含自訂 `extras.em` 發光倍率）打包成精簡的自訂二進位格式 **PGB1**（比原始 `.glb` 小約 47～51%）。產物放在 `assets/pgb/{fauna,flora,terrain}/*.pgb`。
3. **`build.py`**：把所有 `.pgb` 檔 base64 編碼後內嵌成 `window.PGB_DATA = { id: base64 }`，插在 `head.html` 之後、所有編號模組之前。沒有外部檔案、不連網（仍符合單一 HTML 檔要求）。
4. **`fauna/69_glb.js`**：執行期解碼器＋建模器。
   - `pgbParse(id)`：解碼 PGB1 成每個部位的 `{name, pivot, emissive, pos, nrm, col, idx}`（解碼結果依 id 快取，因為 `Fauna.init()` 每個物種會呼叫兩次 `build(lod)`）。
   - `glbBuild(id, K)`：**不另外做一套渲染管線**——每個部位＝綁在一根骨頭、蒙皮權重 100% 的剛性網格，直接重用既有的 `Rig / Pose / creature` 蒙皮著色器（`CB.rigid()` 的「模型絕對座標」慣例）。`K` 是縮放係數，由資產原始尺寸（約 1～4 單位，與物種無關）換算成物種實際 `size`／`span`。**同名部位（例如 `Body` 常被拆成多個子網格、單腳的腿部＋蹄部兩個子網格）會共用同一根骨頭**——用 `rig.i(name)` 檢查是否已存在，存在就重用，不會每個子網格各自建一根骨頭；這是已修正過的 bug（見下方「已知問題」），否則同一隻腳的兩截網格會在動畫時各自獨立旋轉而裂開，腿對數統計也會被重複計算的部位污染，連帶讓步態（hex/oct…）判斷錯誤。
   - 依部位名稱正則自動分類出 `R.legs/R.wings/R.tail/R.tendrils/R.claws`，並由腿對數推出 `R.gait`。**完全不需要任何每物種的動畫標記（例如原本設想的 manifest `family` 欄位）**——命名慣例已經自描述。
5. **`animation/63_anim.js` 的 `Anim.glbPuppet(e, sp, dt)`**：單一泛用動畫函式，依 `R` 偵測到的部位角色，用簡單的相位累加器驅動：單鉸腿部擺動（依 `GAIT_OFF` 相序）、翅膀／鰭拍動或划動（依 `sp.loco` 是否為飛行判斷拍動 vs 游動波形，雙段翼外段相位落後）、尾巴擺動、觸手脈動延遲波、鉗爪待機抖動。重用引擎既有的 `e.gp/e.fp/e.swp/e.jp` 相位欄位，玩家與 AI 共用同一套邏輯，不會有重複程式碼。
6. **`physics/66_move.js` 的 `LOCO[*].anim`**：若 `sp.glb` 存在就呼叫 `Anim.glbPuppet`，否則走原本的程序化動畫（`Anim.legged/flyer/swim/drift/hover`）。`Move.*` 物理函式完全不需要修改（與骨架表示法無關）。
7. **`shaders/26_creature.js`**：新增材質類別 `aux.x == 15`（GLB 資產剛體部位）：`albedo = 頂點色`（解碼時已烘焙成 baseColor×頂點色）、自發光＝`aux.yzw`（部位的 emissive 顏色）乘上既有的畫面發光脈動／日夜係數。

目前 13 個既有物種已改用資產（見下表 `資產` 欄），其餘保留純程序化（`crab`、`pollinator`、`human`——`pollinator` 是依使用者指示要保留程式畫的「小飛蟲」、`human` 是玩家本體）。另有 29 個規格表中尚未實作的物種已有對應資產（`thalor, karveth, skydragon, gravethorn, shadowkel, thraesk, veyrath, korun, neravi, urrik, titan, sailback, crawler, beetle, moth, stormdrake, reefstrider, coralbastion, tharak, crystalcrab, ribbonfish, nayra, kelith, zherel, lurserpent, ceph, ventcrab, abyssjelly, sylath`），尚待加入 `regSpecies`（見第 8 節）。花卉／地貌資產（12＋22 個）已轉成 `.pgb` 並內嵌，但**尚未**接到 `flora/50_models.js`／`terrain/33_features.js` 的擺放系統——那是另一條路徑（多半是靜態單件道具，用散佈／實例化而非逐實體骨架），本輪未完成。

### 4.2 已實作的物種（44 種＋玩家探索者）

| id | 名稱 | 移動 | 行為 | 騎乘 | 資產 |
|---|---|---|---|---|---|
| hexsteed | 異星六足馬 | walk（六足） | herd | 地面 | direhorse |
| tharel | 六足草食獸 | walk（六足） | herd | 地面 | tharel |
| sarnex | 森林獵獸 | walk（六足） | predator | 地面 | sarnex |
| crab | 晶背蟹 | walk（八足） | critter | — | （程序化） |
| amphib | 河岸兩棲獸 | walk（四足，兩棲） | amphib | — | amphi |
| vaerun | 翼龍座騎 | fly | flyer | 飛行 | vaerun |
| veltharon | 天空霸主（52 m 翼展） | fly | apex（全域） | — | veltharon |
| rilak | 暮光飛鳥 | fly | 鳥群 | — | rilak |
| pollinator | 授粉飛蟲 | hover | insect | — | （程序化，依指示小飛蟲維持程式畫） |
| veilkhar | 海洋巨鯨（150 m） | swim | whale（全域） | — | veilkhar |
| nimbora | 雲海巨鯨（220 m） | swimAir | skywhale（全域） | — | nimbora |
| lumenray | 光翼魟魚 | swim | school | — | lumenray |
| reeffish | 虹彩礁魚 | swim | 魚群 | — | reefstalker |
| glassdrifter | 玻璃水母 | drift | drifter | — | glassdrifter |
| nemeth | 浮空水母 | driftAir | drifter | — | nemeth |
| thalor | 天空魟魚 | fly | flyer | — | thalor |
| karveth | 峭壁獵鷹 | fly | predator | — | karveth |
| skydragon | 天空巨龍（53 m 翼展） | fly | apex（全域） | — | skydragon |
| gravethorn | 骨甲獵獸 | fly | predator | — | gravethorn |
| shadowkel | 暗影翼獸 | fly | predator | — | shadowkel |
| thraesk | 雷暴飛龍（90 m） | fly | apex（全域） | — | thraesk |
| glowmoth | 發光飛蛾 | fly | insect | — | moth |
| sylath | 絲帶飛鳥 | fly | flyer | — | sylath |
| veyrath | 長頸森林巨獸 | walk（六足） | herd | — | veyrath |
| korun | 重甲犀獸 | walk（四足） | herd | — | korun |
| neravi | 發光角鹿 | walk（四足） | herd | — | neravi |
| urrik | 掘地獸 | walk（四足） | critter | — | urrik |
| titan | 巨型森林泰坦（30 m） | walk（六足） | herd | — | titan |
| sailback | 脊帆奔跑獸 | walk（四足） | herd | — | sailback |
| crawler | 樹冠攀爬獸 | walk（六足） | critter | — | crawler |
| forestbug | 多足森林獵蟲 | walk（六足） | insect | — | beetle |
| reefstrider | 礁岩巨獸 | walk（六足，兩棲） | critter | — | reefstrider |
| coralbastion | 珊瑚巨龜（48 m） | walk（六足，兩棲） | herd | — | coralbastion |
| crystalcrab2 | 水晶背甲蟹（大型） | walk（八足，兩棲） | critter | — | crystalcrab |
| ventcrab | 熱泉甲殼獸 | walk（八足，兩棲） | critter | — | ventcrab |
| nayra | 遠洋魟魚 | swim | school | — | nayra |
| stormdrake | 雷電海龍（55 m，全域） | swim | apex（全域） | — | stormdrake |
| tharak | 海洋獵食者 | swim | predator | — | tharak |
| ribbonfish | 絲帶海馬 | swim | school | — | ribbonfish |
| kelith | 共生魚群（小群） | swim | school | — | reefstalker |
| zherel | 管水母群 | swim | drifter | — | zherel |
| lurserpent | 誘光深海蛇 | swim | predator | — | lurserpent |
| ceph | 翼膜頭足獸 | drift | drifter | — | ceph |
| abyssjelly | 深淵水母 | drift | drifter | — | abyssjelly |
| human | 探索者（玩家） | walk（雙足、游泳、潛水） | — | — | （程序化，玩家本體） |

全域巨獸（`skydragon`、`thraesk`、`stormdrake`）比照 `veltharon`／`veilkhar`／`nimbora` 的模式：不經 `Fauna.population()` 週期性補怪（該函式對 `pop.global` 的物種直接跳過），而是在 `Fauna.initialPopulation()` 用固定次數的 `this.spawn(...)` 呼叫明確生成；`pop.habitat` 欄位（如 `'sky'`）在這種情況下只是標示性文字，`Fauna.habitatPoint()` 不支援、也不需要支援這個鍵名。`kelith` 原規劃用既有的兩種硬編碼 GPU 實例化魚群／鳥群系統（`Fauna.swarms`，只認得 `reeffish` 與 `rilak` 兩種寫死的種類，`sp.swarm` 欄位其實只影響 HUD 文字，不會註冊新的群體種類），故改為用一般族群迴圈＋`ai:'school'`、較小的 `pop.n` 來實作，而非真正的大規模蟲群。

### 4.3 新增物種的步驟

**用資產**（優先，見 4.1a）：
1. 確認 `assets/pgb/fauna/<id>.pgb` 存在（`tools/glb2pgb.py` 轉換出來的）。
2. 量測資產原始尺寸（bounding box）算出 `K = 物種size或span / 資產對應軸長`（一般生物用 Z 軸長度對應 `size`；純觸手型生物如水母／頭足類用 Y 軸高度，因為牠們沒有「身長」這個概念）。
3. `regSpecies({ ..., glb: '<id>', build(lod) { return glbBuild('<id>', K); } })`。
4. 檢查 `mount`（座騎鞍座）、`rad`（碰撞半徑）等與模型絕對座標相關的欄位——換了新資產後原本針對程序化網格調的數值幾乎一定要重新估算（新資產的座標尺度、比例都不同）。

**純程序化**（僅限小型點綴生物，例如小飛蟲／螢光小飛蚊）：
1. 在 `61_` 或 `62_` 用 `regSpecies({...})` 註冊，`build(lod)` 用現有的 `leggedRig/leggedMesh`、`wingRig/wingMesh`、`swimRig`、`jellyBody` 或自寫 `Rig + CB`。
2. 選一個 `loco` 與 `ai`（或在 `Fauna.think` 新增一個行為分支）。
3. 設定 `pop.habitat`（`Fauna.habitatPoint` 支援：`forest, forestEdge, meadow, beach, shore, reef, reefDeep, ocean, flowers, islands, islandsAir`）。
4. 玩家控制、圖鑑、第一人稱眼睛位置、騎乘（若有 `ride` 與 `mount`）都會自動套用，不必修改其他系統（不論資產或程序化）。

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
- 第 4 階段（完整生物圖鑑）：44 種生物＋玩家已全部註冊（詳見 4.2），涵蓋需求表中規劃的所有空中、地面、淺海、遠洋、深海物種；僅小型飛蟲／螢光飛蚊維持程式畫，其餘全數改用美術資產。
- 第 5～7 階段：部分完成（生態行為、音效、粒子、天氣已有基礎版本；效能與長時間穩定性未在實體硬體上測試，見第 8 節）。
- 資產管線（見 4.1a）：44 種物種中 42 種已改用使用者提供的美術資產（PGB 格式、內嵌打包），取代原本的程序化硬畫（`crab`、`pollinator`、`human` 維持程序化）；全部 42 種皆已用 headless 測試逐一傳送到附近個體檢查過不會壞（無 console 錯誤、無渲染程序崩潰）。花卉／地貌資產已轉檔內嵌但尚未接上擺放系統（見第 8 節）。

驗收流程（森林出生 → 六足馬 → 騎乘 → 峽谷 → 翼龍起飛 → 浮空島降落 → 化身天空霸主 → 海岸 → 海洋生物 → 珊瑚礁 → 深海 → 巨鯨 → 日落 → 夜間森林）的每一步都能在同一頁面內完成，已用自動化步進測試過各個轉換點。

## 8. 尚未完成

- 物種：需求表中規劃的物種已全數加入 `regSpecies`（見 4.2，共 44 種＋玩家）。尚未實作的是數值微調與行為細節的持續打磨：例如 `zherel`（管水母群）目前用 `loco:'swim'` 搭配一般游動移動，尚未做出真正「隨海流被動漂移」的鏈狀群體行為；多數新物種的 `mv`／`pop` 數值是依體型與描述推算的合理預設值，尚未經過大量實機遊玩逐一微調手感。
- 植物：需求中的大部分植物已有程序化模型；感應發光（腳步光波）有實作，捕食植物的開合動畫較簡單。另外使用者提供了 12 個植物與 22 個地貌（巨木、岩柱、瀑布、殘骸、拱門等）美術資產，已轉成 `.pgb` 並內嵌在 `index.html`，**但尚未接上任何擺放／渲染系統**——這些多半是靜態單件道具，需要的是散佈／實例化路徑（`flora/50_models.js`／`51_scatter.js`、`terrain/33_features.js`），跟逐實體骨架蒙皮的生物管線（4.1a）不是同一套，本輪未實作。另有約 150 個「Environment_Atlas」雜項場景道具尚未下載／使用，留待後續視需要再取用。
- 地貌：地下洞穴只有一處岩體洞穴與水晶；洞穴內地下湖未做。山脈表面仍偏平滑，缺少大型侵蝕細節。
- 天空：積雲遠看偏塊狀；雲海邊緣從遠處看像一道牆。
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
