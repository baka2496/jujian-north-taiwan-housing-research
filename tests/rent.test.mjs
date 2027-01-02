import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { centerToShow, containerPoint, revealPoint, viewCamera } from "../app/map-geo.ts";
import test from "node:test";
import { checkEligibility, CITY_FAMILY, CITY_RULES, familyRules, incomeBands, LIMITS, LIMITS_SOURCES } from "../app/rent-eligibility.ts";
import { BIG_PICTURE_KB, CITY_COLORS, commonCondition, homePlace, layoutsOf, openingPlace, placePhotos, placesFor, ROOM_CHOICES, roomText, shownRoom, usualRent, withRoomPictures } from "../app/rent-places.ts";
import { areaKey, BUILDINGS, districtRents, FEW_RENTS, groupKey, LAYOUTS, MIN_RENTS, RENT_COLORS, rentAnswer, rentColor, rentGap, rentSteps, SAME_BUILDING_LIMIT, stepColor, summarizeRents, WHOLE_CITY } from "../app/rent-market.ts";
import { buildingPage, currentOpenings, deadlineLabel, deadlineText, HOUSING_CENTRE, isStale, LISTING_STALE_DAYS, openingState, overdueRound, photoUrl, spokenPhone, telLink } from "../app/rent-openings.ts";
import { insideDistrict } from "../scripts/district-shapes.mjs";
import { classifyRent, isCounted, rentRecords, rentRoad } from "../scripts/rent-records.mjs";
import { FEATURES } from "../scripts/home-features.mjs";
import { mergeAlerts, newTaipeiRounds, openingNews, taipeiRounds } from "../scripts/check-openings.mjs";
import { homeDetail, openBuildings, roomPictures, taipeiHomes, taoyuanDetail, taoyuanHomes, withDetails, withPictures, withTaoyuanDetails } from "../scripts/refresh-rent-listings.mjs";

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
  const [map, project, hook, google, leaflet, page, css] = await Promise.all(["app/RentMap.tsx", "app/InteractiveMap.tsx", "app/use-map-engine.ts", "app/map-engine-google.ts", "app/map-engine-leaflet.ts", "app/RentWorkspace.tsx", "app/map.css"].map(read));
  const sheet = await read("app/Sheet.tsx");
  for (const source of [map, project]) assert.match(source, /useMapEngine\(containerRef, cameraRef, \{/);
  // 2026-12 使用者：「太小了」「我要直接整個螢幕都是地圖」。地圖固定鋪滿選單以下，不能再放回會捲動的窄欄
  assert.match(css, /\.rent-map \{ position:fixed; z-index:0; top:0; right:0; bottom:var\(--m-bottom\); left:0;/);
  assert.doesNotMatch(css, /\.rent-(?:map|workspace) \{[^}]*[ ;](?:max-width|height):/);
  // 滿版地圖直接用滾輪和單指操作，不能再出現「按住 ctrl 才能縮放」
  assert.match(google, /gestureHandling: "greedy"/);
  for (const source of [map, project, hook, google, leaflet]) assert.doesNotMatch(source, /cooperative|embedded|scrollWheelZoom: false|dragging: false/);
  // 面板和顏色說明浮在地圖上：標籤要避開，面板要能收起來，填過的資料切換分頁也不能不見
  assert.match(hook, /COVERS = "[^"]*\.sheet, \.map-pill, \.rent-legend"/);
  assert.match(sheet, /className="sheet-grab" aria-expanded=/);
  assert.match(page, /<Eligibility key=\{city\}/, "換到別的步驟再回來，答過的題目還在；換縣市標準不同，要重新回答");
  assert.match(hook, /if \(mapKey\) failMap\(\)/);
  // 換縣市要沿用同一張地圖：加上 key 會重新建立，Google 會多算一次用量
  assert.doesNotMatch(page, /<RentMap[^>]* key=/);
  for (const source of [page, map]) assert.match(source, /地圖暫時無法載入 清單一樣可以用/);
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

test("Taipei listings keep only homes still on offer, without full addresses", () => {
  const row = { id: 1, houseStatus: 0, districtName: "萬華區", lat: 25.03153, lng: 121.503815, address: "莒光路112巷2號5樓", houseStyle: "三房型以上", houseType: "公寓", numberOfPlain: 31.35, rent: 22000, dateOfCreated: "2026-12-23T11:47:40", dateOfDeleted: null, photos: ["524a52bd-74d3-45db-9f16-4821d164b07b.jpg", "ae3047f5-0181-45f7-a285-7bf9d05417c4.JPG", "../a.jpg"] };
  const homes = taipeiHomes([row, { ...row, id: 2, houseStatus: 3 }, { ...row, id: 3, dateOfDeleted: "2026-12-24" }]);
  assert.deepEqual(homes.map((home) => home.id), [1]);
  assert.equal(homes[0].road, "莒光路");
  assert.deepEqual([homes[0].latitude, homes[0].longitude], [25.032, 121.504]);
  for (const wrong of [{ districtName: "文山區" }, { lat: null }, { lat: 0, lng: 0 }]) assert.deepEqual([taipeiHomes([{ ...row, ...wrong }])[0].latitude, taipeiHomes([{ ...row, ...wrong }])[0].longitude], [null, null], JSON.stringify(wrong));
  assert.doesNotMatch(JSON.stringify(homes), /巷|號/);
  assert.deepEqual(homes[0].photos, ["524a52bd-74d3-45db-9f16-4821d164b07b", "ae3047f5-0181-45f7-a285-7bf9d05417c4"], "只收官網的照片編號");
  assert.deepEqual(taipeiHomes([{ ...row, photos: null }])[0].photos, []);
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
  for (const phrase of ["也以那一次的招租公告為準", "新北市政府有沒有另外加條件未確認", "截止日未確認", "可能已經租出 以{detail ? '業者說的' : '官網'}為準", "最後以官方審查為準", "資料不足", "只供參考", "出處 "]) assert.ok(page.includes(phrase), phrase);
  assert.deepEqual([LAYOUTS.length, BUILDINGS.length], [7, 3]);
  const [update, css] = await Promise.all([read("scripts/update-all.mjs"), read("app/globals.css")]);
  for (const name of ["build-rent-market.mjs", "refresh-rent-listings.mjs", "\"rents.json\"", "\"rent-listings.json\""]) assert.ok(update.includes(name), name);
  // 臺北市一次招租只收兩週，每月三次的更新可能太晚才發現，所以每天查
  const daily = await read(".github/workflows/openings-check.yml");
  assert.match(daily, /cron: "\d+ \d+ \* \* \*"/);
  assert.match(daily, /check-openings\.mjs/);
  // 2027-01-02 使用者：「我需要它會自動更新上線」。用 GITHUB_TOKEN 推的更新不會觸發 CI，要直接列在發布的清單裡
  assert.match(daily, /refresh-rent-listings\.mjs --homes/);
  assert.match(daily, /npm run data:check[\s\S]+git push origin HEAD:main/, "先檢查再寫入");
  const [, name] = /^name: (.+)$/m.exec(daily);
  assert.match(await read(".github/workflows/deploy.yml"), new RegExp(`workflows: \\[.*${name}.*\\]`));
  // 2026-12：加了第三個分頁後，360px 寬的手機上方超出畫面；分頁名稱都只留兩個字
  assert.match(css, /@media\(max-width:400px\) \{ \.site-header \.home-navigation button/);
});

test("a map that was taken down is never handed to the page", async () => {
  // Google 失敗換成 OpenStreetMap 的那一刻，租房地圖曾經去讀已經拆掉的舊地圖而出錯
  const hook = await readFile(new URL("../app/use-map-engine.ts", import.meta.url), "utf8");
  assert.match(hook, /created\?\.canvasKey === canvasKey \? created\.engine : null/);
  assert.match(hook, /setCreated\(\{ engine: next, canvasKey \}\)/);
  assert.match(hook, /queueMicrotask\(\(\) => current\?\.destroy\(\)\)/);
});

// 寬、高、左邊被面板蓋住的寬度；手機的面板在底部，高度已經扣掉
const SCREENS = [[320, 210, 0], [360, 312, 0], [375, 348, 0], [667, 311, 332], [844, 326, 332], [768, 960, 412], [1024, 704, 412], [1366, 704, 412], [1909, 848, 412], [1909, 848, 0]];

test("every house label is inside the first view and beside the panel", async () => {
  // 手機版為了看得到區名而拉近，曾把「3 處可申請」切在畫面左邊、林口整個看不到
  const { openings } = JSON.parse(await read("data/manual/social-housing-openings.json"));
  const places = [...openings.map(openingPlace), ...listings.homes.items.map(homePlace)].filter((place) => place.latitude !== null);
  const map = await read("app/RentMap.tsx");
  assert.match(map, /homeMargin = \(\) => \(\{ x: container\.clientWidth < 600 \? 68 : 80, y: container\.clientWidth < 600 && container\.clientHeight > 300 \? 88 : 56 \}\)/);
  for (const [width, height, left] of SCREENS) {
    const x = width < 600 ? 68 : 80;
    for (const city of new Set(places.map((place) => place.city))) {
      const points = places.filter((place) => place.city === city).map((place) => [place.latitude, place.longitude]);
      const { center, zoom } = viewCamera(points, { width, height }, left, { x, y: width < 600 && height > 300 ? 88 : 56, near: 13 });
      for (const point of points) {
        const at = containerPoint(point, center, zoom, { width, height });
        // 標籤底部對準房子，高 38；最寬的「NT$20,270 起」大約 132
        assert.ok(at.x >= left + 66 && at.x <= width - 66 && at.y >= 38 && at.y <= height, `${city} ${width}px ${JSON.stringify(at)}`);
      }
    }
  }
});

test("the five city names never overlap on the first screen", async () => {
  const blocks = JSON.parse(await read("data/map-blocks.json"));
  const anchors = blocks.city.map((shape) => ({ city: shape.city, point: [shape.label[1] / blocks.scale, shape.label[0] / blocks.scale] }));
  assert.deepEqual(anchors.map(({ city }) => city).sort(), Object.keys(CITY_COLORS).sort(), "每個縣市都要有顏色");
  for (const [width, height, left] of SCREENS) {
    const { center, zoom } = viewCamera(anchors.map(({ point }) => point), { width, height }, left, { x: 46, y: height < 260 ? 20 : 30, near: 10 });
    const placed = anchors.map(({ city, point }) => ({ city, ...containerPoint(point, center, zoom, { width, height }) }));
    placed.forEach((a, index) => {
      assert.ok(a.x - 39 >= left && a.x + 39 <= width && a.y >= 19 && a.y + 19 <= height, `${a.city} ${width}px`);
      for (const b of placed.slice(index + 1)) assert.ok(Math.abs(a.x - b.x) >= 78 || Math.abs(a.y - b.y) >= 38, `${a.city} ${b.city} ${width}px`);
    });
  }
});

test("picking a district only moves the map when that district is out of sight, and aiming moves it once", async () => {
  const margins = { x: 76, top: 48, bottom: 24 };
  const camera = { center: [25.0, 121.5], zoom: 11 }, margin = { x: 48, top: 32, bottom: 32 }, size = { width: 375, height: 348 };
  assert.equal(revealPoint([25.0, 121.5], camera, size, 0, margin), null);
  const moved = revealPoint([25.4, 121.5], camera, size, 0, margin);
  assert.ok(Math.abs(containerPoint([25.4, 121.5], moved, 11, size).y - 32) < 1);
  const already = [25.0, 121.5];
  assert.deepEqual(centerToShow([already], already, 11, { width: 343, height: 400 }, margins), already, "看得到就不移動");
  // Google 移動後不會馬上回報新位置：先移動再讀位置，曾讓正式網站停在全景。位置要先算好，只移動一次
  const map = await read("app/RentMap.tsx"), start = map.indexOf("const aim = () => {"), focusing = map.slice(start, map.indexOf("    };", start));
  assert.match(focusing, /viewCamera\(points, size\(\), coveredRef\.current, margin\)/);
  assert.equal(focusing.match(/engine\.setView\(/g).length, 1);
  assert.doesNotMatch(focusing, /engine\.(fit|getCenter|getZoom)\(/);
});

// 2026-12 使用者：「我覺得用起來很不直覺，不知道到底在幹嘛」「我需要一個連三歲小孩都會用的UIUX」
test("the rent page opens on a map of prices and never guesses hidden conditions", async () => {
  const [page, map, css, home] = await Promise.all(["app/RentWorkspace.tsx", "app/RentMap.tsx", "app/rent.css", "app/Home.tsx"].map(read));
  // 2027-01 使用者選了地圖風格：一打開就是各區租金，縣市、區、房型在地圖上方
  assert.match(page, /const FIRST: View = \{ step: 'see', city: '', layout: 2, rent: 15000, show: 'areas', district: WHOLE_CITY, place: null, only: null \};/);
  const prices = await read("app/RentPrices.tsx");
  for (const label of ["縣市", "行政區", "房型"]) assert.ok(page.includes(`<Pick label="${label}"`), label);
  // 和行情頁同一個算法：不含車位、同一門牌重複太多的不算；租約太少不報行情
  assert.match(prices, /row\[1\] === layout && !row\[3\] && !\(row\[8\] & 4\)/);
  assert.match(prices, /rents\.length < MIN_RENTS\) return <p className="rent-note">租約太少 看不出行情/);
  assert.ok(page.includes("我能申請嗎"));
  // 不用打字；下拉選單只能放在收起來的「租金怎麼算的、換條件」裡
  assert.doesNotMatch(page, /<input|<textarea/);
  const details = page.slice(page.indexOf("function RentDetails("), page.indexOf("function Records("));
  assert.equal(details.match(/<select/g).length, page.match(/<select/g).length);
  assert.match(details, /return \(\s+<details className="rent-details"><summary>/);
  // 地圖一次只畫一件事：有租金顏色的時候沒有房子標籤，有房子標籤的時候沒有租金顏色
  assert.match(map, /if \(scene\.kind !== 'areas'\) \{\s+engine\.setAreas\(cityAreas\(\)\);\s+engine\.setPins\(scene\.kind === 'cities' \? cityPins\(\) : scene\.kind === 'homes' \? homePins\(scene\.pins, scene\.selected\) : \[\]\);\s+return;/);
  assert.equal(map.match(/homePins\(/g).length, 1);
  // 主要按鈕要夠大、字要夠大
  const rule = (selector) => css.slice(css.indexOf(`\n${selector} {`), css.indexOf("}", css.indexOf(`\n${selector} {`)));
  const size = (selector, property) => Number(rule(selector).match(new RegExp(`[ ;{]${property}:(\\d+)px`))?.[1]);
  const look = await read("app/map.css");
  for (const name of ["rent-switch button", "rent-actions > :is(a,button)", "main-button", "map-chip", "round"]) assert.ok(Number(look.split(`.${name} {`)[1].match(/min-height:(\d+)px/)?.[1] || look.split(`.${name} {`)[1].match(/[ ;]height:(\d+)px/)[1]) >= 44, name);
  for (const selector of [".rent-hero p", ".rent-switch button", ".rent-places span span", ".rent-actions > a,.rent-actions > button", ".rent-ranks button", ".rent-more"]) assert.ok(size(selector, "font-size") >= 16, selector);
  // 手機往回滑就是回上一步；所得不能放進網址或瀏覽紀錄
  assert.match(page, /window\.history\[newStep \? 'pushState' : 'replaceState'\]\(\{ rent: next \}, ''\)/);
  assert.doesNotMatch(page.match(/type View = \{.+\};/)[0], /income|people|answers/);
  assert.match(home, /window\.addEventListener\("popstate", followMode\)/);
});

test("every big room button leads to an answer, in every city", () => {
  assert.deepEqual(ROOM_CHOICES.map(({ layout }) => layout), [1, 2, 3, 4, 5, 6]);
  for (const city of Object.keys(CITY_COLORS)) for (const { layout, name } of ROOM_CHOICES) {
    const { building, parking } = commonCondition(rents, city, layout), counts = BUILDINGS.flatMap((_, type) => [0, 1].map((option) => rents.summary[city][WHOLE_CITY]?.[groupKey(layout, type, option)]?.market?.[3] ?? 0));
    const count = rents.summary[city][WHOLE_CITY]?.[groupKey(layout, building, parking)]?.market?.[3] ?? 0;
    // 電梯大樓不含車位夠多就用它，不夠才換成筆數最多的那一種
    assert.ok(building === 0 && parking === 0 && count >= FEW_RENTS || count === Math.max(...counts), `${city} ${name}`);
  }
});

test("houses match the room type, sort by deadline then rent, and compare within the same district only", async () => {
  assert.deepEqual(["套房", "獨立套房", "一房型", "二房型", "三房型以上", "四房型", "雅房", "2房", "店面"].map(layoutsOf), [[2], [2], [3], [4], [5, 6], [6], [1, 0], [4], []]);
  const { openings } = JSON.parse(await read("data/manual/social-housing-openings.json"));
  const places = [...openings.map(openingPlace), ...listings.homes.items.map(homePlace)];
  for (const place of places) for (const room of place.rooms) assert.ok(room.layouts.length, `${place.title} 的房型看不懂`);
  for (const city of Object.keys(CITY_COLORS)) for (const { layout } of ROOM_CHOICES) {
    const { shown, matched } = placesFor(places, city, layout);
    assert.ok(shown.every((place) => place.city === city));
    if (matched) for (const place of shown) assert.ok(shownRoom(place, layout).layouts.includes(layout));
    const order = shown.map((place) => [place.opening?.closesAt ?? "9999", shownRoom(place, layout).rent]);
    order.slice(1).forEach(([closes, rent], index) => assert.ok(closes > order[index][0] || closes === order[index][0] && rent >= order[index][1]));
  }
  // 「三房型以上」可能是 3 房，拿 4 房的行情比會說得太便宜
  const large = homePlace({ id: 1, city: "臺北市", district: "萬華區", road: null, layout: "三房型以上", building: "公寓", rent: 22000, latitude: null, longitude: null });
  assert.equal(roomText(shownRoom(large, 6)), "3 房以上");
  const usual = usualRent(rents, large, 5);
  if (usual) assert.deepEqual(usual, rents.summary.臺北市.萬華區["5|1|0"].market);
  assert.equal(usualRent({ summary: { 臺北市: { 萬華區: { "5|1|0": { market: [1, 1, 1, FEW_RENTS - 1] } }, [WHOLE_CITY]: { "5|1|0": { market: [1, 1, 1, 900] } } } } }, large, 5), null, "這一區筆數不夠就不比，不能拿整個縣市來比");
});

// 2026-12 使用者：「為甚麼看不到房間的照片」
test("homes show their own photos with the source", async () => {
  const [page, photos, css] = await Promise.all(["app/RentWorkspace.tsx", "app/RentPhotos.tsx", "app/rent.css"].map(read));
  const homes = listings.homes.items;
  assert.ok(homes.filter((home) => home.photos?.length).length >= homes.length / 2, "大部分房子都該有照片；沒有的話是官網格式變了");
  const all = homes.flatMap((home) => home.photos ?? []);
  assert.equal(new Set(all).size, all.length, "同一張照片不能出現在兩個房子");
  assert.equal(photoUrl(all[0], 480), `https://leasing-and-management.udd.gov.taipei/housephotos/${all[0]}_480.webp`);
  assert.match(page, /<PlaceThumb place=\{item\} layout=\{layout\} \/>/, "清單要有縮圖");
  assert.ok(page.indexOf("<RentPhotos") > 0 && page.indexOf("<RentPhotos") < page.indexOf('<div className="rent-hero">', page.indexOf("function PlaceDetail(")), "照片放在細節最上面");
  assert.match(page, /'房源和照片' : '房源'\}出處 /, "授權條件是要註明出處");
  // 官網斷線時要有替代內容；看照片不把我們的網址告訴別人
  assert.equal(photos.match(/<img /g).length, photos.match(/onError=/g).length);
  assert.equal(photos.match(/<img /g).length, photos.match(/referrerPolicy="no-referrer"/g).length);
  assert.match(photos, /照片現在讀不到 可以到官網看/);
  // 放大要停在按下去的那一張：視窗得在捲動以前打開
  assert.match(photos, /useLayoutEffect\(\(\) => \{ if \(!dialog\.current\?\.open\) dialog\.current\?\.showModal\(\)/);
  // 左右翻的按鈕夠大
  assert.ok(Number(css.match(/\.rent-photos-turn,\.rent-zoom-close \{[^}]*width:(\d+)px/)[1]) >= 48);
});

// 2026-12-28 使用者：「看不到阿」。把官網整頁嵌進來，那一頁第一次打開要下載 119 MB，一直停在「照片打開中」
test("social housing photos open at once and never pull megabytes without asking", async () => {
  const [page, photos, css] = await Promise.all(["app/RentWorkspace.tsx", "app/RentPhotos.tsx", "app/rent.css"].map(read));
  assert.doesNotMatch(photos + page, /<iframe/, "不能把別人的整頁網站嵌進來等它載完");
  // 縣市自己的社會住宅沒有住都中心的照片頁
  for (const opening of openings.filter(({ office }) => !office)) {
    assert.ok(opening.buildings.includes(opening.photoBuilding), opening.name);
    const official = listings.buildings.items.find((building) => building.no === opening.photoBuilding);
    if (!official) { assert.ok(listings.buildings.fetchedAt > opening.closesAt.slice(0, 10), `${opening.name} 還在受理，官網卻沒有這一棟`); continue; }
    const place = withRoomPictures(openingPlace(opening), listings.buildings.items);
    assert.equal(place.picturesOf, official.name);
    for (const room of opening.rooms) {
      const layout = layoutsOf(room.name)[0], { photos: shown, big, bigMb } = placePhotos(place, layout);
      assert.ok(shown.some(({ plan }) => !plan), `${opening.name} ${room.name} 至少要有一張馬上看得到的照片`);
      const known = (id) => official.pictures.find(({ file }) => file === id);
      assert.ok([...shown, ...big].every(({ id }) => known(id).room === room.name), "選 2 房就只看 2 房的照片");
      assert.ok(shown.every(({ id }) => known(id).kb <= BIG_PICTURE_KB) && big.every(({ id }) => known(id).kb > BIG_PICTURE_KB));
      assert.ok(shown.reduce((total, { id }) => total + known(id).kb, 0) < 4096, `${opening.name} ${room.name} 自動下載的照片加起來要在 4 MB 以下`);
      if (big.length) assert.ok(bigMb >= 1);
      for (const { caption, plan } of [...shown, ...big]) assert.equal(caption, plan ? "格局圖" : opening.showroom ? "示範屋，租的時候沒有家具" : undefined);
    }
  }
  // 大檔案要按了才下載，按之前先看到有多大；下載中要寫出來
  assert.match(photos, /added === null \? \[\] : big/);
  assert.match(photos, /檔案大 要下載約 \{bigMb\} MB/);
  assert.match(photos, /照片打開中…/);
  // 照片直接讀官網並註明出處；一張都沒有時才給官網連結
  assert.equal(photoUrl("261113/a.b.jpg", 960), "https://www.socialhousing.tw/portal/Room/261113/a.b.jpg");
  assert.equal(buildingPage("F11"), "https://www.socialhousing.tw/portal/BuildDetail?BuildingType=Normal&BuildingNo=F11");
  assert.match(page, /照片出處 <Out href=\{buildingPage\(opening\.photoBuilding\)\}>/);
  assert.match(css, /\.rent-photos-strip img\.plan \{ object-fit:contain/, "格局圖不能被裁掉");
});

test("official room pictures are read by name and size only, and survive an outage", async () => {
  const room = (over = {}) => ({ NM_ROOM: "二房型", IMGS: [{ FILE_PATH: "Room\\261113\\a.b.jpg" }, { FILE_PATH: "Room\\261113\\big.JPG" }, { FILE_PATH: "Room\\261113\\gone.jpg" }], LAYOUT_PATH: "Room\\261109\\plan.png", ...over });
  const payload = { Data: { ROOMS: [room()] } };
  assert.deepEqual(roomPictures(payload).map(({ file, plan }) => [file, plan]), [["261113/a.b.jpg", undefined], ["261113/big.JPG", undefined], ["261113/gone.jpg", undefined], ["261109/plan.png", true]]);
  for (const bad of [{}, { Data: { ROOMS: [] } }, { Data: { ROOMS: [room({ IMGS: [{ FILE_PATH: "https://example.com/x.jpg" }] })] } }]) assert.throws(() => roomPictures(bad), /格式變了/);

  const list = [{ no: "F11", name: "甲" }, { no: "F12", name: "乙" }, { no: "F13", name: "丙" }, { no: "F04", name: "丁" }], old = [{ room: "套房", file: "1/old.jpg", kb: 9 }];
  const asked = [], warn = console.warn; console.warn = () => {};
  try {
    const result = await withPictures(list, [{ no: "F12", pictures: old }], new Set(["F11", "F12", "F13"]), async (url) => { asked.push(url); if (url.includes("F11")) return payload; throw new Error("斷線"); }, async (url) => url.includes("gone") ? null : url.includes("big") ? 16_000_000 : 200_000);
    assert.deepEqual(result[0].pictures.map(({ file, kb }) => [file, kb]), [["261113/a.b.jpg", 196], ["261113/big.JPG", 15625], ["261109/plan.png", 196]], "官網已經拿掉的照片不列");
    assert.deepEqual([result[1].pictures, result[2].pictures, result[3].pictures], [old, undefined, undefined], "讀不到就沿用上次");
    assert.equal(asked.length, 3, "沒有要顯示的那一棟不用去問");
  } finally { console.warn = warn; }
});

// 2026-12 使用者：「沒辦法自我自己的網站就處理完嗎，一定要跳到別的網站嗎」
test("each home page gives the agency's phone, floor and equipment", async () => {
  const cell = (name, on) => `<div class="col text-center align-middle house-info-icon${on ? "" : "-disabled"}"><div class="rounded-pill"><svg><path d="M1"/></svg></div><div class="text-center fw-bold text-nowrap${name === "車位" ? " house" : ""}">${name}</div></div>`;
  const fact = (name, value) => `<div class="col-6 text-body-secondary">${name}</div>\n<div class="col-6">${value}</div>`;
  const html = (on, phone = "02-23685670") => `<div class="mb-2 fs-4">&#x5D14;媽媽</div> <div class="mb-2 text-body-secondary"> 物件編號： A1H00500179 </div><div><svg></svg><div class="ms-2 fs-5">${phone}</div></div>${fact("臥室數", "1間")}${fact("廳數", "0間")}${fact("衛浴數", "1間")}${fact("樓層數", "3樓")}${fact("總樓層數", "7樓")}${fact("屋齡", "58年")}${fact("面積", "8.98坪")}${FEATURES.map((name) => cell(name, on.includes(name))).join("")}`;
  assert.deepEqual(homeDetail(html(["無障礙", "冰箱"])), { agency: "崔媽媽", phone: "02-23685670", caseNo: "A1H00500179", bedrooms: 1, halls: 0, baths: 1, floor: 3, floors: 7, age: 58, area: 8.98, features: ["無障礙", "冰箱"] }, "車位沒有標，不能把隔壁的無障礙也算成沒有");
  assert.throws(() => homeDetail(html([], "請洽業者")), /格式變了/);
  assert.throws(() => homeDetail(html([]).replace("警衛", "保全")), /格式變了/);

  const warn = console.warn; console.warn = () => {};
  try {
    const read = async (url) => { if (url === "ok") return html(["冷氣"]); throw new Error("斷線"); };
    const [ok, kept, lost, other] = await withDetails([{ id: 1, url: "ok", area: 8.98 }, { id: 2, url: "x", area: 1 }, { id: 3, url: "x", area: 1 }, { id: 4, url: "ok", area: 20 }], [{ id: 2, detail: { phone: "02-11112222" } }], read);
    assert.deepEqual([ok.detail.features, kept.detail.phone, lost.detail, other.detail], [["冷氣"], "02-11112222", null, null], "讀不到就沿用上次；沒有上次、或坪數對不上，就留空");
  } finally { console.warn = warn; }

  const homes = listings.homes.items;
  assert.ok(homes.filter((home) => home.detail).length >= homes.length / 2, "大部分房子都該有電話；沒有的話是官網格式變了");
  assert.deepEqual([spokenPhone("02-23685670"), spokenPhone("03-3324700#1125"), telLink("02-23685670"), telLink("03-3324700#1125")], ["02-2368-5670", "03-332-4700 轉 1125", "tel:+886223685670", "tel:+88633324700,1125"]);
  // 知道是 3 房，就不會也出現在「4 房以上」
  const three = homes.find((home) => home.layout === "三房型以上" && home.detail?.bedrooms === 3);
  assert.deepEqual([homePlace(three).rooms[0].layouts, homePlace({ ...three, detail: null }).rooms[0].layouts], [[5], [5, 6]]);
});

test("everything except the final application happens without leaving the site", async () => {
  const [page, css] = await Promise.all(["app/RentWorkspace.tsx", "app/rent.css"].map(read));
  const part = (name) => page.replaceAll("\r\n", "\n").split(name)[1].split("\n}\n")[0];
  const detail = part("function PlaceDetail("), actions = detail.slice(detail.indexOf('<div className="rent-actions">'), detail.indexOf("</div>", detail.indexOf('<div className="rent-actions">')));
  assert.deepEqual(actions.match(/<Out[^>]*>/g), ["<Out href={buildingPage(opening.photoBuilding)}>", "<Out href={home.url}>"], "房子細節的大按鈕只有讀不到照片或電話時才去官網");
  assert.match(actions, /opening\?\.photoBuilding && !place\.pictures && <Out/);
  assert.match(actions, /home && !detail && <Out/);
  assert.match(actions, /onClick=\{onApply\}>怎麼申請</);
  const guide = part("function ApplyGuide(").replace(/<details[\s\S]*?<\/details>/g, "");
  assert.deepEqual(guide.match(/<Out[^>]*>/g), ["<Out href={opening.applyUrl}>"], "申請準備頁只有最後送出才去官網");
  assert.match(guide, /只有這一步要去官網/);
  assert.match(guide, /telLink\(office\.phone\)/);
  assert.match(page, /office = opening\.office \?\? HOUSING_CENTRE/);
  assert.match(HOUSING_CENTRE.phone, /^02-8979-1799$/);
  // 官網沒標不等於沒有
  assert.match(page, /沒寫到的 打電話時問一下/);
  // 按鈕區的樣式只給直接放在裡面的按鈕
  assert.doesNotMatch(css, /\.rent-actions (?:a|button|\.)/);
});

test("the lowest rent always says who it is for", async () => {
  // 2026-12 上線後發現：「一個月最低 NT$20,270」其實只是一般家庭的最低，有低收證明的是 NT$12,420 起，收入較高的要付到 NT$26,930
  const { openings } = JSON.parse(await read("data/manual/social-housing-openings.json"));
  for (const opening of openings) openingPlace(opening).rooms.forEach((room, index) => {
    const { level1, level2, level3, level4 = level3 } = opening.rooms[index].rent;
    assert.deepEqual([room.certificate, room.rent, room.highest], [Math.min(...level1), Math.min(...level2, ...level3), Math.max(...level2, ...level3, ...level4)], opening.name);
  });
  const page = await read("app/RentWorkspace.tsx");
  assert.match(page, /\{opening \? '一般家庭每月最低' : '一個月'\}/);
  assert.match(page, /月租看收入 一般家庭收入較高的最多 \{money\(room\.highest\)\} 有低收或中低收證明的 \{money\(room\.certificate\)\} 起/);
  assert.match(page, /「起」是一般家庭的最低月租，有低收或中低收證明的更低/);
});

test("the income buttons split exactly where the answer changes", () => {
  for (const city of Object.keys(LIMITS)) for (const people of [1, 2, 3, 4, 8]) for (const level2Below of [null, 26625]) {
    const bands = incomeBands(city, people, level2Below), { household, monthly } = LIMITS[city], managed = monthly * 12 * people;
    const answer = (income) => { const { social, managed: rented, level } = checkEligibility(city, { people, income, ownsHome: "no", overAssets: "no", certificate: false }, level2Below); return `${social}|${rented}|${level}`; };
    const cuts = [...(level2Below && level2Below * 12 * people < household ? [level2Below * 12 * people] : []), Math.min(household, managed), managed].filter((cut, index, all) => all.indexOf(cut) === index).sort((a, b) => a - b);
    assert.equal(bands.length, cuts.length + 1);
    bands.forEach(({ income }, index) => {
      const from = index ? cuts[index - 1] + 1 : 0, to = index < cuts.length ? cuts[index] - 1 : cuts[index - 1] * 3;
      for (const value of [from, income, to]) assert.equal(answer(value), answer(income), `${city} ${people} 人 ${value}`);
    });
  }
  // 按鈕選的是範圍，不能寫出「你平均每人多少」這種使用者沒填過的數字
  const { reasons } = checkEligibility("新北市", { people: 1, income: 9_999_999, ownsHome: "no", overAssets: "no", certificate: false });
  assert.ok(reasons.length && reasons.every((reason) => !/833,333|999\.9/.test(reason)));
});

// 2027-01-01：使用者看到「同戶籍的長輩和小孩」後問「阿公阿罵算嗎」
test("the household question says who counts, including grandparents", async () => {
  const page = await read("app/RentWorkspace.tsx");
  assert.match(page, /ask: '家裡有幾個人', note: '[^']*同一個戶號[^']*祖父母/);
  assert.match(page, /at === 0 && <FamilyRules city=\{city\}/);
  for (const city of Object.keys(LIMITS)) {
    const rule = (who) => familyRules(city).find((row) => row.who.includes(who)).counts;
    assert.match(rule("祖父母（含外祖父母）"), /同一個戶號才算/);
    assert.match(rule("配偶"), /戶籍分開也算/);
    assert.match(rule("兄弟姊妹"), /^不算。例外/);
  }
  assert.match(familyRules("新北市").find((row) => row.who === "兄弟姊妹").counts, /新北市自辦社宅沒有這個例外/);
  assert.match(familyRules("桃園市").find((row) => row.who.startsWith("公婆")).counts, /桃園市自辦社宅、中央社宅和包租代管，跟配偶同戶號也算/);
  for (const { source } of Object.values(CITY_FAMILY)) assert.match(source.url, /^https:\/\//);
});

// 2027-01-02 使用者問「那夠完善嗎」：臺北市自辦社宅沒有人在看，招租只收兩週，很容易漏掉
test("a new Taipei City round is noticed until someone fills it in", () => {
  const block = (name, from, to) => `<h2 class="x">${name}</h2><div><h4>\n 時間 <span>${from}</span> 起至 <span>${to}</span> 止\n</h4></div>`;
  const rounds = taipeiRounds(`<h2>最新消息</h2>${block("臺北市興隆I區、福國、錦州社會住宅招租案", "115年10月30日9時", "115年11月13日17時")}${block("小彎招租案", "115年7月27日9時", "115年8月10日17時30分")}`);
  assert.deepEqual(rounds[0], { name: "臺北市興隆I區、福國、錦州社會住宅招租案", opensAt: "2026-10-30T09:00:00+08:00", closesAt: "2026-11-13T17:00:00+08:00" });
  assert.equal(rounds[1].closesAt, "2026-08-10T17:30:00+08:00");
  assert.equal(newTaipeiRounds(rounds, [], new Date("2026-10-20T09:00:00+08:00")).length, 1, "還沒開始收件也要先提醒");
  assert.equal(newTaipeiRounds(rounds, [{ city: "臺北市", office: {}, closesAt: "2026-11-13T17:00:00+08:00" }], new Date("2026-11-01T09:00:00+08:00")).length, 0);
  assert.equal(newTaipeiRounds(rounds, [], new Date("2027-01-02T09:00:00+08:00")).length, 0);
  assert.throws(() => taipeiRounds("<h2>改版了</h2>"), /格式變了/);
  // 招租網站連不上的縣市看政府新聞：內政部的日期在標題前一格，桃園寫在標題裡
  const news = openingNews(`<td><span>115-11-23</span></td><td><a href="a">社宅來相伴！中央社宅登場 第4季6案1,672戶公告招租</a></td>
    <a href="b">115-12-24 桃園挺社工！社宅10%保障名額</a><a href="c">116-01-05 平鎮社會住宅開放申請</a><td>2027-01-06</td><a href="d">包租代管說明會</a>`);
  assert.deepEqual(news, [{ title: "社宅來相伴！中央社宅登場 第4季6案1,672戶公告招租", day: "2026-11-23" }, { title: "116-01-05 平鎮社會住宅開放申請", day: "2027-01-05" }]);
  assert.throws(() => openingNews("<p>改版了</p>"), /格式變了/);
});

test("a city with nothing open says so, with the day it was checked", async () => {
  const { idle } = await json("data/manual/social-housing-openings.json"), page = await read("app/RentWorkspace.tsx");
  assert.deepEqual(Object.keys(idle).sort(), Object.keys(CITY_COLORS).sort());
  assert.match(idle.桃園市.text, /未確認/, "上一期結束後還收不收沒有查到，不能寫成沒有");
  for (const city of ["新竹市", "新竹縣"]) assert.match(idle[city].text, /沒有查到/);
  assert.match(page, /data\.idle\[name\]\.text\} \{slash\(data\.idle\[name\]\.checkedAt\)\} 查過/);
});

// 2026-12-31：網站只收住都中心的社會住宅，新北市自己的 9 處正在受理，頁面卻沒有列
test("city-run social housing is listed with its own office, tiers and drop-off places", async () => {
  const page = await read("app/RentWorkspace.tsx");
  const own = openings.filter((opening) => opening.office), at = new Date("2026-12-31T12:00:00+08:00");
  assert.equal(own.length, 9);
  assert.equal(currentOpenings(openings, listings.buildings, "新北市", at).listed.filter(({ office }) => office).length, 9);
  for (const opening of own) {
    assert.deepEqual([opening.waitlist, opening.photoBuilding, opening.closesAt], [true, null, "2027-01-12T16:00:00+08:00"], opening.name);
    assert.equal(opening.office.places.length, 2);
    const place = withRoomPictures(openingPlace(opening), listings.buildings.items);
    assert.equal(place.pictures, undefined);
    assert.ok(opening.rooms.every((room, index) => place.rooms[index].highest === room.rent.level4[1]), "收入最高的一階也要算進去");
  }
  assert.equal(openingState(own[0], new Date("2027-01-12T16:01:00+08:00")), "closed");
  // 排候補不能只寫「可以申請」，清單和細節都要講清楚
  assert.equal(page.match(/不是現在就有空屋/g).length, 3);
  // 讀不到新北市的公告頁，所以太久沒有新的一筆就要提醒
  assert.equal(overdueRound(openings, "新北市", at), null);
  assert.equal(overdueRound(openings, "新北市", new Date("2027-05-13T12:00:00+08:00")), "2027-01-12");
  assert.equal(overdueRound(openings, "桃園市", at), null);
});

// 2027-01-01 使用者：「為甚麼社宅和包租代管不見了」
test("social housing and managed rentals have their own pages that need no conditions first", async () => {
  const [page, home] = await Promise.all(["app/RentWorkspace.tsx", "app/Home.tsx"].map(read));
  for (const hash of ["#social", "#managed"]) assert.ok(home.includes(`openRent("${hash}")`) && page.includes(`hash === '${hash}'`), hash);
  const social = page.slice(page.indexOf("{step === 'social' && <>"), page.indexOf("{step === 'see' && place"));
  // 五個縣市、所有房型一起列；不能只列出目前選的房型，否則看起來像沒有
  assert.match(social, /cities\.map\(\(name\) =>/);
  assert.match(social, /places\.filter\(\(item\) => item\.opening && item\.city === name\)/);
  assert.doesNotMatch(social, /\bshown\b|matched/);
  assert.match(page, /<ManagedGuide city=\{city\} layout=\{layout\} managed=\{data\.managed\[city\]\} home=/);
});

// 2026-12-31：公告「各身分別分配房型」裡，土城大安、土城永和的三房沒有「一般戶」，第一版只寫「3 人以上才能申請」，會讓人白準備文件
test("rooms that do not take ordinary households say so everywhere", async () => {
  const limited = openings.flatMap((opening) => opening.rooms.filter(({ onlyFor }) => onlyFor).map((room) => `${opening.name}${room.name}`));
  assert.deepEqual(limited, ["土城大安社會住宅三房型", "土城永和社會住宅三房型"]);
  for (const opening of openings) openingPlace(opening).rooms.forEach((room, index) => assert.equal(room.onlyFor, opening.rooms[index].onlyFor, opening.name));
  for (const { rooms } of openings.filter(({ office }) => office)) for (const { onlyFor } of rooms) {
    if (onlyFor === null) continue;
    for (const word of ["結婚 2 年內", "未滿 18 歲", "懷孕也算", "低收"]) assert.ok(onlyFor.detail.includes(word), word);
  }
  const page = await read("app/RentWorkspace.tsx");
  assert.match(page, /shownRoom\(item, layout\)\.onlyFor!\.short/, "清單");
  assert.equal(page.match(/<RoomLimits opening=\{opening\} \/>/g).length, 2, "細節和申請頁");
  assert.match(page, /<span>\{item\.onlyFor\.short\}<\/span>/, "租金表");
  assert.match(page, /有些房型不是每個家庭都能申請/, "我能申請嗎的結果");
});

test("every city says who to call for managed rentals, and what to bring", async () => {
  const { cities } = await json("data/manual/managed-agencies.json"), page = await read("app/RentWorkspace.tsx");
  assert.deepEqual(Object.keys(cities).sort(), Object.keys(CITY_COLORS).sort());
  for (const [city, { agencies }] of Object.entries(cities)) {
    assert.ok(agencies.some(({ note }) => note === "政府單位"), `${city}要有政府單位的電話`);
    assert.equal(new Set(agencies.map(({ phone }) => phone)).size, agencies.length);
  }
  // 2027-01-02 讀到住都中心的名單：新竹直接列出來，北北桃的收在下面
  for (const city of ["新竹市", "新竹縣"]) assert.equal(cities[city].agencies.filter(({ note }) => !note).length, 3);
  assert.deepEqual(["臺北市", "新北市", "桃園市"].map((city) => new Set(cities[city].central.map(({ phone }) => phone)).size), [12, 20, 20]);
  // 免付費電話加上國碼會打不通
  assert.deepEqual([telLink("0800-666-444"), telLink("0809-091-169"), telLink("0900-799-500")], ["tel:0800666444", "tel:0809091169", "tel:+886900799500"]);
  for (const phrase of ["戶籍謄本", "財產和所得清單", "存摺封面", "押金最多 2 個月房租", "政府的系統查得到就不用交"]) assert.ok(page.includes(phrase), phrase);
});

// 2027-01 手機的「上一頁」以前會從清單直接離開網站；申請與資格頁被擠在半個畫面裡
test("the phone's back gesture closes the top layer, and reading steps get the whole screen", async () => {
  const [hook, home, buy, page, css] = await Promise.all(["app/use-back.ts", "app/Home.tsx", "app/DecisionWorkspace.tsx", "app/RentWorkspace.tsx", "app/map.css"].map(read));
  assert.match(hook, /pushState[\s\S]*popstate/);
  for (const key of ["compare", "method", "filters"]) assert.ok(home.includes(`useBack("${key}"`), key);
  for (const key of ["needs", "group", "visit"]) assert.ok(buy.includes(`useBack('${key}'`), key);
  assert.match(page, /whole = step === 'apply' \|\| step === 'check'/);
  assert.match(css, /\.sheet\[data-size="full"\] \{ z-index:22; height:calc\(100dvh/);
});

test("Taoyuan homes come from the city's own list, priced and without full addresses", async () => {
  const row = { SN: 39109, encSN: "OdUyibA8J8d8S2jyRDUvIQ==", Addr_Town_Name: "中壢區", Addr_Full: "後興路一段90巷22號9F之1", PatternTxt: "二房", BuildTxt: "華廈", Over_Price: "14,700", X: 121.2385, Y: 24.9419 };
  const payload = { recordsTotal: 2, data: [row, { ...row, SN: 2, Over_Price: "評定中" }] }, listed = taoyuanHomes(payload), [home] = listed.items;
  assert.deepEqual([listed.pending, listed.items.length, home.rent, home.road, home.building, home.postedAt], [1, 1, 14700, "後興路一段", "電梯大樓", null], "租金還在評定的不列出來");
  assert.equal(home.url, "https://housing.tycg.gov.tw/TYRentAgent/HomeInfo?SN=OdUyibA8J8d8S2jyRDUvIQ%3D%3D");
  assert.doesNotMatch(JSON.stringify(home), /巷|號/);
  for (const wrong of [{ data: [] }, { recordsTotal: 9, data: [row] }, { recordsTotal: 1, data: [{ ...row, Over_Price: "面議" }] }]) assert.throws(() => taoyuanHomes(wrong), /格式變了/);

  const field = (name, value) => `<label for="tb_1">${name}</label>\n<input type="text" value="${value}" readonly="readonly" id="tb_1" />`;
  const page = `<p>各方案評定租金</p><p>包租一般戶</p><b>14,700元</b><p>代管一般戶</p><b>16,500元</b><p>屋齡</p><b>27年</b><p>樓層</p><b>9樓/共 9樓</b><p>室內坪數</p><b>20.78坪</b><img src='./ImageHandler_RentObj_Photo.ashx?ObjID=TdbxvxaIh36LYw9qp%2bXBJA%3d%3d&mod=SN'/>`
    + [["隔間", "2房/1廳/1衛/"], ["管理費", "2400元"], ["提供設備", "沙發/窗簾/床組(頭)"], ["公設無障礙", "否"], ["炊煮", "可"], ["寵物", "不可"], ["門禁管理", "管理員/刷卡門禁"], ["聯絡電話", "0800-345-888"], ["廠商名稱", "顧家租賃住宅服務股份有限公司"]].map(([name, value]) => field(name, value)).join("");
  const detail = taoyuanDetail(page);
  assert.deepEqual(detail, { agency: "顧家租賃住宅服務", phone: "0800-345-888", caseNo: null, bedrooms: 2, halls: 1, baths: 1, floor: 9, floors: 9, age: 27, area: 20.78, features: ["可開伙", "警衛", "沙發", "床組"], fee: 2400, rents: [14700, 16500], photos: ["TdbxvxaIh36LYw9qp+XBJA=="] });
  assert.throws(() => taoyuanDetail("<p>改版了</p>"), /格式變了/);
  assert.equal(photoUrl(detail.photos[0], 960), "https://housing.tycg.gov.tw/TYRentAgent/ImageHandler_RentObj_Photo.ashx?ObjID=TdbxvxaIh36LYw9qp%2BXBJA%3D%3D&mod=SN");
  // 這次讀不到那一戶的頁面：沿用上次的電話、坪數和照片
  const first = (await withTaoyuanDetails(listed, [], async () => page)).items;
  const again = (await withTaoyuanDetails(listed, first, async () => { throw new Error("斷線"); })).items;
  assert.equal(first[0].area, 20.78);
  assert.deepEqual(again, first);
  assert.ok(listings.taoyuan.items.every((item) => item.city === "桃園市"));
});

test("a round found automatically goes on the site until its notice is filled in", () => {
  const round = { city: "臺北市", title: "小彎招租案", url: "https://rent.thurc.org.taipei/", opensAt: "2027-02-01T09:00:00+08:00", closesAt: "2027-02-15T17:00:00+08:00", day: null };
  const news = { city: "中央", title: "中央社宅招租", url: "https://www.socialhousing.tw/", opensAt: null, closesAt: null, day: "2027-02-03" };
  const data = { openings: [], idle: { 臺北市: { checkedAt: "2027-01-02" } }, centralCheckedAt: "2027-01-02" }, now = new Date("2027-02-05T12:00:00+08:00");
  assert.deepEqual(mergeAlerts([round], [round, news], data, now), [round, news], "新聞被擠出列表後還要留著");
  assert.deepEqual(mergeAlerts([], [round, news], { ...data, centralCheckedAt: "2027-02-04" }, now), [round]);
  assert.deepEqual(mergeAlerts([round], [], { ...data, openings: [{ office: {}, city: "臺北市", closesAt: round.closesAt }] }, now), []);
  assert.deepEqual(mergeAlerts([round, news], [], data, new Date("2027-03-20T12:00:00+08:00")), []);
});
