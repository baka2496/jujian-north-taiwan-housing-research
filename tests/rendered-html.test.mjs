import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const catalogue = JSON.parse(await readFile(new URL("../data/processed/projects.json", import.meta.url), "utf8"));
const catalogueSize = catalogue.projects.length;

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("opens with buyer requirements, evidence gaps, and historical research", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>居鑑<\/title>/);
  // 2027-01 使用者從四種風格選了「地圖」：首頁是地圖、一條條件、一張清單；四個分頁加深色模式
  assert.match(html, /class="map-pill"/);
  assert.match(html, /新北市 2,000 萬以內/);
  assert.equal(html.match(/<header class="site-header"[\s\S]*?<\/header>/)[0].match(/<button/g).length, 5);
  // 2027-01-01 使用者：「為甚麼社宅和包租代管不見了」——改版時入口藏在「租」裡面
  for (const name of ["買", "社會住宅", "包租代管", "記住的"]) assert.ok(html.includes(`>${name}</button>`), name);
  assert.doesNotMatch(html, /外部房源|查建案履歷|選屋工作台/);
  // 2027-01-02 使用者：標題下那一行「很佔空間」——提醒留在清單最下面
  assert.match(html, /<footer class="decision-footer"><button[^>]*>依簽約紀錄判斷 價格是估算/);
  assert.match(html, /class="sheet-head">(?:(?!<\/div>)[\s\S])*個建案<\/h1><\/div>/);
  // 預設底線（2,000 萬、室內 20 坪、還在賣、含車位）要真的影響首屏的數量：和用同一套計算自己數一次的結果相同
  const [{ default: site }, { estimateMedian, prescreenCandidate }, { isMinorListing }] = await Promise.all(["../app/generated/index.js", "../app/decision.ts", "../app/catalogue.ts"].map((path) => import(path)));
  const needs = { budget: 2000, indoor: 20, elevator: true, parking: true, maxAge: 5, selling: true, destinationA: "", destinationB: "", commute: 40 }, today = "";
  const expected = site.projects.filter((project) => project.city === "新北市" && !isMinorListing(project) && !prescreenCandidate({ ...needs, budget: 100000 }, project, today, site.commute.hubs).overReasons.length && ((estimateMedian(needs, project) ?? Infinity) <= 2000 || project.selling.level === "new"));
  const shown = Number(html.replaceAll("<!-- -->", "").match(/<h1>([\d,]+) 個建案<\/h1>/)[1].replace(",", ""));
  assert.ok(shown > 0);
  assert.equal(shown, expected.length);
  // 2026-11 使用者：「整個 UI 很亂」「大道至簡」。首屏不放裝飾性標語、步驟列與編號，卡片直接給估計總價。
  assert.doesNotMatch(html, /不知道，就留白|decision-steps|decision-principle|01 \/ 我的底線|02 \/ 看懂取捨|decision-disclosure/);
  assert.doesNotMatch(html, /unsplash|pexels|stock-photo|placeholder\.com/i);
  assert.doesNotMatch(html, /class="project-grid-card"/);
  assert.doesNotMatch(html, /data-map-engine=/);
  assert.doesNotMatch(html, /class="map-project-card"/);
  assert.match(html, /lang="zh-Hant-TW"/);
  assert.doesNotMatch(html, /滾輪縮放 · 拖曳移動/);
  assert.doesNotMatch(html, /<iframe/);
  assert.doesNotMatch(html, /maps\/search\/|target="_blank"[^>]*>[^<]*(?:地圖|放大)/);
  assert.doesNotMatch(html, /匿名示範資料|綜合表現/);
});

test("processed amenity data is scored and source-labelled", async () => {
  const raw = await readFile(new URL("../data/processed/amenities.json", import.meta.url), "utf8");
  const dataset = JSON.parse(raw);

  assert.equal(Object.keys(dataset.projects).length, catalogueSize);
  assert.ok(dataset.pois.length >= 350);
  assert.equal(dataset.source.name, "OpenStreetMap contributors");
  assert.equal(Object.keys(dataset.categories).length, 10);
  assert.ok(["market", "park", "pharmacy", "parking"].every((category) => dataset.categories[category]));
  assert.ok(dataset.routeCoverage.routedProjects >= 31);
  assert.equal(dataset.routeCoverage.routedProjects, Object.values(dataset.projects).filter((project) => project.score !== null).length);
  assert.equal(dataset.routeCoverage.unavailableLocationProjects, Object.values(dataset.projects).filter((project) => project.scoreReliability === "unavailable").length);
  assert.deepEqual(Object.keys(dataset.methodology.profiles).sort(), ["balanced", "driver", "family", "student"]);
  assert.equal(dataset.methodology.scoreFormula.version, 2);
  assert.equal(dataset.methodology.scoreFormula.routeWeightPercent, 75);
  assert.equal(dataset.methodology.scoreFormula.densityWeightPercent, 25);
  assert.match(dataset.methodology.scoreFormula.densityDisclaimer, /營業時間、店家品質與即時路況目前不計分/);
  assert.equal(Object.keys(dataset.methodology.densityRules).length, 10);
  assert.ok(Object.values(dataset.projects).every((project) => project.score === null || (project.score >= 0 && project.score <= 100)));
  assert.ok(Object.values(dataset.projects).every((project) => project.location.confidence));
  assert.ok(Object.values(dataset.projects).filter((project) => project.scoreReliability === "verified").length >= 17);
  assert.equal(Object.values(dataset.projects).filter((project) => project.scoreReliability === "unavailable").length, dataset.routeCoverage.unavailableLocationProjects);
  assert.ok(Object.values(dataset.projects).filter((project) => project.location.confidence === "estimated").every((project) => project.score === null));
  assert.ok(Object.values(dataset.projects).filter((project) => project.location.method === "nlsc-official-intersection").length > 16);
  assert.ok(Object.values(dataset.projects).filter((project) => project.score !== null).every((project) => Object.keys(project.categoryScores).length === 10));
  assert.ok(Object.values(dataset.projects).every((project) => Object.keys(project.routeScores).length === 10));
  assert.ok(Object.values(dataset.projects).every((project) => Object.keys(project.densityScores).length === 10));
  assert.ok(Object.values(dataset.projects).every((project) => Object.keys(project.nearbyCounts).length === 10));
  // 2026-11 設施範圍擴大到全北台灣後，家睦中山 323 公尺外的醒吾高中、54 公尺外的自強公園才被納入（舊資料學校、公園都是 0）。
  // 2026-11 好市多改成實測車程挑分店：新莊店 27 分 → 南崁店 24 分，總分 65 → 67。
  // 2027-01 改用地號定位：原本只取中山路中心，落在林口段；申報基地是佳林段，在 1 公里外的林口國小旁，總分 67 → 78。
  assert.equal(dataset.projects["林口-11-c4a9a4"].score, 78);
  assert.equal(dataset.projects["林口-11-c4a9a4"].nearest.costco.name, "好市多 桃園南崁店");
  assert.equal(dataset.projects["林口-11-c4a9a4"].nearbyCounts.convenience, 17);
  assert.equal(dataset.projects["林口-11-c4a9a4"].nearest.school.name, "林口國小");
  assert.equal(dataset.pois.find((poi) => poi.id === "node-4653352241")?.name, "A8 長庚醫院站");
  assert.ok(Object.values(dataset.projects).filter((project) => project.score !== null).length > 1000);
  assert.ok(Object.values(dataset.projects).filter((project) => project.score !== null).every((project) => Object.values(project.nearest).every((nearest) => !nearest || nearest.routes.walking)));
  assert.match(dataset.methodology.peakDisclaimer, /不是即時路況/);
});

test("quality evidence records all current official-source reviews without overclaiming", async () => {
  const raw = await readFile(new URL("../data/processed/quality-evidence.json", import.meta.url), "utf8");
  const dataset = JSON.parse(raw);
  const projects = Object.values(dataset.projects);
  const events = projects.flatMap((project) => project.events);

  assert.equal(projects.length, catalogueSize);
  assert.equal(dataset.summary.queuedCount, catalogueSize - 42);
  assert.equal(dataset.summary.reviewedCount, 42);
  assert.equal(dataset.summary.publishedEventCount, 7);
  assert.equal(dataset.summary.defectEventCount, 0);
  assert.equal(dataset.summary.contractEventCount, 7);
  const amenities = JSON.parse(await readFile(new URL("../data/processed/amenities.json", import.meta.url), "utf8"));
  const amenityProjects = Object.values(amenities.projects);
  assert.equal(dataset.summary.verifiedLocationCount, amenityProjects.filter((project) => ["high", "medium"].includes(project.location.confidence)).length);
  assert.equal(dataset.summary.approximateLocationCount, amenityProjects.filter((project) => project.location.confidence === "low").length);
  assert.equal(dataset.summary.awaitingParcelCount, amenityProjects.filter((project) => project.location.confidence === "estimated").length);
  assert.ok(projects.filter((project) => project.status === "reviewed").length === 42);
  assert.equal(events.length, 7);
  assert.ok(events.every((event) => event.level === "A"));
  assert.ok(events.every((event) => event.category === "契約查核"));
  assert.ok(events.every((event) => event.eventType === "contract"));
  assert.ok(projects.every((project) => project.defectEventCount === 0));
  assert.ok(projects.every((project) => project.defectReview.categories.length === 7));
  assert.equal(events.filter((event) => event.outcome === "符合").length, 6);
  assert.equal(events.filter((event) => event.outcome === "部分不符合").length, 1);
  assert.ok(events.every((event) => /施工|漏水/.test(event.limitation)));
  assert.match(dataset.projects["a7-06-08ce9d"].events[0].summary, /房地面積誤差及其價款找補/);
  assert.equal(dataset.projects["a7-12-ae84ab"].events.length, 0);
  assert.match(dataset.projects["a7-12-ae84ab"].sourceChecks.find((check) => check.sourceId === "judicial").note, /不是漏水或施工瑕疵/);
  assert.equal(dataset.projects["a7-10-e86850"].sourceChecks.find((check) => check.sourceId === "judicial").status, "ambiguous-query");
  assert.ok(projects.filter((project) => project.status === "reviewed").every((project) => project.locationReview.parcel?.officialMapUrl.startsWith("https://maps.nlsc.gov.tw/goland/")));
  assert.ok(dataset.methodology.noEventDisclaimer.includes("不代表建案沒有漏水或施工問題"));
  assert.match(dataset.methodology.defectPublishRule, /建案、問題類型與發生事實/);
});

test("processed data has the intended scope and explicit unknown states", async () => {
  const raw = await readFile(new URL("../data/processed/projects.json", import.meta.url), "utf8");
  const dataset = JSON.parse(raw);
  const regions = new Set(dataset.projects.map((project) => project.region));

  assert.equal(dataset.projects.length, catalogueSize);
  assert.equal(regions.size, 7);
  assert.equal(new Set(dataset.projects.map((project) => project.city)).size, 5);
  assert.ok(dataset.projects.filter((project) => project.price).length >= 37);
  assert.ok(dataset.projects.filter((project) => project.region === "A7" && project.price).length >= 17);
  assert.ok(dataset.projects.filter((project) => project.region === "A7").length > 20);
  assert.ok(dataset.priceCoverage.a7OfficialRecordsReviewed >= 8000);
  assert.equal(dataset.priceCoverage.historyFrom, "110S1");
  assert.ok(dataset.priceCoverage.pricedProjects / dataset.projects.length >= 0.7, "價格覆蓋率不得退回只用本期快照的水準");
  assert.ok(dataset.projects.filter((project) => project.price).every((project) => project.price.count > 0));
  assert.ok(dataset.projects.filter((project) => project.region === "A7" && project.price).every((project) => project.price.source.includes("歷史季度＋本期")));
  assert.ok(dataset.projects.every((project) => project.registryNumber));
  assert.equal(new Set(dataset.projects.map((project) => project.sourceKey)).size, dataset.projects.length);
});

test("safe update report records safeguards and keeps historical backlog separate", async () => {
  const raw = await readFile(new URL("../data/processed/update-report.json", import.meta.url), "utf8");
  const report = JSON.parse(raw);

  assert.equal(report.summary.catalogueAfter, catalogueSize);
  assert.equal(report.summary.ambiguousCount, report.changes.ambiguous.length);
  assert.equal(report.summary.missingFromCurrentSourceCount, report.changes.missing.length);
  assert.equal(report.summary.historicalBacklogCount, 0);
  assert.equal(report.pipeline.status, "complete");
  assert.equal(report.pipeline.totalProjects, catalogueSize);
  assert.ok(report.safeguards.some((item) => item.includes("不會") && item.includes("刪除")));
});

test("regional supply data is current, scoped, and never presented as project sales", async () => {
  const raw = await readFile(new URL("../data/processed/regional-supply.json", import.meta.url), "utf8");
  const sourceRaw = await readFile(new URL("../data/manual/regional-supply-source.json", import.meta.url), "utf8");
  const dataset = JSON.parse(raw);
  const source = JSON.parse(sourceRaw);

  assert.equal(dataset.latestPeriod, source.latestPeriod);
  assert.equal(dataset.national.units, source.national.units);
  for (const [region, mapping] of Object.entries(source.regionMapping)) {
    const district = source.districts.find((record) => record.county === mapping.county && record.district === mapping.district && record.period === source.latestPeriod);
    const county = source.counties.find((record) => record.county === mapping.county);
    assert.equal(dataset.regions[region].sourceLevel, district ? "district" : "county");
    assert.equal(dataset.regions[region].units, (district || county).units);
    if (!district) assert.match(dataset.regions[region].fallbackReason, /未公布.*確切戶數/);
  }
  assert.match(dataset.methodology.interpretation, /不推論單一建案銷售率/);
  assert.match(dataset.sources.bulletin.url, /^https:\/\/www\.moi\.gov\.tw\//);
});

test("filter controls stay above Leaflet map layers", async () => {
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const filterLayer = Number(css.match(/\.filter-bar \{[^}]*z-index:(\d+)/)?.[1]);
  const headerLayer = Number(css.match(/\.site-header \{[^}]*z-index:(\d+)/)?.[1]);

  assert.ok(filterLayer > 1000);
  assert.ok(headerLayer > filterLayer);
  assert.match(css, /\.advanced-filter-panel \{[^}]*position:fixed;[^}]*right:20px;[^}]*width:min\(460px,calc\(100vw - 40px\)\)/);
  assert.match(css, /@media\(max-width:760px\)[\s\S]*\.advanced-filter-panel \{[^}]*bottom:0;[^}]*width:100%;[^}]*max-height:82dvh/);
});

test("map uses stable project coordinates and progressive zoom layers", async () => {
  const source = await readFile(new URL("../app/InteractiveMap.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.doesNotMatch(source, /containerPointToLatLng|marker-offset-line|areaMarkerOffsets/);
  assert.match(source, /groupMapLabels/);
  assert.match(source, /engine\.setPins\(pins\)/);
  assert.match(source, /levelAt\(zoom, \{ oneCity, oneDistrict \}\)/);
  // 2027-01-02 使用者：縮放按鈕「很佔空間」——不放按鈕，滾輪、雙擊、兩指和鍵盤都要能縮放
  const [leafletEngine, googleEngine] = await Promise.all(["leaflet", "google"].map((name) => readFile(new URL(`../app/map-engine-${name}.ts`, import.meta.url), "utf8")));
  assert.doesNotMatch(leafletEngine, /control\.zoom|(?:scrollWheelZoom|doubleClickZoom|touchZoom): false/);
  assert.doesNotMatch(googleEngine, /map-zoom-control/);
  assert.match(googleEngine, /gestureHandling: "greedy"[^\n]*keyboardShortcuts: true/);
  assert.match(source, /method !== "catalogue-fallback"/);
  assert.match(source, /onClusterSelect\?\.\(group.ids\)/);
  assert.match(source, /onViewportChange\?\./);
  assert.doesNotMatch(source, /map-empty-state|map-marker-zoom-hint|map-coverage-note|map-gesture-hint/);
  assert.match(css, /\.map-explorer-body/);
});

test("detail interface separates defect evidence and supports route-based custom amenity weights", async () => {
  const source = await readFile(new URL("../app/Home.tsx", import.meta.url), "utf8");

  // 2026-11「大道至簡」：總覽不再放標題說明與重複的速覽列；價差用金額，不用百分比
  assert.doesNotMatch(source, /快速結論|先看答案，需要時再查看資料來源|className="drawer-glance"|summary-caution/);
  assert.doesNotMatch(source, /Math\.abs\(difference\)\}%|Math\.abs\(change\.percent\)\}%/);
  assert.match(source, /"便宜"\} \$\{Math\.abs\(difference\)\} 萬／坪/);
  assert.match(source, /官方基本資料/);
  assert.match(source, /實際瑕疵與契約查核/);
  assert.match(source, /契約違規不會被當成漏水證據/);
  assert.match(source, /查了哪些資料/);
  assert.match(source, /調整評分方式/);
  assert.match(source, /其餘 \{activeMoreAmenityEntries\.length\} 類設施/);
  assert.match(source, /設施地圖與路線時間/);
  assert.doesNotMatch(source, /不再只看最近一家/); // 改版說明不放在使用者畫面
  assert.match(source, /\{activeAmenityScore\} 分怎麼算/);
  assert.match(source, /amenityNearbyCountText/);
  assert.match(source, /routeTimeText\(nearest\)/);
  assert.match(source, /平日 8 時/);
});

test("the product keeps map mode focused and reveals information progressively", async () => {
  const source = await readFile(new URL("../app/Home.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.match(source, /type BudgetFilter/);
  assert.match(source, /每坪成交預算/);
  assert.doesNotMatch(source, /result-sidebar|panelOpen|隱藏清單|顯示清單/);
  assert.match(source, /if \(project\) previewProject\(project\)/);
  assert.match(source, /className="map-project-preview"/);
  assert.match(source, /查看建案/);
  // 每件事一行：先看到答案，打開才有細節
  const rows = source.slice(source.indexOf('className="drawer-content"'), source.indexOf('className="drawer-links"'));
  for (const name of ["估計總價", "成交單價", "和以前比", "生活機能", "房屋品質", "位置與附近實景", "每月還要付多少", "附近待售新成屋", "官方基本資料", "建商的其他建案"]) assert.ok(rows.includes(`<summary><span>${name}</span>`), name);
  assert.match(source, /initialCamera=\{builderMapFocus\?\.id === validMapPreviewId \? builderMapFocus\.camera : mapCameraMemory\.get\(mapScopeKey\)\}/);
  assert.match(source, /className="map-tools-control"/);
  assert.doesNotMatch(source, /map-marker-zoom-hint|map-coverage-note|map-gesture-hint/);
  assert.match(source, /priceComparison\(active\)/);
  assert.doesNotMatch(source, /setDetailTab\("supply"\)|快速前往|更多資料/);
  assert.match(source, /資料可信度/);
  assert.match(source, /售後處理資料不足，暫不評分/);
  assert.match(source, /不以建案數量推測售後品質/);
  assert.match(source, /不宜直接視為區域漲跌/);
  assert.match(css, /\.map-project-preview/);
  assert.doesNotMatch(css, /\.evidence-navigation/);
  assert.match(css, /\.map-area-label/);
  assert.doesNotMatch(css, /\.panel-toggle|\.panel-collapsed|\.result-sidebar|\.map-project-card/);
  assert.match(source, /primary-filter-button/);
  assert.match(source, /role="dialog" aria-modal="true" aria-label="篩選建案"/);
  assert.match(source, /onGeography=/);
  assert.match(source, /\{confidence\.covered\}／4 項可核對/);
  assert.doesNotMatch(source, /quick-start|熱門地區/);
  assert.match(css, /\.filter-backdrop \{[^}]*position:fixed/);
  assert.match(css, /\.table-scroll th:first-child \{[^}]*position:sticky/);
});

test("registration status is not misrepresented as a current presale ratio", async () => {
  const pageSource = await readFile(new URL("../app/Home.tsx", import.meta.url), "utf8");
  const mapSource = await readFile(new URL("../app/InteractiveMap.tsx", import.meta.url), "utf8");

  assert.match(pageSource, /首次登記狀態/);
  assert.match(pageSource, /尚無首次登記資料/);
  assert.match(pageSource, /不能直接判定仍是預售屋/);
  assert.doesNotMatch(pageSource, /<option value="presale">預售屋<\/option>/);
  assert.doesNotMatch(mapSource, /stageLabel|stage === "presale"/);
});

test("project details include traceable nearby street imagery without pretending it is an official facade photo", async () => {
  const source = await readFile(new URL("../app/Home.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.match(source, /function streetViewEmbedUrl/);
  assert.match(source, /https:\/\/www\.google\.com\/maps\/embed/);
  assert.match(source, /附近實景 · Google Street View/);
  assert.match(source, /<summary><span>位置與附近實景<\/span><\/summary>\s*<ProjectMiniMap location=\{active\.amenity\.location\}/);
  assert.match(source, /不一定正對建案入口/);
  assert.match(source, /預售屋可能是施工前或尚未更新的畫面/);
  // 2026-12：打開「附近實景」就能直接操作，不用再按第二次
  assert.doesNotMatch(css, /\.project-visual iframe \{[^}]*pointer-events:none;/);
});

test("official contract checks are explained in plain Traditional Chinese before the original wording", async () => {
  const source = await readFile(new URL("../app/Home.tsx", import.meta.url), "utf8");

  assert.match(source, /官方合約抽查/);
  assert.match(source, /官方抽查合約 沒有不合格項目/);
  assert.match(source, /政府抽查了這份預售屋合約的 15 個項目/);
  assert.match(source, /這只表示合約內容通過當次抽查/);
  assert.match(source, /不能證明不會漏水/);
  assert.match(source, /查看政府原本怎麼寫/);
  assert.match(source, /查看政府原始資料/);
});

test("project details provide a self-use-only holding cost calculator without treating market price as taxable value", async () => {
  const source = await readFile(new URL("../app/Home.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

  assert.match(source, /只算自住/);
  assert.match(source, /每月還要付多少/);
  assert.match(source, /房屋課稅現值/);
  assert.match(source, /看房屋稅單 不是買價/);
  assert.match(source, /土地課稅地價持分/);
  assert.match(source, /自住 1\.2% 保守試算/);
  assert.match(source, /自用住宅用地 2‰/);
  assert.match(source, /主建物＋附屬建物約/);
  assert.match(source, /這不是室內淨坪/);
  assert.match(source, /實際金額以稅捐機關稅單 社區規約與管委會公告為準/);
  assert.doesNotMatch(source, /出租情境|投資情境|非自住試算/);
  assert.match(css, /\.holding-cost-total/);
  assert.match(css, /\.holding-cost-breakdown/);
});

// 2026-11 使用者：「整個 UI 很亂」。8–11px 的小字是主因之一，任何樣式都不准再低於 12px。
test("no stylesheet sets text smaller than 12px", async () => {
  for (const file of ["../app/globals.css", "../app/decision.css", "../app/rent.css"]) {
    const css = await readFile(new URL(file, import.meta.url), "utf8");
    const tiny = css.match(/font-size:\s*(?:[0-9]|1[01])(?:\.\d+)?px/g) ?? [];
    assert.deepEqual(tiny, [], `${file} 有小於 12px 的字`);
  }
});

// 2026-11 使用者：「整個 UI 有點太老套」。改用 Inter＋Noto Sans TC 與統一的 --ui-* 配色，避免退回 Arial 與舊的橘／深藍配色。
test("the site uses the modern type and colour system", async () => {
  const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const decisionCss = await readFile(new URL("../app/decision.css", import.meta.url), "utf8");
  assert.match(layout, /family=Inter[^"]*family=Noto\+Sans\+TC/);
  assert.match(css, /--ui-font:"Inter","Noto Sans TC"/);
  assert.match(css, /html, body \{ background:var\(--ui-bg\); color:var\(--ui-text\); font-family:var\(--ui-font\)/);
  assert.match(css, /--orange:var\(--ui-accent\); --orange-dark:var\(--ui-accent-ink\); --navy:var\(--ui-primary\)/);
  assert.match(decisionCss, /\.decision-workspace\{--forest:var\(--ui-accent-ink\);--cream:var\(--ui-bg\)[^}]*font-family:var\(--ui-font\)/);
});

// 使用者 2026-11：「地圖沒有改」——地圖頁也要跟著新風格：標籤是膠囊
// 使用者 2026-11：「黑白的看得很不清楚」——底圖不准再去色
test("the map page follows the modern style, not only the list page", async () => {
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /filter:[^;}]*grayscale/);
  assert.match(css, /\.leaflet-tile-pane[^{]*\{ filter:saturate\(\.85\); \}/);
  assert.match(css, /\.map-pin \{[^}]*border-radius:999px;[^}]*background:#fff/);
  const decisionCss = await readFile(new URL("../app/decision.css", import.meta.url), "utf8");
  // 卡片小地圖也保留顏色
  assert.doesNotMatch(decisionCss, /filter:[^;}]*grayscale/);
});

// 使用者 2026-11：「左邊這個很難用」——地區清單只顯示一個數字，不再出現「參考點 N / 全部 N 案」兩組數字與術語
test("the map sidebar area list is simple: one count per area, grouped by city", async () => {
  const src = await readFile(new URL("../app/MapExplorer.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /參考點 \{area\.located/);
  assert.doesNotMatch(src, /有參考位置|位置待確認|地址待補|道路／路口參考點/);
  assert.match(src, /\{area\.total\.toLocaleString\("zh-TW"\)\} 案 ›/);
  assert.match(src, /className="map-area-group"/);
  // 地區清單模式時不顯示「在地圖上／位置未確認」切換，少一層選擇
  assert.match(src, /\{!browseCities && !browseDistricts && unlocated\.length > 0 && <div className="map-result-tabs"/);
});

// 2026-11 使用者：「都要超出標籤了，太擠了」——不再用固定寬度的地區標籤，合併標籤不寫「N 個行政區」
test("map area labels size to their text and merged labels stay short", async () => {
  const src = await readFile(new URL("../app/InteractiveMap.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /個\$\{tier === "area" \? "縣市" : "行政區"\}/);
  // 2026-12 改成區塊：地區標籤寬度一樣依文字估算，不重疊由 tests/map-blocks.test.mjs 檢查
  assert.match(src, /nameWidth: estimateLabelWidth\(nameOf\(area\)/);
  assert.match(src, /placeAreaLabels\(labels, blocked\)/);
  assert.match(src, /groupMapLabels\(points, pinWidth, 36, 8\)/);
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.map-area-label \{[^}]*white-space:nowrap;/);
  assert.doesNotMatch(css, /map-region-pin/);
});

// 2026-11 使用者：「滑動地圖，縮放地圖很卡」——移動地圖不可觸發整頁重畫；圖磚在拖曳中就載入
test("moving the map does not re-render the whole page", async () => {
  const page = await readFile(new URL("../app/Home.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /setMapCameraMemory/);
  assert.match(page, /onCameraChange=\{\(camera\) => \{ mapCameraMemory\.set\(mapScopeKey, camera\); \}\}/);
  const map = await readFile(new URL("../app/map-engine-leaflet.ts", import.meta.url), "utf8");
  assert.match(map, /updateWhenIdle: false/);
});

// 2026-11 使用者：「每次縮放畫面都會閃一下」——縮放要有動畫，舊圖磚頂著直到新圖磚載入，不准再關掉
test("map zoom keeps old tiles on screen instead of flashing blank", async () => {
  const map = await readFile(new URL("../app/map-engine-leaflet.ts", import.meta.url), "utf8");
  assert.match(map, /zoomAnimation: true, fadeAnimation: true, markerZoomAnimation: true/);
  assert.doesNotMatch(map, /zoomAnimation: false/);
});

// 2026-12-31 使用者：「網站整體的字還是太多了，再精簡一點，按鈕越少越好」
test("each screen keeps to few buttons, and the words that prevent misreading stay", async () => {
  const html = await (await render()).text();
  const [home, workspace] = await Promise.all(["Home.tsx", "DecisionWorkspace.tsx"].map((name) => readFile(new URL(`../app/${name}`, import.meta.url), "utf8")));
  // 扣掉清單每一列，第一個畫面的按鈕：四個分頁、深色模式兩處（電腦在上方、手機在清單最下面）、條件、拉開清單、資料說明、各區房價、租金行情、比以前便宜、可能還有（2027-01-02 使用者嫌在售的太少）、再看 30 個、顯示不符條件的
  assert.ok(html.match(/<button/g).length - html.match(/class="decision-row"/g).length <= 15);
  // 清單一列就是一個按鈕
  const row = workspace.slice(workspace.indexOf('<ol className="decision-list">'), workspace.indexOf("</ol>"));
  assert.equal(row.match(/<button/g).length, 1);
  // 收起的建案只有一個「顯示」，每一種原因都算得到
  assert.equal(workspace.match(/setShowHidden\(/g).length, 1);
  for (const level of ["'tight'", "'unknown'", "'within'"]) assert.ok(workspace.includes(`s.prescreen.level !== 'over' && s.prescreen.budget.level === ${level}`), level);
  // 清單和地圖只列買得起的，兩邊數量才會一樣
  assert.match(workspace, /s\.prescreen\.budget\.level !== 'within' && !isNew\(s\.project\) \|\| isMinor\(s\.project\)/);
  assert.equal(home.match(/setMethodOpen\(true\)/g).length, 3);
  // 字少了，會影響判斷的提醒不能少
  for (const phrase of ["位置未確認", "不是在售", "品質尚未查核", "不代表一定沒有問題", "尚未含完整稅金", "不能直接判定仍是預售屋"]) assert.ok((home + await readFile(new URL("../app/MapExplorer.tsx", import.meta.url), "utf8")).includes(phrase), phrase);
});

test("the folded phone panel shows only its title and never covers the map credits", async () => {
  // 2027-01-02 使用者傳手機截圖說「修好」：收合時露出半排按鈕，還蓋住 Google 標誌
  const css = await readFile(new URL("../app/map.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /\.sheet\[data-size="low"\] \{ height:/);
  assert.match(css, /--m-peek:56px; --m-bottom:calc\(var\(--m-tabs\) \+ var\(--m-peek\)\)/);
  // 2027-01-02 使用者：「手機下方佔比很大」——分頁只留 50px，iPhone 底部那條橫線的留白也縮短
  assert.match(css, /--m-safe:max\(0px,env\(safe-area-inset-bottom,0px\) - 14px\); --m-tabs:calc\(50px \+ var\(--m-safe\)\)/);
  assert.match(css, /\.sheet\[data-size="low"\] \.sheet-head \{ box-sizing:border-box; min-height:var\(--m-peek\)/);
});
