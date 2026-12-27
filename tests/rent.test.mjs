import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { centerToShow, cityCamera, containerPoint } from "../app/map-geo.ts";
import test from "node:test";
import { checkEligibility, CITY_RULES, LIMITS, LIMITS_SOURCES } from "../app/rent-eligibility.ts";
import { areaKey, BUILDINGS, districtRents, FEW_RENTS, firstView, groupKey, LAYOUTS, MIN_RENTS, RENT_COLORS, rentAnswer, rentColor, rentGap, rentSteps, SAME_BUILDING_LIMIT, stepColor, summarizeRents, WHOLE_CITY } from "../app/rent-market.ts";
import { currentOpenings, deadlineLabel, deadlineText, isStale, LISTING_STALE_DAYS, openingState } from "../app/rent-openings.ts";
import { insideDistrict } from "../scripts/district-shapes.mjs";
import { classifyRent, isCounted, rentRecords, rentRoad } from "../scripts/rent-records.mjs";
import { openBuildings, taipeiHomes } from "../scripts/refresh-rent-listings.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const json = async (path) => JSON.parse(await read(path));
const [rents, listings, { openings }] = await Promise.all([json("data/processed/rents.json"), json("data/processed/rent-listings.json"), json("data/manual/social-housing-openings.json")]);

const base = {
  交易標的: "租賃房屋", 主要用途: "住家用", 建物型態: "住宅大樓(11層含以上有電梯)", 備註: "", 租賃住宅服務: "", 出租型態: "整棟(戶)出租", "建物現況格局-房": "2",
  總額元: "25000", 租賃年月日: "1151001", 建物總面積平方公尺: "85", 租賃層次: "五層", 土地位置建物門牌: "新北市板橋區文化路一段１００巷２號５樓", 鄉鎮市區: "板橋區", 有無附傢俱: "有", 編號: "A",
};
const period = { from: "2025-12-27", to: "2026-12-27" };

test("social housing, renewals and landlord-to-operator leases never enter the ordinary rent", () => {
  assert.equal(classifyRent(base).kind, "market");
  assert.equal(classifyRent({ ...base, 租賃住宅服務: "一般代管" }).kind, "market");
  assert.equal(classifyRent({ ...base, 租賃住宅服務: "社會住宅代管" }).kind, "social");
  for (const change of [{ 租賃住宅服務: "社會住宅包租轉租" }, { 備註: "社會住宅包租代管計畫" }, { 租賃住宅服務: "一般包租" }, { 備註: "續租；" }, { 備註: "親友、員工、共有人或其他特殊關係間之租賃；" }, { 主要用途: "商業用" }, { 建物型態: "辦公商業大樓" }, { 交易標的: "車位" }]) {
    assert.equal(classifyRent({ ...base, ...change }).kind, null, JSON.stringify(change));
  }
});

test("one lease recorded once per flatmate counts once, but separate rooms at one address all count", () => {
  const shared = { ...base, 備註: "多人共同承租2；" };
  assert.equal(rentRecords([shared, { ...shared, 編號: "B" }], period).market.length, 1);
  const room = { ...base, 出租型態: "分租雅房", "建物現況格局-房": "1" };
  assert.equal(rentRecords([room, { ...room, 編號: "B" }], period).market.length, 2);
  assert.equal(rentRecords([{ ...base, 租賃年月日: "1141001" }], period).market.length, 0, "一年以前的租約不算");
});

test("a lease shows the road only, never the lane, number or floor of someone's home", () => {
  assert.equal(rentRoad("新北市板橋區文化路一段１００巷２號５樓", "板橋區"), "文化路一段");
  assert.equal(rentRoad("新北市汐止區新北市汐止區汐萬路一段1號", "汐止區"), "汐萬路一段");
  assert.equal(rentRoad("臺北市大安區復興南路二段３號", "大安區"), "復興南路二段");
  assert.equal(rentRoad("新北市板橋區縣民大道二段7號", "板橋區"), "縣民大道二段");
  assert.ok(Object.values(rents.records).flat().every((record) => !record[7] || !/[巷弄號樓]/u.test(record[7])));
});

test("floor area leaves out the parking space, and says nothing when it cannot be separated", () => {
  const area = (change) => rentRecords([{ ...base, ...change }], period).market[0].record[5];
  // 竹北隘口一街：總面積 211.94、車位 79.86 平方公尺，原本會顯示 64.1 坪
  assert.equal(area({ 交易標的: "租賃房屋+車位", 建物總面積平方公尺: "211.94", 車位面積平方公尺: "79.86" }), 40);
  assert.equal(area({ 交易標的: "租賃房屋+車位", 車位面積平方公尺: "0.0" }), null);
  assert.equal(area({}), 25.7);
});

test("published medians can be recomputed from the published leases", () => {
  for (const [place, records] of Object.entries(rents.records)) {
    const [city, district] = place.split("::");
    for (const [key, list] of Map.groupBy(records, ([, layout, building, parking]) => groupKey(layout, building, parking))) {
      assert.deepEqual(rents.summary[city][district][key].market, summarizeRents(list.filter(isCounted).map((record) => record[4])), `${place} ${key}`);
    }
  }
});

// 2026-12：信義區 2 房 108 筆有 86 筆在三個門牌的高價出租大樓，地圖上變成每月 120,000
test("one tower full of rentals cannot set the price of a whole district", () => {
  const tower = Array.from({ length: 40 }, (_, index) => ({ ...base, 編號: `T${index}`, 總額元: "120000", 租賃年月日: `11510${String(index % 28 + 1).padStart(2, "0")}`, 土地位置建物門牌: `新北市板橋區文化路一段１００號${index + 1}樓` }));
  const others = Array.from({ length: 9 }, (_, index) => ({ ...base, 編號: `O${index}`, 總額元: "30000", 土地位置建物門牌: `新北市板橋區民生路二段${index + 1}號3樓` }));
  const { market } = rentRecords([...tower, ...others], period);
  assert.equal(market.length, 49, "不計入行情的租約還是要留在逐筆紀錄裡");
  const counted = market.map(({ record }) => record).filter(isCounted);
  assert.equal(counted.length, SAME_BUILDING_LIMIT + 9);
  assert.equal(summarizeRents(counted.map((record) => record[4]))[0], 30000);
  assert.ok(counted.filter((record) => record[4] === 120000).every((record) => record[0] >= "2026-10-24"), "留下的要是最近的幾筆");
  // 同一棟不同格局各自計算；門牌不會寫進紀錄
  assert.equal(rentRecords([...tower.slice(0, 5), ...tower.slice(5, 10).map((row) => ({ ...row, "建物現況格局-房": "3" }))], period).market.filter(({ record }) => isCounted(record)).length, 10);
  assert.doesNotMatch(JSON.stringify(market), /號|door/);
});

test("the rent map greys out thin districts and darker always means dearer", async () => {
  const luminance = (color) => { const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)); return .2126 * r + .7152 * g + .0722 * b; };
  assert.ok(RENT_COLORS.every((color, index) => index === 0 || luminance(color) < luminance(RENT_COLORS[index - 1])));
  const known = new Set(JSON.parse(await read("data/map-blocks.json")).district.map(({ city, district }) => areaKey(city, district)));
  for (let layout = 0; layout < LAYOUTS.length; layout += 1) for (let building = 0; building < BUILDINGS.length; building += 1) for (const parking of [0, 1]) {
    const key = groupKey(layout, building, parking);
    const maps = ["market", "social"].map((kind) => districtRents(rents, key, kind));
    const steps = rentSteps(maps.flatMap((map) => [...map.values()].map(([median]) => median)));
    assert.ok(steps.length < RENT_COLORS.length && steps.every((step, index) => step % 500 === 0 && (index === 0 || step > steps[index - 1])), `${key} 的分界 ${steps}`);
    assert.equal(new Set([0, ...steps].map((_, level) => stepColor(level, steps))).size, steps.length + 1, `${key} 有兩級同色`);
    for (const map of maps) for (const [name, summary] of map) {
      assert.ok(known.has(name), `${name} 在地圖上找不到`);
      assert.ok(summary[3] >= MIN_RENTS && !name.endsWith(WHOLE_CITY));
      assert.equal(rentColor(summary[0], steps), stepColor(steps.filter((step) => summary[0] >= step).length, steps));
    }
  }
  assert.deepEqual([rentSteps([]), rentSteps([20000]), rentSteps([20000, 20000, 20000])], [[], [], []]);
});

test("every map pin sits inside the district it claims, and homes only get a rough position", () => {
  for (const opening of openings) assert.ok(insideDistrict(opening.city, opening.district, opening.latitude, opening.longitude), opening.name);
  for (const home of listings.homes.items) if (home.latitude !== null) {
    assert.ok(insideDistrict(home.city, home.district, home.latitude, home.longitude), `${home.id} ${home.district}`);
    assert.match(`${home.latitude},${home.longitude}`, /^\d+(\.\d{1,3})?,\d+(\.\d{1,3})?$/);
  }
  // 官網把文山區興隆路的房子標在大安區
  assert.equal(insideDistrict("臺北市", "文山區", 25.018915, 121.5486), false);
  assert.equal(insideDistrict("臺北市", "大安區", 25.018915, 121.5486), true);
});

test("the rent map fills the whole screen and moves directly, with one engine and the same fallback as the project map", async () => {
  const [map, project, hook, google, leaflet, page, css] = await Promise.all(["app/RentMap.tsx", "app/InteractiveMap.tsx", "app/use-map-engine.ts", "app/map-engine-google.ts", "app/map-engine-leaflet.ts", "app/RentWorkspace.tsx", "app/rent.css"].map(read));
  for (const source of [map, project]) assert.match(source, /useMapEngine\(containerRef, cameraRef, \{/);
  // 2026-12 使用者：「太小了」「我要直接整個螢幕都是地圖」。地圖固定鋪滿選單以下，不能再放回會捲動的窄欄
  assert.match(css, /\.rent-map \{ position:fixed; z-index:0; top:var\(--rent-top\); right:0; bottom:var\(--rent-peek\); left:0;/);
  assert.match(css, /\.rent-workspace \{ --rent-top:64px; --rent-peek:0px;/);
  assert.doesNotMatch(css, /\.rent-(?:map|workspace) \{[^}]*[ ;](?:max-width|height):/);
  // 滿版地圖直接用滾輪和單指操作，不能再出現「按住 ctrl 才能縮放」
  assert.match(google, /gestureHandling: "greedy"/);
  for (const source of [map, project, hook, google, leaflet]) assert.doesNotMatch(source, /cooperative|embedded|scrollWheelZoom: false|dragging: false/);
  // 面板和顏色說明浮在地圖上：標籤要避開，面板要能收起來，填過的資料切換分頁也不能不見
  assert.match(hook, /COVERS = "[^"]*\.rent-panel, \.rent-legend"/);
  assert.match(page, /aria-expanded=\{open\} aria-controls="rent-body"/);
  for (const tab of ["rent", "apply", "check"]) assert.ok(page.includes(`hidden={tab !== '${tab}'}`), tab);
  assert.doesNotMatch(page, /[上下]面的?(?:行政區選單|最便宜|「一般家庭)/, "內容分成三頁後，不能再說「上面」「下面」");
  assert.match(hook, /if \(mapKey\) failMap\(\)/);
  // 換縣市要沿用同一張地圖：加上 key 會重新建立，Google 會多算一次用量
  assert.doesNotMatch(page, /<RentMap[^>]* key=/);
  for (const source of [page, map]) assert.match(source, /地圖暫時無法載入，面板裡的行政區選單和清單一樣能用/);
  // 自己移動過地圖後，收起面板或縮放視窗都不能把地圖拉走
  assert.match(map, /onUserNavigate: \(\) => \{ movedRef\.current = true; \}/);
  assert.equal(map.match(/!movedRef\.current/g).length, 2);
});

test("thin samples are withheld or marked, and savings are only claimed within one district", () => {
  const summary = (value, count) => [value, value - 1000, value + 1000, count];
  const index = { summary: { 新北市: { 板橋區: { "4|0|0": { market: summary(35000, 87), social: summary(25040, 101) }, "5|0|0": { market: summary(1, MIN_RENTS - 1), social: summary(26000, FEW_RENTS - 1) } }, [WHOLE_CITY]: { "4|0|0": { market: summary(30000, 900), social: summary(20000, 900) }, "5|0|0": { market: summary(33000, 500) } } } } };
  const answer = (district, key, kind) => rentAnswer(index, "新北市", district, key, kind);
  assert.equal(rentGap(answer("板橋區", "4|0|0", "market"), answer("板橋區", "4|0|0", "social")), 10000);
  // 整個縣市的兩種房子集中在不同區，不能說便宜多少
  assert.equal(rentGap(answer(WHOLE_CITY, "4|0|0", "market"), answer(WHOLE_CITY, "4|0|0", "social")), null);
  assert.equal(answer("板橋區", "5|0|0", "market").scope, "city");
  assert.equal(answer("板橋區", "5|0|0", "social").few, true);
  assert.equal(rentGap(answer("板橋區", "5|0|0", "market"), answer("板橋區", "5|0|0", "social")), null);
  assert.equal(rentAnswer(index, "新北市", "板橋區", "6|0|0", "market"), null);
  for (const city of Object.keys(rents.summary)) {
    const { district, parking } = firstView(rents, city, 4, 0);
    const key = groupKey(4, 0, parking);
    // 資料每月更新三次，某縣市可能一時沒有任何一區夠比；有得比的時候，一打開就要看得到
    const comparable = Object.entries(rents.summary[city]).some(([name, groups]) => name !== WHOLE_CITY && [0, 1].some((option) => ["market", "social"].every((kind) => (groups[groupKey(4, 0, option)]?.[kind]?.[3] ?? 0) >= MIN_RENTS)));
    if (comparable) assert.notEqual(rentGap(rentAnswer(rents, city, district, key, "market"), rentAnswer(rents, city, district, key, "social")), null, `${city}一打開就沒有得比`);
  }
});

test("application deadlines count calendar days and closed ones disappear", () => {
  const opening = { ...openings[0], id: "x", buildings: ["F11"], city: "新北市", opensAt: "2026-11-30T09:00:00+08:00", closesAt: "2026-12-29T23:59:59+08:00" };
  const at = (text) => new Date(`${text}+08:00`);
  assert.deepEqual(deadlineText(opening.closesAt, at("2026-12-27T23:00:00")), { text: "剩 2 天", soon: true });
  assert.equal(deadlineText(opening.closesAt, at("2026-12-28T00:10:00")).text, "明天截止");
  assert.equal(deadlineText(opening.closesAt, at("2026-12-29T23:50:00")).text, "今天截止");
  assert.equal(deadlineLabel(opening.closesAt), "12/29（二）23:59");
  assert.equal(openingState(opening, at("2026-12-30T00:00:00")), "closed");
  const building = { no: "F11", city: "新北市", district: "板橋區", name: "光環安居", rooms: [] };
  const list = (fetchedAt, buildings, now) => currentOpenings([opening], { fetchedAt, items: buildings }, "新北市", at(now));
  assert.equal(list("2026-12-27", [building], "2026-12-28T12:00:00").listed.length, 1);
  assert.deepEqual(list("2026-12-27", [building], "2026-12-30T12:00:00"), { listed: [], unconfirmed: [], ended: [] }, "截止前抓的官網狀態不能當成還在招租");
  assert.equal(list("2027-01-03", [building], "2027-01-03T12:00:00").ended.length, 1);
  assert.equal(list("2026-12-27", [{ ...building, no: "Z99" }], "2026-12-28T12:00:00").unconfirmed.length, 1);
});

test("every opening on the site was read from its official notice", () => {
  for (const opening of openings) {
    // 截止後同一處可能用剩餘戶數重新招租，那是另一份公告
    if (listings.buildings.fetchedAt > opening.closesAt.slice(0, 10)) continue;
    for (const no of opening.buildings) {
      const official = listings.buildings.items.find((building) => building.no === no);
      if (!official || opening.waitlist) continue;
      assert.equal(official.district, opening.district);
      assert.deepEqual(opening.rooms.map((room) => room.units), official.rooms.map((room) => room.units), `${opening.name} 的戶數和官網不同`);
    }
  }
});

test("Taipei listings keep only homes still on offer, without photos or full addresses", () => {
  const row = { id: 1, houseStatus: 0, districtName: "萬華區", lat: 25.03153, lng: 121.503815, address: "莒光路112巷2號5樓", houseStyle: "三房型以上", houseType: "公寓", numberOfPlain: 31.35, rent: 22000, dateOfCreated: "2026-12-23T11:47:40", dateOfDeleted: null, photos: ["a.jpg"] };
  const homes = taipeiHomes([row, { ...row, id: 2, houseStatus: 3 }, { ...row, id: 3, dateOfDeleted: "2026-12-24" }]);
  assert.deepEqual(homes.map((home) => home.id), [1]);
  assert.equal(homes[0].road, "莒光路");
  assert.deepEqual([homes[0].latitude, homes[0].longitude], [25.032, 121.504]);
  for (const wrong of [{ districtName: "文山區" }, { lat: null }, { lat: 0, lng: 0 }]) assert.deepEqual([taipeiHomes([{ ...row, ...wrong }])[0].latitude, taipeiHomes([{ ...row, ...wrong }])[0].longitude], [null, null], JSON.stringify(wrong));
  assert.doesNotMatch(JSON.stringify(homes), /jpg|photo|巷|號/);
  assert.throws(() => taipeiHomes([{ id: 1 }]), /格式變了/);
  assert.throws(() => openBuildings({ Data: [] }), /格式變了/);
  const building = { NO_BUILD: "F11", NM_BUILD: "光環安居", CD_STATUS: "RENT", NM_CITY: "台北市", NM_TOWN: "板橋區", HFORM: [] };
  assert.deepEqual(openBuildings({ Data: [building, building, { ...building, NO_BUILD: "F01", CD_STATUS: "FINISH" }, { ...building, NO_BUILD: "Q01", NM_CITY: "嘉義市" }] }).map(({ no, city }) => [no, city]), [["F11", "臺北市"]]);
  assert.equal(isStale({ fetchedAt: "2026-12-27" }, new Date("2027-01-10T12:00:00+08:00")), false);
  assert.equal(isStale({ fetchedAt: "2026-12-27" }, new Date(Date.parse("2026-12-27T12:00:00+08:00") + (LISTING_STALE_DAYS + 1) * 86_400_000)), true);
});

test("eligibility follows the official 2026 table", () => {
  // 每人每月上限＝115 年最低生活費的 3.5 倍
  for (const [city, living] of Object.entries({ 臺北市: 20744, 新北市: 17750, 桃園市: 17186, 新竹市: 15515, 新竹縣: 15515 })) assert.equal(LIMITS[city].monthly, Math.round(living * 3.5), city);
  const answers = { people: 2, income: 1_200_000, ownsHome: "no", overAssets: "no", certificate: false };
  const check = (change, city = "新北市", level2Below = 26625) => checkEligibility(city, { ...answers, ...change }, level2Below);
  assert.deepEqual([check({}).social, check({}).managed, check({}).level], ["likely", "likely", 3]);
  assert.equal(check({ income: 600_000 }).level, 2);
  assert.equal(check({ income: 600_000, certificate: true }).level, 1);
  assert.equal(check({}, "新北市", null).level, null);
  // 四口之家年所得 150 萬：每人平均沒超過，但社會住宅還要看全家總額
  const family = check({ people: 4, income: 1_500_000 });
  assert.deepEqual([family.social, family.managed], ["unlikely", "likely"]);
  assert.deepEqual([check({ people: 1 }).social, check({ people: 1 }).managed], ["unlikely", "unlikely"]);
  assert.equal(check({ ownsHome: "yes" }).managed, "unlikely");
  assert.equal(check({ overAssets: "yes" }).social, "unlikely");
  const partial = check({ income: null, ownsHome: "" });
  assert.deepEqual([partial.social, partial.missing], ["incomplete", ["全家一年所得", "家裡有沒有房子"]]);
});

// 2026-12：新竹誤用了桃園的六縣市，會把在臺北、新北、桃園、基隆有房子的人說成不能申請
test("which cities count as already owning a home follows the national rule for each city", () => {
  const scope = (city) => LIMITS[city].homes.split("、").sort();
  const north = ["基隆市", "臺北市", "新北市", "桃園市"];
  assert.deepEqual(scope("臺北市"), [...north].sort());
  assert.deepEqual(scope("新北市"), [...north].sort());
  assert.deepEqual(scope("桃園市"), [...north, "新竹市", "新竹縣"].sort());
  for (const city of ["新竹市", "新竹縣"]) assert.deepEqual(scope(city), ["新竹市", "新竹縣"].sort());
  assert.match(LIMITS_SOURCES.managed.url, /^https:\/\/gazette\.nat\.gov\.tw\//);
  // 桃園市第 5 期自己加的條件要寫出來，也要寫還有哪裡沒有這個條件
  for (const phrase of ["45 歲以下", "新婚 2 年內", "未成年子女", "三代同堂", "弱勢", "護理師", "公車司機", "社工師", "第 4 期", "住都中心"]) assert.ok(CITY_RULES.桃園市.text.includes(phrase), phrase);
});

test("the rent page states money, sources and limits, and keeps income on the device", async () => {
  const page = await read("app/RentWorkspace.tsx");
  assert.doesNotMatch(page, /%|百分/, "差多少要寫金額，不寫百分比");
  assert.doesNotMatch(page, /localStorage|sessionStorage|sendBeacon|method:/, "所得不能存起來或送出去");
  assert.doesNotMatch(page, /規則取自臺北市/);
  // 填完所得再用滾輪捲面板，瀏覽器會把數字改掉（60 變 59）；全站的數字欄位一起擋
  assert.match(await read("app/Home.tsx"), /event\.target\.type === "number"\) event\.target\.blur\(\); \};\s+document\.addEventListener\("wheel", keepNumber/);
  // 新竹縣會自動換成含車位；換回來要回到原本選的，不能一直停在含車位
  assert.match(page, /firstView\(market, name, layout, building, wantedParking\)/);
  for (const phrase of ["也以那一次的招租公告為準", "新北市政府有沒有另外加條件未確認", "截止日未確認", "可能已經租出，以官網為準", "最後以官方審查為準", "資料不足", "只供參考", "出處："]) assert.ok(page.includes(phrase), phrase);
  assert.deepEqual([LAYOUTS.length, BUILDINGS.length], [7, 3]);
  const [update, css] = await Promise.all([read("scripts/update-all.mjs"), read("app/globals.css")]);
  for (const name of ["build-rent-market.mjs", "refresh-rent-listings.mjs", "\"rents.json\"", "\"rent-listings.json\""]) assert.ok(update.includes(name), name);
  // 提醒核對截止日只是通知，開 issue 失敗不能擋下網站發布
  const workflow = await read(".github/workflows/data-update.yml");
  const reminder = workflow.split("- name: ").find((step) => step.startsWith("有新的社會住宅招租時"));
  assert.match(reminder, /check-openings\.mjs\) \|\| \{ .+ exit 0; \}/);
  assert.match(reminder, /gh issue create .+ \|\| echo "::warning::/);
  // 2026-12：加了第三個分頁後，360px 寬的手機上方超出畫面
  assert.match(css, /@media\(max-width:400px\) \{ \.home-navigation \.nav-long \{ display:none; \}/);
});

test("a map that was taken down is never handed to the page", async () => {
  // Google 失敗換成 OpenStreetMap 的那一刻，租房地圖曾經去讀已經拆掉的舊地圖而出錯
  const hook = await readFile(new URL("../app/use-map-engine.ts", import.meta.url), "utf8");
  assert.match(hook, /created\?\.canvasKey === canvasKey \? created\.engine : null/);
  assert.match(hook, /setCreated\(\{ engine: next, canvasKey \}\)/);
  assert.match(hook, /queueMicrotask\(\(\) => current\?\.destroy\(\)\)/);
});

test("every open social housing pin is inside the first view and beside the panel", async () => {
  // 手機版為了看得到區名而拉近，曾把「3 處可申請」切在畫面左邊、林口整個看不到
  const { openings } = JSON.parse(await read("data/manual/social-housing-openings.json"));
  const margin = { x: 76, top: 48, bottom: 24 }, districts = [[25.17, 121.44], [24.95, 121.54], [25.07, 121.66], [24.97, 121.42]];
  // 寬、高、左邊被面板蓋住的寬度；手機的面板在底部，高度已經扣掉
  for (const [width, height, left] of [[320, 372, 0], [360, 544, 0], [375, 616, 0], [667, 317, 352], [768, 960, 0], [768, 960, 396], [1024, 704, 396], [1366, 704, 396], [1909, 848, 396], [1909, 848, 0]]) {
    const size = { width, height };
    // 標籤「可申請・剩 4 天」寬 142，左右各有 13 的留白；最小的 320px 手機只保證文字不被切到
    const half = width - left < 330 ? 58 : 71;
    for (const city of new Set(openings.map((opening) => opening.city))) {
      const points = openings.filter((opening) => opening.city === city).map((opening) => [opening.latitude, opening.longitude]);
      const { center, zoom } = cityCamera(districts, points, size, 11, left);
      assert.ok(zoom >= 11 && zoom <= 12, `${city} ${width}px zoom ${zoom}`);
      for (const point of points) {
        const at = containerPoint(point, center, zoom, size);
        assert.ok(at.x >= left + half && at.x <= width - half && at.y >= margin.top - 1 && at.y <= size.height - margin.bottom + 1, `${city} ${width}px ${JSON.stringify(at)}`);
      }
    }
  }
  const already = [25.0, 121.5];
  assert.deepEqual(centerToShow([already], already, 11, { width: 343, height: 400 }, margin), already, "看得到就不移動");
  // Google 移動後不會馬上回報新位置：先移動再讀位置，曾讓正式網站停在全景。位置要先算好，只移動一次
  const map = await read("app/RentMap.tsx"), start = map.indexOf("const aim = () => {"), focusing = map.slice(start, map.indexOf("    };", start));
  assert.match(focusing, /cityCamera\(points, urgent/);
  assert.equal(focusing.match(/engine\.setView\(/g).length, 1);
  assert.doesNotMatch(focusing, /engine\.(fit|getCenter|getZoom)\(/);
});
