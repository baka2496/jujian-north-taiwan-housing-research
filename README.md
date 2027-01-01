# 居鑑 JuJian — 北台灣新建案地圖研究與比較平台

![Next.js](https://img.shields.io/badge/Next.js-React_%2B_TypeScript-000000?logo=nextdotjs&logoColor=white)
![Map](https://img.shields.io/badge/Map-Google_Maps_%2F_OpenStreetMap-396CB2)
![Cloudflare Workers](https://img.shields.io/badge/Deploy-Cloudflare_Workers-F38020?logo=cloudflare&logoColor=white)
![Projects](https://img.shields.io/badge/收錄建案-北北桃竹_3%2C412_案-10B981)

> **看房前先做功課：把內政部實價登錄、預售屋備查、區域餘屋供給、可追溯品質查核證據、周邊生活機能評分與自住持有稅費試算放在同一張互動地圖上跨區比較；查不到的資料一律標「資訊不足」，絕不把缺漏當作沒問題。**

🌐 **線上公開體驗站**：[jujian-north-taiwan.baka9881.workers.dev](https://jujian-north-taiwan.baka9881.workers.dev)（備用站：[jujian-north-taiwan.baka0406.chatgpt.site](https://jujian-north-taiwan.baka0406.chatgpt.site) 需 ChatGPT 登入）

![居鑑：依預算、室內坪數與車程篩選北北桃竹新建案](public/og.png)

## 線上實機畫面預覽

| 依預算與條件找房（即時估算總價＋定位準確度標示） | 北台灣互動地圖與行政區／生活圈總覽 |
| :---: | :---: |
| ![居鑑條件篩選畫面](docs/preview-home.png) | ![居鑑地圖區塊房價畫面](docs/preview-map.png) |

## 這個平台解決什麼看房痛點？

| 核心功能 | 實際怎麼幫助買房決策 |
| --- | --- |
| **北北桃竹 3,412 案跨區比較** | 涵蓋台北、新北、桃園、新竹市、新竹縣，並獨立拆分林口與機捷 A7 生活圈，最多可將 3 個建案跨頁並列比較。 |
| **官方實價登錄與區域供給** | 整合內政部實價登錄成交樣本與待售新成屋統計；明確區分樣本期間，並將區域餘屋與個案銷售率分開判讀。 |
| **可追溯品質證據，不誤導評分** | 漏水瑕疵與定型化契約查核分開記錄並附原始來源連結；目前只完成 42 案、找到 7 筆契約查核，其餘標示尚未查核；**沒查到資料一律標「資訊不足」**，不硬壓成單一虛幻總分。 |
| **同樣的房子，現在比以前便宜多少錢** | 不看會被樓層和坪數影響的平均單價；近一年每一筆成交，都只和半年以前同樣大小、樓層差不多的成交比，直接寫出每戶便宜或貴多少萬，可以篩選、排序，並列出每一筆怎麼比。 |
| **路線時間生活機能＋持有成本試算** | 依實際路網評估周邊 10 類設施便利度，並估算自住常態支出（管理費、房屋稅與地價稅）。 |
| **租房：官方招租＋租金行情＋資格粗估** | 列出社會住宅招租的截止日與分級租金（中央和新北市自辦）、臺北市包租代管的招租中房源、五縣市包租代管找誰問；住哪裡、幾個房間，按兩下就看到房子和這裡一個月大概多少錢；資格一題一題按，不用打字。 |
| **安全增量更新與歧義保護** | 每次更新自動核對官方 CSV，遇到改名、欄位錯位或身分衝突會停下交給人工審核，絕不盲目覆寫既有查核證據。 |

## 資料更新與驗證管線

```mermaid
flowchart LR
    SRC["官方來源
內政部預售備查 / 實價登錄 / 餘屋 / NLSC 路口 / OSM"] --> PIPE["安全增量更新管線
scripts/update-all.mjs"]
    MANUAL["人工審核資料
品質查核證據 / 門牌座標覆寫"] --> PIPE
    PIPE --> CHECK["跨檔一致性驗證
npm run data:check + test"]
    CHECK -->|"全數通過"| WEB["Next.js 互動清單與地圖
(Cloudflare Workers)"]
    CHECK -->|"任一步驟失敗"| ROLLBACK["整批還原 processed 資料
避免發布損壞版本"]
```

---

### English Overview

JuJian is a housing research platform for new residential projects in Northern Taiwan (Taipei, New Taipei, Taoyuan, Hsinchu County & Hsinchu City, with dedicated Linkou and Airport MRT A7 subregions), combining official project records, registered transaction prices, regional housing supply, nearby amenities, traceable quality evidence, and estimated owner-occupier holding costs.

## What the Project Does

- Opens with a scannable project list; city, district and unit price are the primary filters.
- Keeps geographic breadcrumbs and result counts visible, with optional map browsing and progressive zoom levels.
- Preserves filters, comparison selections and view scroll positions when switching between list and map; pagination returns to the result heading.
- Shows whether the official record includes a first-registration date; a missing date is not presented as proof that a project is still presale.
- Shows official registered transaction prices and regional price comparisons.
- Presents Ministry of the Interior unsold-new-home statistics as regional supply context.
- Reviews traceable quality evidence without treating missing records as proof that no problem exists.
- Scores nearby amenities using route time and the number of nearby choices.
- Estimates recurring owner-occupier costs, including management fees, house tax, and land value tax.
- Supports side-by-side project comparison.

## Product Principles

- Every negative claim should be traceable to a source.
- Missing data means **insufficient information**, not **no problem**.
- Contract inspections are not presented as evidence of construction quality.
- Regional unsold-home figures are not interpreted as the sales rate of an individual project.
- Estimated project locations are clearly distinguished from verified locations.
- Price, quality, convenience, recurring cost, and data confidence remain separate instead of being collapsed into one misleading score.

## Data Sources

The project currently uses or references data from:

- Ministry of the Interior real-estate transaction and presale-project datasets
- Ministry of the Interior regional unsold-new-home statistics
- New Taipei City open data
- National Land Surveying and Mapping Center services
- OpenStreetMap contributors
- Official administrative inspection records and source links

Source coverage and publication schedules vary. The interface displays the relevant scope, date, confidence, and limitations wherever possible.

## Updating the Data

On Windows, double-click `更新建案資料.cmd` in the project root. The update pipeline will:

1. Download the latest official presale-project records and detect new or changed projects.
2. Refresh Linkou/A7 historical transactions and current-quarter transactions for the five configured cities/counties.
3. Preserve reviewed amenity results and initialize new projects as unavailable; use `--amenities` to match explicit two-road addresses against the official NLSC intersection API, then refresh POI and routes for reviewed `amenityEnabled` regions.
4. Rebuild quality evidence while preserving manually reviewed records.
5. Rebuild regional housing-supply data.
6. Validate that project, price, location, amenity, quality, and supply datasets remain synchronized.

After an update, review `data/processed/update-report.json` before publishing. Running the local update does not deploy the production site; merging to `main` does.

### Safe Update Rules

- A new project is added automatically only when its official identity can be matched unambiguously.
- Existing projects are not deleted just because they are temporarily absent from a new source release.
- Renames, multiple matches, and identity conflicts are reported for manual review instead of being overwritten.
- Manual location overrides in `data/manual/location-overrides.json` take priority over automated geocoding.
- Reviewed quality events, source progress, and review dates are preserved.
- Older candidates outside the initial catalogue are kept in `historicalBacklog` instead of being inserted all at once.

### Updating Regional Housing Supply

Regional supply has a single maintainable source file:

```text
data/manual/regional-supply-source.json
```

After updating the official quarterly values and source metadata, run:

```bash
npm run data:supply
```

The generator chooses current district-level data when available and falls back to county or city data with an explicit scope label when the official release does not publish an exact district value.

## Development

### Requirements

- Node.js 22.13 or later
- npm

### Setup

```bash
npm install
npm run dev
```

### Validation

```bash
npm run data:check
npm run lint
npm test
```

`npm test` builds the production application and runs the rendered-output and data-integrity tests.

### Main Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local development server |
| `npm run build` | Create a production build |
| `npm run data:update` | Run the complete safe data-update pipeline |
| `npm run data:supply` | Rebuild regional housing-supply data |
| `npm run data:commute` | Recompute car travel times to the commute destinations (resumable) |
| `npm run data:client` | Split the processed data into the light browser files (runs automatically before dev, build and typecheck) |
| `npm run data:blocks` | Rebuild the map blocks from official village boundaries (only when re-cutting blocks) |
| `npm run data:check` | Validate processed datasets and cross-file consistency |
| `npm run lint` | Run ESLint |
| `npm test` | Build and run the automated test suite |

## Project Structure

```text
app/                 Application UI and interactive map
data/manual/         Human-reviewed inputs and overrides
data/processed/      Generated datasets consumed by the site
scripts/             Data ingestion, enrichment, generation, and validation
tests/               Rendered-output and data-integrity tests
.openai/hosting.json Site hosting metadata
```

## Current Scope and Limitations

- The catalogue contains 3,412 identifiable residential projects from the available official snapshot in 7 regions and 5 cities/counties; it is not a complete Northern Taiwan database.
- Some locations are approximate when an exact parcel or official address cannot be safely matched.
- Amenity scores depend on available OpenStreetMap data and stored route results.
- Quality evidence is limited to records that can be traced and responsibly attributed.
- The holding-cost calculator is an estimate for owner-occupiers, not a tax assessment.
- Transaction prices are historical registered transactions, not current asking prices or appraisals.

JuJian is a research and comparison tool. It does not replace a professional building inspection, legal review, tax assessment, appraisal, or on-site investigation.


## 全量分區目錄：維護與驗證（資料截至 2026-12-25）

### 已完成與資料範圍

- 3,412 案：林口 101、A7 42、桃園其他 1,224、新北其他 701、新竹市 262、新竹縣 488、臺北市 594。原有人工證據完整保留。
- 取消 12 案首批上限、20 戶最低門檻及最新備查日期限制；797 案為少於 20 戶的小型住宅，也能搜尋及比較。
- 使用 2026-12-25 下載的官方 CSV，**不是即時的市場全集**。來源本身未提供發布日期時保留 null；匯入日期不能取代發布日期。來源檔雜湊記錄於更新報告 `sourceManifest`。
- 全目錄有 2,847 案成交樣本，取自 110 年第 1 季到 115 年第 3 季的內政部成交檔，加上過去各期與本期（110 年第 2 季缺新竹市檔；林口另用新北市開放資料補內政部沒有的舊成交）。各案樣本期間不同，不可直接當作同期市場漲跌比較。
- 原 42 案品質查核與 7 筆契約查核證據均保留；目前 3,028 案有個別門牌、道路或路口參考點，並都完成生活機能路線評估；其中 457 案對到官方路口等可信位置，2,571 案是門牌或道路概略位置，分數標為估算。未完成定位或機能評估者明確標為待補，不以缺資料判為無漏水或不便利。
- 官方來源共 3,436 筆具名住宅候選，3,412 案收錄，84 筆身分歧義待核對；另有 7 筆既有建案在這次來源中找不到，保留於更新報告供人工處理，未自動刪除。
- 列表每頁顯示 24 案，可切換任意頁；篩選條件改變回到第一頁，跨頁／跨區比較清單保留。這是顯示分頁，不是收錄上限。
- 篩選提供縣市、分區、行政區及既有價格／品質／機能條件；切換篩選不清除跨區比較清單，最多 3 案。基準只取同縣市、同行政區、同分區已收錄建案，少於 3 個有價建案時不提供中位數比較。
- 地圖只把 3,028 案門牌、道路或路口結果畫成個案參考點；其餘 384 案以行政區彙整，只計入縣市與行政區的房價。地圖以「一個區塊一個房價」呈現：遠景是縣市、中景是行政區、近景是更小的區塊，點開區塊或放大到最近才顯示個別建案；建案標記重疊時先合併成群組，避免把示意座標誤認成基地位置也避免標記互相遮住。

### 架構與責任

| 檔案 | 維護內容 |
| --- | --- |
| `data/regions.json` | 分區 ID、名稱、縣市、官方 CSV、行政區條件、A7 地址規則、分區示意中心、行政區界面積重心及其官方來源、完整匯入政策（不設數量、戶數、日期門檻） |
| `scripts/regions.mjs` | 設定驗證及唯一歸區；特定生活圈優先，縣市其餘區域最後承接 |
| `scripts/buildcase-csv.mjs` | 修復官方 CSV 文字欄未引用逗號造成的欄位位移，並留下來源修復註記 |
| `scripts/scan-project-updates.mjs` | 官方身分對照、增量匯入、歧義與歷史候選報告 |
| `scripts/nlsc-intersections.mjs` | 解析路口地址、NLSC 行政區／路口資料及嚴格道路名稱匹配 |
| `scripts/official-sales.mjs` | 下載並合併季度檔、過去各期、本期成交；三者缺一就會漏掉最近幾個月的成交 |
| `scripts/refresh-regional-prices.mjs` | 五縣市成交，縣市＋行政區＋名稱唯一配對，排除已標示解約與特殊交易、去重 |
| `scripts/sync-regional-amenities.mjs` | 保留既有評估、建立未定位／未評分狀態；示意中心不能當作建案座標 |
| `app/catalogue.ts` | 共用地域篩選、比較名單及價格比較群組 |
| `scripts/update-all.mjs` | 串接匯入、價格、機能、品質及供給驗證；任何步驟失敗即還原五份 processed 資料 |

`data/regions.json` 的順序有意義：林口及 A7 必須放在新北其他及桃園其他之前。A7 屬龜山區內的地址／地段子集合，龜山其餘建案歸桃園其他。`districts: []` 表示承接該縣市全部其餘行政區。ID 和 label 是持久識別的一部分，已有資料後不可直接改名；改分區規則時要先做明確 ID 遷移及人工證據對照，避免建立第二份同案資料。

`districtMap.centers` 由[內政部國土測繪中心鄉鎮市區界線](https://data.gov.tw/dataset/7441)的行政區界計算面積重心，只供未定位建案的群組入口。新增縣市或來源出現新的行政區時，先加入 `city::district` 中心座標並更新 `source.boundaryVersion`，再執行 `npm run data:check`；缺少中心的已匯入行政區會讓測試失敗。這些座標不得寫回單一建案的 `amenity.location`。

### 日常更新

```bash
# 下載官方來源，更新五縣市建案及成交；保留已評估機能
npm run data:update

# 用既有工作區快照離線重現（data/source 未納入 Git）
npm run data:snapshot

# 更新並只處理新建案的定位、設施與路線（自動更新用這個）
npm run data:update -- --amenities-new

# 重查全部分區的官方路口／道路／門牌定位與設施；位置沒變的建案沿用既有路線
npm run data:update -- --amenities

# 只重新定位、不下載新成交（定位規則改進時用）
npm run data:update -- --relocate

# 同上，但只重查寫了門牌或路口卻未確認的建案，已有位置的不動
npm run data:update -- --retry-unlocated

# 匯入後驗證與測試
npm run data:check
npm run lint
npm test
```

GitHub Actions 的「自動更新資料」每月 3、13、23 日清晨執行同一套更新、檢查與測試，全部通過才更新 `main`，失敗則保留原資料並開 issue 通知。

**發布網站**：PR 合併到 `main` 且檢查通過，或上面的資料更新完成後，GitHub Actions 的「發布網站」（`.github/workflows/deploy.yml`）會自動把最新的 `main` 發布出去，再確認正式網站已換成新版；失敗會開 issue。需要 GitHub secrets `CLOUDFLARE_API_TOKEN` 與 `CLOUDFLARE_ACCOUNT_ID`；Google 地圖金鑰留在 Cloudflare，不用放進 GitHub。要重新發布時，在 Actions 頁手動執行「發布網站」。

雙擊 `更新建案資料.cmd` 可手動執行日常更新。手動更新不會自行發布網站；確認資料無誤後推上 `main` 就會自動發布。自動發布故障時才用 `npm run deploy` 從電腦發布到 Cloudflare Workers（https://jujian-north-taiwan.baka9881.workers.dev，首次需 `npx wrangler login`）。`--snapshot` 使用 `data/source/lvr_buildcasecsv/` 與 `data/source/lvr_landcsv/`；一般下載使用 `current-buildcases/` 與 `current-transactions/`。CSV 需為官方 UTF-8 格式並保留原始欄名（建案名稱、鄉鎮市區、編號等），不接受自行猜測欄位的試算表。缺檔、無效欄位或驗證失敗均中止並還原 processed。請一次只執行一個更新程序；處理中的檔案不是可發布版本，應等 `pipeline.status=complete` 後才建置發布。

每次更新都掃描來源中全部具名住宅建案（主要用途寫「住宅」「住家用」「住商用」「集合住宅」都收，旅館、廠房與純辦公不收；官方檔案缺少的罕用字以「□」標示，不猜原字），舊日期、同日補登、少量戶數與缺少日期不會被排除。能用備查編號、建照或名稱＋基地安全識別者直接納入；身分重複、衝突或缺乏識別資料保留於 `changes.ambiguous`。`--accept` 保留相容性，但已不需要用它逐筆加入舊案，也不會繞過歧義檢查。

既有案不因來源消失而刪除；請查看 `changes.added`、`updated`、`missing` 和 `ambiguous`。重跑相同來源不重複新增。住宅以外用途與沒有名稱的來源不列為可搜尋建案；這仍是官方預售屋備查來源的涵蓋範圍，不是所有歷年建成社區的全集。

### 補齊品質、建商與生活機能

- **品質證據**：以持久 project ID 寫入 `data/manual/quality-audits.json`，記錄 `eventType`（defect 或 contract）、證據 A/B/C、來源網址／日期、事件摘要、問題部位、修繕結果、是否復發及判讀限制。漏水與契約查核分開；建商名稱相同不能作為建案歸戶依據。確認查核範圍後才填 `reviewedProjectIds`／查核日期，再執行 `node scripts/build-quality-evidence.mjs` 及 `npm run data:check`。
- **建商履歷**：以官方起造人名稱完全相同跨區聚合，顯示已收錄作品；尚無經核對的公司別名／母子公司對照或售後統計，不合併推測，也不評分售後。
- **定位**：`--amenities` 會先去掉申報地址前的縣市區名與道路寬度（如「15米」），從兩路交叉描述以 NLSC `ListRoadCross` 匹配路名（省略「段」時只在唯一一段相交時採用）。對不到路口時依序改用：①該路所有官方路口都在 500 公尺內的中心點；②五縣市政府公開的門牌座標（同號，或同一側差 10 號以內），並須在 150 公尺內對到申報地段，對不上就不採用；③整條巷弄或短路的門牌範圍；④長路只取落在申報地段裡的那一截。都標為「概略位置（約 N 公尺內）」、最多 500 公尺，機能分數標為估算；其餘維持未確認、不顯示分數。2026-12-25 回測：門牌點 1,217 案中 1,211 案在 150 公尺內對到申報地段；④以 331 個官方路口建案當考題，319 案在標示範圍內。①原本會把官方路口資料不完整的長路誤認成短路，現在會用門牌核對範圍，對不上就改用②～④或改回未確認。門牌檔放在 `data/source/house-numbers/`（不進 Git，超過 45 天自動重新下載）；各縣市都註明門牌點位為人工標示、僅供參考。申報路名或地段和官方寫法不同（缺字、寫錯、街路混用）時，對照表在 `data/manual/road-aliases.json`，每筆都寫明官方依據，換名後仍要對到申報地段。門牌或路口仍找不到時，最後才推算（都要對到申報地段）：前後號碼相距 300 公尺內取中間（2026-12-31 回測 411 案中 394 案落在標示範圍）、30 號以內的新巷子取巷口（34 案中 33 案）、兩條路的門牌最靠近處當路口（335 案中 334 案）；沒有路名的聚落門牌只認同一號。規則改進後用 `npm run data:update -- --retry-unlocated` 只重查寫了門牌或路口的未確認建案，已有位置的不動。人工核對的門牌／地號使用 `data/manual/location-overrides.json`，優先於自動結果。
- **分區機能**：所有分區都已啟用 `amenityEnabled`。設施由 Overpass 依 `scripts/amenity-rules.mjs` 的 `amenityBounds`（新竹縣到臺北、新北全區）一次抓十類；範圍改變時快取整批重抓，任何一類抓不到就中止更新並還原。附近數量用完整設施清單計算，`amenities.json` 只保留各建案最近的設施供地圖使用。新增範圍外的分區時，須先擴大 `amenityBounds`，否則更新會報錯。
- **供給**：維護 `data/manual/regional-supply-source.json` 的縣市／行政區數值與來源，執行 `npm run data:supply`。無可用資料的地區顯示待補，絕不填 0 或套其他縣市數據。

### 第一版驗證

`npm test` 包含正式建置、伺服器渲染，以及分區唯一歸屬、跨區篩選／比較、重複匯入穩定、品質證據保留、損壞來源整批還原等測試。測試用官方欄位格式的小型資料，不依賴網路或未入 Git 的來源快取。暫存測試資料保留在 Git 忽略的 `work/`，不批次刪除。

已加入 Wrangler 官方產生的 Worker runtime 型別與可選 D1 binding 宣告，可執行 `npm run typecheck`。更新 Cloudflare runtime／相容日期後執行 `npm run types:generate` 重新產生型別。未執行瀏覽器點擊／截圖自動化。


## 條件篩選怎麼算（2026-12）

| 條件 | 資料與算法 | 查不到時 |
| --- | --- | --- |
| 5 年內成屋 | 官方首次登記日期；沒有登記就當作尚未完工，不列入成屋 | 收起，原因寫「尚無完工登記」 |
| 總預算（含車位） | 坪數相近（±20%）的樓上成交單價中位數 ×（室內坪數 ÷ (1 − 公設比)）＋車位成交行情。一年內滿 3 筆就只看一年內，最多取最近 10 筆，和詳細頁的開價比較同一套規則。沒有賣過這種坪數時，改用最接近的較大戶別並寫出實際坪數；夠大的戶別成交太少就標「坪數可能太小」，不硬算。車位依序採用本案（至少 3 筆）、同行政區、全縣市（各至少 30 筆），畫面會寫明用哪一種 | 標示「無法估算」 |
| 透天 | 改用整棟成交總價，不套大樓公設比 | 同上 |
| 比以前便宜 | 近一年的每一筆樓上成交，和它 180 天以前、坪數差 3% 以內、樓層上下 3 層、裝潢條件相同的最近 5 筆（同一天的一起算）比，取全部差額的中位數。差距超過 3%，而且 75% 以上的成交方向一致才說便宜或貴；不到 5 筆要全部一致 | 能比的不到 3 筆就寫「還看不出來」，不下結論 |
| 電梯 | 官方成交的「建物型態」 | 標示「電梯未確認」，不當作有 |
| 通勤 | `data/manual/commute-hubs.json` 的 15 個地點，Valhalla 開車時間，**不含塞車** | 標示「車程未確認」 |

- 店面、辦公室、廠辦等非住宅成交不列入住宅單價；親友、員工、政府安置住宅、建商與地主之間等特殊交易也排除。
- 解約只能排除官方檔案裡已標示的。季度檔公布後不會再補標（2026-12-25 重新下載 7 個季度檔，筆數與解約數都沒變），之後才解約的成交可能還算在裡面，所以網站不提供「解約戶數」。
- 首頁只載入清單需要的資料；每個建案的品質、機能等細節放在 `public/data/detail/`，點開才下載。`app/` 內不可直接匯入 `data/processed`，測試會擋下。
- 每個建案都有自己的網址 `/?project=<id>`，可以分享；上一頁會關閉詳細頁並回到原本的位置。
- 資料更新加上 `--amenities` 會一併重算通勤車程。

## 參考官方資源後的改善（2026-09-10）

| 官方資源 | 落實的調整 |
| --- | --- |
| [內政部建案備查資料](https://data.gov.tw/dataset/176351) | 介面註明每月 1 日產製；來源排程、匯入日期與交易日期分開說明。 |
| [內政部實價查詢網](https://lvr.land.moi.gov.tw/jsp/index.jsp) | 顯示每月 1／11／21 日發布節奏及揭露落差；比較表新增樣本起訖日期。 |
| [OSMF Nominatim 政策](https://operations.osmfoundation.org/policies/nominatim/) | 移除批次流程對公共 Nominatim 的預設網路呼叫；改為快取優先、可指定供應商及查詢間隔。 |
| [Cloudflare TypeScript 指南](https://developers.cloudflare.com/workers/languages/typescript/) | 用 Wrangler 產生 runtime 型別，修正 Worker／D1 型別缺漏並提供 typecheck 指令。 |
| [Nielsen Norman Group：Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/) | 首頁先顯示生活圈與三個高頻條件，戶數、狀態、品質等低頻條件收進「更多條件」。 |
| [Nielsen Norman Group：10 Usability Heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) | 顯示「目前找到幾案」、已套用條件與可返回的生活圈路徑，降低使用者記憶篩選狀態的負擔。 |
| [Material Design：Chips](https://m2.material.io/go/design-chips) | 區域與常用條件使用可辨識的快速選項；手機寬度不足時才在選項列內橫向滑動，不讓整個頁面溢出。 |

交易處理現在統一採「先以識別碼合併、以較新來源取代舊來源，再排除解約及無效單價」，避免較新解約紀錄被丟棄後，舊成交仍被統計。輸入 CSV 引號未閉合會拒收；民國日期會驗證實際日曆，非閏年的 2/29 不轉為有效日期。這些改動是依資料語義進行的工程修正，並非宣稱官方文件指定某套實作。

少於 10 筆的「少量樣本」提示是本產品的閱讀提醒門檻，不是官方認證或統計信賴區間。樣本期間不同的建案仍可並列，但不能把差異直接解讀成同期區域漲跌。

### 地圖風格（2027-01）

使用者對前一版「一把尺」說「有說不出來的怪」，從四種風格選了「地圖」：打開就是地圖，價格標在位置上，清單從下面拉上來。借用的是 Airbnb 的操作方式，不是它的外觀或商標。

- **四個分頁**：買、社會住宅、包租代管、記住的。手機在最下面，電腦在最上面。社會住宅和包租代管一定要用這兩個名稱直接看得到。
- **買**：地圖上的價格是估計總價。放不下的畫成點，拉近就變成價格；疊在一起的按下去會拉近並只列那幾個。上方那一條打開是找房條件。位置未確認的只在清單裡，會寫有幾個，不拿行政區中心充數。地圖和清單是同一份結果，數量由 `tests/rendered-html.test.mjs` 重算一次。
- **建案**：手機上蓋在同一張地圖上，往上捲就蓋住地圖；電腦在左邊。先看到每坪價格和成交分布，再一行一件事。業務開價用 `checkQuote`，和看屋紀錄同一套。
- **社會住宅、包租代管、租金行情**：同一張地圖加一個面板。申請和資格檢查用整個面板。
- **各區房價**（`#history`）和**租金行情**（`#rent`）從「買」清單上方進去。
- 程式：`app/Sheet.tsx` 是面板（三種高度、可以拉）、`app/RentMap.tsx` 是買和租共用的地圖、`app/PriceBars.tsx` 是價格分布、`app/map.css` 是最後載入的全站樣式。
- 切換分頁時「買」的地圖留著不重建，社會住宅和包租代管共用一張：Google 每建立一張地圖算一次用量。首頁現在就有地圖，所以每次打開網站會用掉一次。
- `map.css` 的顏色只用 `--m-*`，深色版寫在檔案最上面。地圖底圖在深色模式不變。
- **動態島那一排**：iPhone 不讓網頁在那裡畫東西，只會塗上地圖的底色。`app/map-edge.ts` 讓底色跟著地圖最上緣，海是藍色、陸地是陸地色。Google 地圖預設的灰底會露出來，所以建立地圖時要給 `backgroundColor`。

### 文字與按鈕的原則（2026-12-31）

使用者：「網站整體的字還是太多了，再精簡一點，按鈕越少越好」。新增畫面內容前先照這幾條：

- 同一件事只留一個入口：分頁只有四個；清單一行就是一個按鈕；「匯出紀錄」只在「記住的」，「記錄看屋」只在建案頁最下面。
- 少用標點符號（使用者 2027-01-01：「不要有太多標點符號」）：標題、按鈕、短句不加標點，用空格或換行分開；句尾不加句號。長的說明為了看得懂才保留。
- 結論直接顯示，算法、出處與少用的設定收進可展開的區塊。
- 會影響判斷的提醒不能省：位置未確認、概略位置的公尺數、不是在售、不是開價、尚未查核、截止時間、只供參考、出處。

### 地圖操作與維護（2026-09）

地圖採用清單與地圖並排的操作方式，參考 [樂居地圖](https://www.leju.com.tw/map?area=F238&city=F) 將地區導覽、地圖標籤與詳細資料分開呈現。手機清單可展開或收合，地圖始終保留獨立空間。

- `app/MapExplorer.tsx` 管理畫面內建案、群組清單、待定位清單與地區返回；`app/InteractiveMap.tsx` 只負責地圖與鏡頭。
- 建案標記顯示成交中位單價或案名，重疊時由 `app/map-layout.ts` 合併為案數標籤。點群組會放大並列出全部成員，同座標案件也能逐一選取。
- 縣市、行政區與區塊的房價是彙整資料；`region-center`、`catalogue-fallback` 不作個案位置。待定位案件仍可從清單開啟履歷與比較。
- 切換列表與地圖、開關詳細資料會保留搜尋範圍及鏡頭；按路徑列最後一個地區名稱可回到目前篩選範圍。
- 新增資料仍使用下方既有流程，地圖直接採用處理後的建案與定位資料。增加行政區時同步維護 `data/regions.json` 的中心點；中心點只供區域總覽使用。

### 區塊房價（2026-12）

地圖把北台灣切成縣市、行政區、區塊三層，每塊一個顏色、一個房價，顏色越深越貴。

- **房價算法**：區塊內各建案「成交中位單價」的中位數（萬／坪），和詳細頁的區域中位數同一套算法。一律用全部建案計算，篩選只會把沒有符合條件建案的區塊變灰，不會改變房價。不到 3 案的區塊用淡色並寫出案數；沒有成交資料的寫「未確認」。
- **區塊怎麼來**：由[內政部國土測繪中心村里界圖](https://data.gov.tw/dataset/7438)的里合併而成，每塊至少 1 平方公里、至少 3 個有成交價的建案，不跨行政區。不直接用「里」，是因為超過一半的建案只有門牌或道路參考位置（誤差 100～500 公尺），里太小會放錯格。
- **沒有參考位置的建案**只計入縣市與行政區，不計入小區塊（整個行政區只有一塊時例外）。實價登錄沒有把新竹市分成東區、北區、香山區，所以新竹市在行政區那一層是一塊。
- 界線存在 `data/map-blocks.json`，平常更新資料不用重做；想重新切區塊或官方界線更新時執行 `npm run data:blocks`（沒有原始檔會自動下載約 22 MB 到 `data/source/village-boundaries/`，要換新版先移走舊檔）。
- 程式：`scripts/build-map-blocks.mjs` 合併界線、`scripts/build-client-data.mjs` 把建案對到區塊、`app/map-areas.ts` 計算房價與標籤位置。`tests/map-blocks.test.mjs` 會檢查房價、面積、破洞與標籤重疊。

### 租房（2026-12）

「買」清單上方的「租金行情」（`#rent`）：

1. **租金行情**：縣市、行政區、房型在地圖上方，地圖顏色是各區租金；拖動每月租金，看有幾份租約在這個價格以內。
2. 按「看房子」，地圖換成現在能申請或能租的房子。

社會住宅（`#social`）與包租代管（`#managed`）在每一頁的上方都有入口，不用先選條件（2027-01-01 使用者：「為甚麼社宅和包租代管不見了」，改版時只藏在「租」裡面）。社會住宅一次列出五個縣市、所有房型；包租代管先選縣市，直接看到業者電話、文件與流程，臺北市另外列出現有房源。

3. **看房子**：先寫「這裡一個月大概多少錢」。地圖上每個標籤就是一個房子的月租，按一個看細節：房間照片、比附近便宜多少錢、哪一天截止。臺北市包租代管直接打電話給業者約看房，電話裡要講的話也寫好；社會住宅按「怎麼申請」看要準備的文件和詢問電話，只有最後線上送出才去官網。快截止的排前面，再來由便宜到貴。沒有可以直接列出的房子（桃園市、新竹市、新竹縣）就給官網或電話。
4. **哪一區便宜**：地圖換成各區租金，越深越貴；清單由便宜到貴。
5. **我能申請嗎** 一次一題，用按的，最多五題；不用打字。

- **地圖一次只畫一件事**：縣市、房子、各區租金不會疊在一起。標籤太近會併成「3 個房子」，按了一定會拉近。格局、房屋類型、車位、筆數、包租代管的比較都收在「換條件、看租約」。不到 5 筆畫灰色、不列數字，不到 30 筆標 ＊ 並寫「只供參考」。
- **沒有問就要講清楚**：畫面不問「電梯還是公寓、要不要車位」，預設用電梯大樓不含車位；筆數不夠就換成當地筆數最多的那一種，並寫在金額下面（`app/rent-places.ts` 的 `commonCondition`）。
- **「比附近便宜」只和同一區、同房型、同一種房子、至少 30 筆的一般租屋比**，不夠就不寫。「三房型以上」可能是 3 房，用 3 房的行情比。
- **上一頁**：每一步都記在瀏覽紀錄，手機往回滑就是回上一步；所得不會寫進去。全站的清單、說明、篩選、比較、看屋紀錄也一樣（`app/use-back.ts`），往回滑先關最上面那一層。
- 手機上「怎麼申請」「我能申請嗎」「包租代管怎麼租」用整個畫面，不跟地圖擠；按得到的範圍至少 44px（頁面內文中的連結除外）。
- 手機的面板在下半部、地圖在上半部，往下拉可以收起來看大地圖，往上拉是整頁；電腦的面板在左邊。和建案地圖共用 `app/use-map-engine.ts`：Google 失敗或額度用完自動換成 OpenStreetMap；每一步都沿用同一張地圖，不多算 Google 用量。滾輪和單指直接操作地圖。使用者自己移動地圖以前，視窗大小改變或面板打開、收起，都會重新對準；移動過就不再動它。臺北市包租代管的位置是概略的（約 100 公尺）；官網座標不在該行政區內就只列在清單，寫「位置未確認」。

- **租金行情**：內政部實價登錄租賃檔，只算近一年新簽的住宅租約，一般租屋 21,135 筆、社會住宅代管 22,253 筆（租約資料截至 2026-12-27）。社宅、續租、親友出租、房東租給業者的約分開或排除，同一份租約重複登錄只算一次；同一棟大樓、同樣條件最多只算最近 5 筆，避免一棟高價出租大樓代表整區（信義區 2 房原本因此變成 120,000 元，改正後 70,464 元）。近一年的住宅租約有七成是社會住宅，混在一起會把行情拉低。
- **比較規則**：只在同一個行政區、同格局、同房屋類型、同樣含或不含車位時，才寫每月差多少錢。少於 5 筆不給數字，少於 30 筆註明只供參考。逐筆租約只顯示到路段。
- **社會住宅招租**：清單來自住都中心；截止日、分級租金只寫在公告 PDF，讀過後填進 `data/manual/social-housing-openings.json`，過期自動不顯示。房間照片住都中心只寫「版權所有」、沒有開放轉載，所以不存照片，只記檔名和大小，畫面直接讀官網的檔案並註明出處。官網有很多 4～16 MB 的相機原圖，超過 500 KB 的按了才下載，按鈕先寫多大。不要把官網整頁嵌進來：那一頁第一次打開要下載 119 MB（2026-12-28 使用者看不到照片就是這個原因）。`photoBuilding` 填官網哪一棟有房間照片，`showroom` 填照片上有沒有寫「實品屋示意圖（出租不含家具）」，`workProofArea` 和 `incomeYear` 照公告第 9 點填。有新的招租還沒核對時，網站寫「截止日未確認」，自動更新也會開 issue 提醒。
- **縣市自己的社會住宅**：和住都中心同一個檔案，多填 `office`（單位、電話、現場收件處）、`buildings` 留空、`photoBuilding` 填 null；每個房型都要填 `onlyFor`（一般家庭可以申請填 null，不行就寫只收誰）；租金分 4 階的填到 `level4`，文件有規定哪天以後申請就填 `papersFrom`。目前有新北市 115 年度第 2 次聯合招租 9 處（2026-12-31 讀過申請須知）。新北市住都中心的網站擋自動程式，自動更新讀不到，所以上一次截止滿 120 天還沒有新的一筆，會開 issue 提醒人去看。臺北市 2026-12-31 沒有開放一般民眾申請的招租；桃園市的招租網站連不上，未確認，只放連結。
- **包租代管怎麼租**：五縣市打給誰寫在 `data/manual/managed-agencies.json`，照縣市政府網頁抄寫、附核對日期，換期時人工更新。新竹市、新竹縣的業者名單（住都中心網站）沒有核對到，畫面寫「未確認」並先給住都中心和縣市政府的電話。要交的文件照「民眾承租住宅申請書」（2026/1/1 版）第八部分。
- **臺北市包租代管**：依臺北市「政府網站資料開放宣告」取用並註明出處；宣告涵蓋網站上所有資料與素材，只排除「特別聲明須另取得同意」的，租屋網沒有對照片另外聲明（2026-12-27 核對），所以房間照片可以用。只存照片編號，畫面直接讀官網縮好的尺寸，讀不到就換回圖示。業者電話、物件編號、樓層、屋齡和設備從每一戶的頁面讀；設備只寫官網標示有的，沒標的不寫成沒有，因為官網會漏標；超過 14 天沒更新就不列單一房子，只留官網連結。桃園市和全國清單沒有查到開放授權，只放連結；591 等民間平台沒有使用。
- **資格粗估**：依內政部附表一（115 年度）、社會住宅出租辦法第 3 條與「社會住宅包租代管第三期至第五期計畫執行要點」第 16、17、21 點，只在瀏覽器裡計算，不上傳也不儲存。年度標準改變時要更新 `app/rent-eligibility.ts`。
- **家裡有幾個人**：「誰算、誰不算？」的內容在 `app/rent-eligibility.ts` 的 `familyRules` 和 `CITY_FAMILY`，2027-01-01 核對中央社宅、包租代管與臺北、新北、桃園、新竹市的規定。桃園市自辦社宅有沒有兄弟姊妹例外未確認；新竹縣沒有查到自辦社宅的規定。
- **各縣市包租代管規則（2026-12 核對）**：家人名下有沒有房子，臺北市、新北市看基隆、臺北、新北、桃園四個縣市，桃園市再加上新竹市和新竹縣，新竹市與新竹縣只看新竹兩個縣市。桃園市政府第 5 期另外要求 45 歲以下、新婚、有未成年子女、三代同堂或弱勢身分之一；桃園第 4 期和住都中心辦理的第 5 期沒有這個條件。新竹市、新竹縣第 5 期由住都中心辦理，照全國規則。新北市政府有沒有另外加條件未確認。
- **更新**：跟著每月三次的自動更新；租房來源失敗時沿用上次內容，不影響建案和成交；租約資料連續超過 45 天抓不到，才會停下整個更新並開 issue 通知。單獨更新用 `node scripts/build-rent-market.mjs --download` 和 `node scripts/refresh-rent-listings.mjs`。

### 深色模式（2026-12）

- 預設跟著手機或電腦的設定；右上角的月亮／太陽按鈕可以自己切換，瀏覽器會記住。選回和系統相同的外觀，就恢復跟著系統。
- 樣式檔（`app/globals.css`、`app/decision.css`、`app/rent.css`）只寫淺色。打包時 `build/dark-theme.mjs` 依用途（背景、文字、框線、陰影）自動算出深色，淺色值照抄原色；以後新增的顏色不必另外寫深色版。
- 自動算出來不合適時，整站同一個顏色改 `HAND_PICKED`；只有某個元件要不同，就在樣式檔寫 `:root[data-theme="dark"]` 開頭的規則。
- 地圖底圖、區塊房價與小地圖維持原本的顏色，深色模式不會反白或去色。
- `tests/dark-mode.test.mjs` 會檢查：每個顏色都有深色版、文字對比至少 4.5、滑鼠指到與選中的狀態也看得清楚、地圖沒有被改色、切換與記憶的規則。

### Google 地圖（2026-12）

設定金鑰後，主地圖用 Google Maps JavaScript API，卡片小地圖用 Maps Static API；沒有金鑰、金鑰無效、載入失敗或額度用完時，自動改用 Leaflet＋OpenStreetMap，網站不會空白。

- `app/map-engine.ts` 定義兩種地圖共用的操作，`map-engine-google.ts`、`map-engine-leaflet.ts` 各自實作；標籤分組與外觀只寫一份在 `InteractiveMap.tsx`。
- 金鑰存在 Cloudflare 的加密欄位 `GOOGLE_MAPS_BROWSER_KEY`，**不可寫進程式或設定檔**（測試會擋）。設定：`npx wrangler secret put GOOGLE_MAPS_BROWSER_KEY --name jujian-north-taiwan`，提示出現後貼上。改回 OpenStreetMap：`npx wrangler secret delete GOOGLE_MAPS_BROWSER_KEY --name jujian-north-taiwan`。
- 瀏覽器金鑰會出現在網頁原始碼，所以一定要在 Google 主控台限制：網站只允許 `https://jujian-north-taiwan.baka9881.workers.dev/*`；API 只允許 Maps JavaScript API 與 Maps Static API。
- 控制費用：兩個 API 每月各有 10,000 次免費，超過後每 1,000 次約 US$7（主地圖）與 US$2（小地圖）。每日上限已各設為 300 次（主地圖的 `Map loads per day`，小地圖的 `Requests with a signature per day` 與 `Unsigned requests … per day`），一個月最多 9,300 次，就不會超過免費額度。上限由整個 Google 專案共用，同專案的其他網站也會算在內。
- 換地區、篩選或搜尋時沿用同一張地圖，不會重新建立，所以不會多扣額度。
- 主地圖關閉餐廳、商店等圖示，讓區塊房價看得清楚。Google 標誌與版權文字不可遮住或裁掉；街景小人另外計費，所以關閉。

### 定位服務設定

未設定 `JUJIAN_GEOCODER_URL` 時只沿用既有 Nominatim 快取；OSMF 公共端點不再是本專案批次定位／POI 蒐集的預設。該公共服務限制一般流量每秒至多 1 次，定期批次工作另限制每分鐘 4 次，且不允許用來系統性下載某區全部 POI。擴區應使用允許此用途的供應商或自架服務，並核對其授權和流量限制。

以下為自架 Nominatim 相容服務的設定範例，服務本身須另行啟動；URL 不可帶密碼：

```powershell
$env:JUJIAN_GEOCODER_URL = 'http://localhost:8080/search'
$env:JUJIAN_GEOCODER_INTERVAL_MS = '15000'
npm run data:update -- --amenities
```

間隔預設 15 秒且至少 1 秒；有效快取命中不發送查詢。設定供應商後，`region-center`、`catalogue-fallback`、無效或空白快取會在明確執行 `--amenities` 時重試；`amenityEnabled` 不阻擋定位，只控制機能分數、最近設施、路線與密度的產生。沒有新資料時，不會聲稱新區域已完成機能評估。

要用既有林口／A7 歷史快取套用新版解約處理並重算全部區域：

```bash
npm run data:snapshot -- --legacy-cache
npm run data:check
npm run typecheck
npm run lint
npm test
```
