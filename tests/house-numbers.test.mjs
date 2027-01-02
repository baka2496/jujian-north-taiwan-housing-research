import assert from "node:assert/strict";
import { mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  alreadyAsPrecise, buildHouseIndex, declaredSection, extentCoversHouses, locateBetween, locateCrossing, locateHouse, locateRoadInSection, locateStreet,
  MAX_RADIUS_METERS, parseAddressRow, parseDeclaredHouse, parseDeclaredPlace, parseHouseNumber, readAddressFile, roadCells, roadPoints, sameSection, twd97ToWgs84, wgs84ToTwd97,
} from "../scripts/house-numbers.mjs";
import { cleanDeclaredAddress } from "../scripts/nlsc-intersections.mjs";
import { officialSectionName } from "../scripts/road-aliases.mjs";
import { addressTownCodes, loadHouseRows, pickAddressFiles } from "../scripts/house-number-source.mjs";
import { agreesWithSection, houseLocation, houseMethodNames } from "../scripts/locate-by-houses.mjs";

const read = async (name) => JSON.parse(await readFile(new URL(`../data/processed/${name}`, import.meta.url), "utf8"));
const [amenities, dataset] = await Promise.all([read("amenities.json"), read("projects.json")]);
const row = (number, x, y, extra = {}) => ({ town: "T", road: "中山路", lane: "", alley: "", number, sub: null, x, y, ...extra });
const house = (address) => parseDeclaredHouse(address);

test("official TWD97 coordinates convert to the right place on the map", () => {
  // 臺北市三民路 91 號；國土測繪中心查詢這一點屬於松山區
  const point = twd97ToWgs84(306847.966, 2772208.374);
  assert.ok(Math.abs(point.latitude - 25.056991) < 1e-6 && Math.abs(point.longitude - 121.56344) < 1e-6);
  const back = wgs84ToTwd97(point.latitude, point.longitude);
  assert.ok(Math.hypot(back.x - 306847.966, back.y - 2772208.374) < 0.01);
});

test("declared addresses split into road, lane, alley and number", () => {
  const cases = {
    "新五路二段上芳洲路69號後方": ["上芳洲路", "", "", 69],
    "北港里17鄰自立一街40號之旁": ["自立一街", "", "", 40],
    "福山路30號右鄰": ["福山路", "", "", 30],
    "基隆路2段26號": ["基隆路二段", "", "", 26],
    "南港路一 段187巷1號共30筆": ["南港路一段", "187", "", 1],
    "文化路石橋段625巷246弄77號斜對面": ["文化路石橋段", "625", "246", 77],
    "光明六路東一段276號旁": ["光明六路東一段", "", "", 276],
    "糖?里大理街135號 共4筆": ["大理街", "", "", 135],
    "經國路415、413、435號": ["經國路", "", "", 415],
    "萬芳里萬芳路": ["萬芳路", "", "", null],
    "霄里路5號": ["霄里路", "", "", 5],
    "八里大道12號": ["八里大道", "", "", 12],
    "建興路二段452巷新庄子段1409-10地號。": ["建興路二段", "452", "", null],
  };
  for (const [address, [road, lane, alley, number]] of Object.entries(cases)) {
    assert.deepEqual({ ...house(address), sub: null }, { road, lane, alley, number, sub: null }, address);
  }
  assert.equal(house("文化路三段208-2號附近").sub, 2);
  // 地號不是門牌，不能拿來當號碼
  assert.equal(house("新林段191地號等1筆土地"), null);
  assert.equal(house("公館路").road, house("公舘路").road);
});

test("each city's address file format is read the same way", () => {
  const expected = { road: "三民路", lane: "2", alley: "", number: 1, sub: null };
  for (const line of [
    "63000,63000010,三民里,002,三民路,,２巷,,１號三樓,306847.96,2772208.37",
    '"10018","1001801","三民里","17","三民路２巷１號","247304.38","2744405.91" \r',
  ]) {
    const parsed = parseAddressRow(line);
    assert.deepEqual(parsed, { ...expected, town: parsed.town, x: parsed.x, y: parsed.y });
    assert.ok(parsed.town && parsed.x > 240_000 && parsed.y > 2_700_000);
  }
  assert.deepEqual(parseHouseNumber("１３９I-二樓"), { number: 139, sub: null });
  assert.deepEqual(parseHouseNumber("３３I-之６"), { number: 33, sub: 6 });
  assert.deepEqual(parseHouseNumber("１７５之２號"), { number: 175, sub: 2 });
  assert.equal(parseAddressRow("省市縣市代碼,鄉鎮市區代碼,村里,鄰,街路段,地區,巷,弄,號,橫座標,縱座標"), null);
  assert.equal(parseAddressRow("65000,65000010,九如里,012,三民路二段,,,,１號,0,0"), null, "座標是 0 的門牌不能用");
});

test("a long address file is filtered while it is read", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "jujian-house-"));
  const file = path.join(directory, "sample.csv");
  try {
    await writeFile(file, `標題\n${Array.from({ length: 30_000 }, (_, i) => `68,6800100,里,1,${i % 3 ? "中正路" : "三元街"},,,,${i + 1}號,282372.09,2766451.47`).join("\n")}`);
    const rows = await readAddressFile(file, { keep: (item) => item.road === "三元街" });
    assert.equal(rows.length, 10_000);
    assert.equal(rows.at(-1).number, 29_998);
  } finally {
    await unlink(file);
    await rmdir(directory);
  }
});

test("a declared number uses the same number, then a close number on the same side", () => {
  const index = buildHouseIndex([row(10, 1000, 1000), row(12, 1010, 1000), row(11, 1000, 1500), row(40, 1200, 1000), row(10, 9000, 9000, { lane: "5" })]);
  assert.deepEqual([locateHouse(index, ["T"], house("中山路10號旁")).x, locateHouse(index, ["T"], house("中山路10號旁")).kind], [1000, "house"]);
  const near = locateHouse(index, ["T"], house("中山路16號"));
  assert.deepEqual([near.kind, near.matchedNumber, near.radiusMeters], ["neighbour", 12, 200]);
  assert.equal(locateHouse(index, ["T"], house("中山路60號")), null, "差太多號不能猜");
  assert.equal(locateHouse(index, ["T"], house("中山路7巷10號")), null, "巷子不同不能用");
  assert.equal(locateHouse(index, ["X"], house("中山路10號")), null, "行政區不同不能用");
});

test("the same number in two far places is not guessed", () => {
  const index = buildHouseIndex([row(10, 1000, 1000), row(10, 4000, 1000, { town: "U" })]);
  assert.equal(locateHouse(index, ["T", "U"], house("中山路10號")), null);
  const sections = buildHouseIndex([row(10, 1000, 1000, { road: "中山路一段" }), row(10, 1050, 1000, { road: "中山路二段" })]);
  assert.equal(locateHouse(sections, ["T"], house("中山路10號")), null, "沒寫段名時不知道是哪一段的 10 號");
});

test("a house point is only used when it agrees with the declared land section", async () => {
  const sectionAt = async ({ x }) => (x >= 90 ? "福林段" : "康樂段");
  assert.equal(await agreesWithSection({ x: 0, y: 0 }, "康樂段", sectionAt), true);
  assert.equal(await agreesWithSection({ x: 0, y: 0 }, "福林段", sectionAt), true, "隔壁地段在 100 公尺內");
  assert.equal(await agreesWithSection({ x: -500, y: 0 }, "福林段", sectionAt), false);
  assert.equal(sameSection("新永福段", "永福段"), false);
  assert.equal(sameSection("草湳坡段草湳坡小段", "草湳坡小段"), true);
  assert.equal(declaredSection("草湳坡段草湳坡小段12-3地號"), "草湳坡段草湳坡小段");
  assert.equal(declaredSection("未提供"), null);
});

test("a long road is narrowed to the part inside the declared section", () => {
  const index = buildHouseIndex(Array.from({ length: 40 }, (_, i) => row(i * 2 + 1, 1000 + i * 100, 1000)));
  assert.equal(locateStreet(index, ["T"], house("中山路")), null, "整條路超過 500 公尺");
  const cells = roadCells(index, ["T"], "中山路");
  const x = (key) => Number(key.split(",")[0]) * 100;
  const found = locateRoadInSection(cells, (key) => (x(key) >= 2000 && x(key) <= 2400 ? "福林段" : "其他段"), "福林段", "中山路");
  assert.deepEqual([found.x, found.radiusMeters], [2200, 300]);
  assert.equal(locateRoadInSection(cells, (key) => (x(key) === 2000 ? "福林段" : "其他段"), "福林段", "中山路"), null, "只有一個點不夠");
  assert.equal(locateRoadInSection(cells, () => "福林段", "福林段", "中山路"), null, "範圍太大");
});

// 2026-12-25：官方路口資料不完整時，「鐵道路二段」被當成 100 公尺的短路，實際長約 2 公里。
test("an existing road range is checked against the house numbers on that road", () => {
  const at = (x, y, road, radiusMeters) => ({ ...twd97ToWgs84(x, y), method: "nlsc-road-extent", officialReference: { road, radiusMeters } });
  const long = Array.from({ length: 40 }, (_, i) => row(i + 1, 250_000 + i * 50, 2_750_000));
  const index = buildHouseIndex([...long, ...Array.from({ length: 6 }, (_, i) => row(i + 1, 250_000 + i * 10, 2_750_100, { lane: "9" }))]);
  assert.equal(extentCoversHouses(index, ["T"], at(250_000, 2_750_000, "中山路", 100)), false);
  assert.equal(extentCoversHouses(index, ["T"], at(251_000, 2_750_000, "中山路", 1_000)), true);
  assert.equal(extentCoversHouses(index, ["T"], at(250_000, 2_750_100, "中山路9巷", 100)), true, "巷子要跟同一條巷子比，不能跟整條大路比");
  assert.equal(extentCoversHouses(index, ["T"], at(250_000, 2_750_000, "中山路77巷", 50)), true, "門牌檔沒有這條巷子時無法核對，保留原位置");
  assert.equal(alreadyAsPrecise({ x: 250_050, y: 2_750_000, radiusMeters: 150 }, at(250_000, 2_750_000, "中山路", 100)), true);
  assert.equal(alreadyAsPrecise({ x: 250_400, y: 2_750_000, radiusMeters: 150 }, at(250_000, 2_750_000, "中山路", 100)), false);
});

test("the newest Taoyuan file is picked and Hsinchu City is searched by district", () => {
  const file = (resourceDescription, name, resourceFormat = "CSV") => ({ resourceDescription, resourceFormat, resourceDownloadUrl: name });
  assert.deepEqual(pickAddressFiles([file("門牌(114年12月)", "a"), file("門牌（115年6月）", "b"), file("門牌(115年11月)", "c"), file("門牌(115年09月)", "d")], true), ["c"]);
  assert.deepEqual(pickAddressFiles([file("東區", "x", "XLSX"), file("東區", "a"), file("北區", "b")]), ["a", "b"]);
  assert.deepEqual(addressTownCodes("桃園市", "觀音區"), ["6801200"]);
  assert.deepEqual(addressTownCodes("新北市", "烏來區"), ["65000290"]);
  assert.deepEqual(addressTownCodes("新竹市", "新竹市", "香山區牛埔南路142巷"), ["1001803"]);
  assert.equal(addressTownCodes("新竹市", "新竹市", "金雅路").length, 3);
  assert.deepEqual(addressTownCodes("高雄市", "左營區"), []);
});

test("a city whose address site is down is skipped and retried next time", async () => {
  const realFetch = globalThis.fetch;
  const directory = await mkdtemp(path.join(os.tmpdir(), "jujian-house-"));
  globalThis.fetch = async () => { throw new Error("連不上"); };
  try {
    const { rows, failedCities } = await loadHouseRows(["桃園市"], new Set(), directory);
    assert.deepEqual([rows, [...failedCities]], [[], ["桃園市"]]);
  } finally {
    globalThis.fetch = realFetch;
    await rmdir(directory);
  }
});

// 2026-12-25 使用者要求補齊其餘建案位置
test("house-number locations state their error range and never look exact", () => {
  const located = Object.values(amenities.projects).filter((project) => houseMethodNames.has(project.location.method));
  assert.ok(located.length > 1_000, `門牌定位只有 ${located.length} 案`);
  for (const { location, scoreReliability } of located) {
    const { radiusMeters, road } = location.officialReference;
    assert.ok(radiusMeters >= 100 && radiusMeters <= MAX_RADIUS_METERS && road);
    assert.ok(location.label.includes(`${radiusMeters} 公尺`));
    assert.equal(location.confidence, "low");
    assert.notEqual(scoreReliability, "verified");
  }
  assert.match(houseLocation({ kind: "house", x: 250_000, y: 2_750_000, road: "中山路", radiusMeters: 150 }, "a").label, /約 150 公尺內/);
  const all = Object.values(amenities.projects);
  assert.ok(all.filter((project) => project.location.confidence !== "estimated").length / all.length > 0.8, "八成以上建案應有位置");
  for (const city of ["臺北市", "新北市", "桃園市", "新竹市", "新竹縣"]) {
    assert.ok(amenities.methodology.locationSources.some((source) => source.name.startsWith(city)), `${city}門牌資料要標明來源`);
  }
});

test("roads once mistaken for short streets no longer claim a tiny range", () => {
  for (const project of dataset.projects.filter((item) => item.city === "新竹市" && /^(?:鐵道路二段|東大路二段)$/u.test(item.address))) {
    const { location } = amenities.projects[project.id];
    assert.ok(location.confidence === "estimated" || location.officialReference.radiusMeters >= 300, project.address);
  }
  const house645 = dataset.projects.find((item) => item.address.startsWith("東大路二段645號"));
  assert.equal(amenities.projects[house645.id].location.method, "official-house-number");
});

// 2026-12-25 本機檢查抓到：用門牌定位的建案，機能頁還寫「道路位置估算」
test("the amenity score does not call a house-number location a road estimate", async () => {
  const home = await readFile(new URL("../app/Home.tsx", import.meta.url), "utf8");
  assert.ok(!/道路位置估算|有道路定位/.test(home));
  assert.ok(home.includes('scoreReliability !== "verified" && "位置是概略的 分數只是估算 "'));
});

// 2026-12-31：官方路口資料常缺新路或巷口，改用兩條路各自的門牌找交會處
test("a missing official crossing is inferred only where two roads meet once", () => {
  const roads = ["中山路", "民生街5巷"];
  const index = buildHouseIndex([
    ...Array.from({ length: 20 }, (_, i) => row(i + 1, 1000 + i * 50, 1000)),
    ...Array.from({ length: 5 }, (_, i) => row(i + 1, 1500, 1040 + i * 30, { road: "民生街", lane: "5" })),
    row(9, 1000, 1000, { road: "民生街" }),
  ]);
  const [first, second] = roads.map((road) => roadPoints(index, ["T"], road));
  assert.equal(second.length, 5, "巷子只用同一條巷子的門牌");
  const found = locateCrossing(first, second, roads);
  assert.deepEqual([found.x, found.y, found.crossRoad, found.radiusMeters], [1500, 1020, "民生街5巷", 200]);
  assert.match(houseLocation(found, "a").label, /^路口概略位置（約 200 公尺內）$/);
  assert.equal(locateCrossing(first, [{ x: 1500, y: 1300 }], roads), null, "離太遠代表門牌還沒編到路口");
  assert.equal(locateCrossing(first, [{ x: 1000, y: 1040 }, { x: 1900, y: 1040 }], roads), null, "兩處都靠近時不猜");
});

test("a missing number is placed between the numbers before and after it", () => {
  const index = buildHouseIndex([row(862, 1000, 1000), row(938, 1160, 1000), row(1200, 3000, 1000)]);
  const found = locateBetween(index, ["T"], house("中山路873號旁"));
  assert.deepEqual([found.x, found.betweenNumbers, found.radiusMeters], [1080, [862, 938], 200]);
  assert.match(houseLocation(found, "a").label, /^前後門牌推算位置（約 200 公尺內）$/);
  assert.equal(locateBetween(index, ["T"], house("中山路1000號")), null, "前後門牌相距太遠");
  assert.equal(locateBetween(index, ["T"], house("中山路2000號")), null, "後面沒有號碼可以夾");
  // 「中山路890巷」的路口就在 890 號旁邊
  const lane = [{ name: "中山路890巷", x: 1100, y: 1000 }];
  assert.equal(locateBetween(index, ["T"], house("中山路890號"), lane).x, 1100);
  assert.deepEqual([locateBetween(index, ["T"], house("中山路890巷26號"), lane).kind, locateBetween(index, ["T"], house("中山路890巷26號"), lane).radiusMeters], ["lane", 350]);
  assert.equal(locateBetween(index, ["T"], house("中山路890巷60號"), lane), null, "巷子深處不能用巷口代替");
});

test("village addresses without a road only match the very same number", () => {
  const place = (address) => parseDeclaredPlace(address);
  assert.deepEqual(place("埔心里22鄰埔心97之50號附近"), { road: "埔心", lane: "", alley: "", number: 97, sub: 50, place: true });
  assert.equal(place("三友新村11號旁").road, "三友新村");
  assert.equal(place("錫板路海尾14號旁後厝漁港旁").road, "海尾");
  for (const address of ["永福段28號", "松基里敦化段一小段45號", "埔和村110號旁", "三民路二段42號"]) assert.equal(place(address), null, address);
  const parsed = parseAddressRow("68,6801100,後庄里,006,,後庄,,,２１號,252300.580,2760074.960");
  assert.deepEqual([parsed.road, parsed.number], ["後庄", 21]);
  const index = buildHouseIndex([{ ...parsed, town: "T" }]);
  assert.equal(locateHouse(index, ["T"], place("後庄21號旁")).kind, "house");
  assert.equal(locateHouse(index, ["T"], place("後庄23號旁")), null, "聚落門牌不照順序，差 2 號也不能用");
});

test("reviewed name differences are applied only in their own district", () => {
  assert.equal(cleanDeclaredAddress("威武二路231號旁", "桃園市", "觀音區"), "武威二路231號旁");
  assert.equal(cleanDeclaredAddress("威武二路231號旁", "桃園市", "中壢區"), "威武二路231號旁");
  assert.equal(officialSectionName("番婆\uef26段", "桃園市", "新屋區"), "番婆坟段", "看不見的造字碼要認得出來");
  assert.equal(officialSectionName("新番婆段", "桃園市", "新屋區"), "新番婆段");
});

test("a road without its section still matches when the official road has none", () => {
  const index = buildHouseIndex([row(219, 1000, 1000)]);
  assert.equal(locateHouse(index, ["T"], house("中山路二段219號")).x, 1000);
  const divided = buildHouseIndex([row(219, 1000, 1000, { road: "中山路一段" })]);
  assert.equal(locateHouse(divided, ["T"], house("中山路二段219號")), null, "別的段不能用");
});

// 2026-12-31：門牌或路口對不上的建案逐案核對後補上位置
test("cases fixed by name or number matching stay located", () => {
  const expected = {
    "taoyuan-98fbf32a72": "official-house-number", // 威武二路 → 武威二路
    "taoyuan-a1d8fad187": "official-house-number", // 862 號和 938 號之間
    "taoyuan-8c063b01c9": "official-house-number", // 聚落門牌
    "taoyuan-a3d2afbab5": "nlsc-official-intersection", // 青溪路一段 → 青溪一路
    "new-taipei-476a62b066": "official-road-crossing",
    "taoyuan-d78fc39541": "official-road-crossing", // 富觀路 → 富觀街，附近還有富觀一街，只標概略位置
    "taoyuan-70df1b2643": "official-road-crossing", // 廣興三街 → 廣興三路，附近還有廣興五街
  };
  for (const [id, method] of Object.entries(expected)) assert.ok([method, "cadastral-parcel"].includes(amenities.projects[id].location.method), id); // 後來用地號補準的也算
  // 地段對不上的維持未確認
  for (const id of ["taoyuan-4495adbf0f", "new-taipei-d3c9cbaad8"]) assert.equal(amenities.projects[id].location.confidence, "estimated", id);
});
