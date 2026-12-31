import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { amenityBounds, insideAmenityBounds } from "../scripts/amenity-rules.mjs";
import {
  cleanDeclaredAddress,
  declaredRoadQueries,
  extractIntersectionRoads,
  findCrossRoad,
  ROAD_EXTENT_MAX_RADIUS_METERS,
  roadExtent,
  roadNameVariants,
  townCodes,
} from "../scripts/nlsc-intersections.mjs";

const amenities = JSON.parse(await readFile(new URL("../data/processed/amenities.json", import.meta.url), "utf8"));
const regions = JSON.parse(await readFile(new URL("../data/regions.json", import.meta.url), "utf8")).regions;

// 2026-11 使用者要求補齊建案位置與生活機能；以下確保補上的位置有根據、誤差有標明。
test("declared addresses are cleaned before matching official road names", () => {
  assert.equal(cleanDeclaredAddress("桃園市觀音區富貴一街與富貴一街113巷交界", "桃園市", "觀音區"), "富貴一街與富貴一街113巷交界");
  assert.deepEqual(extractIntersectionRoads(cleanDeclaredAddress("15米文昌五街與15米復興南路交叉口")), ["文昌五街", "復興南路"]);
});

// 2026-12：新竹市只查了東區，北區與香山區的路全部查不到，171 案因此沒有位置。
test("Hsinchu City roads are looked up in all three official districts", () => {
  assert.deepEqual(townCodes("新竹市", "新竹市", "金雅路", "O01"), ["O01", "O02", "O03"]);
  assert.deepEqual(townCodes("新竹市", "新竹市", "香山區牛埔南路142巷8弄", "O01"), ["O03"]);
  assert.deepEqual(townCodes("新竹市", "新竹市", "新竹市北區警光路", "O01"), ["O02"]);
  assert.deepEqual(townCodes("桃園市", "中壢區", "青埔路", "H03"), ["H03"]);
  assert.deepEqual(declaredRoadQueries(cleanDeclaredAddress("香山區牛埔南路142巷8弄", "新竹市", "新竹市")), ["牛埔南路142巷8弄", "牛埔南路142巷", "牛埔南路"]);
  const hsinchu = Object.entries(amenities.projects).filter(([id]) => id.startsWith("hsinchu-city"));
  assert.ok(hsinchu.length > 200);
  assert.ok(hsinchu.filter(([, project]) => project.location.confidence !== "estimated").length / hsinchu.length > 0.7, "新竹市應有七成以上建案有位置");
});

test("official road spellings are tried without changing the meaning", () => {
  assert.deepEqual(declaredRoadQueries("內厝11路旁邊"), ["內厝十一路"]);
  assert.ok(roadNameVariants("新臺五路二段").includes("新台五路二段"));
  assert.ok(roadNameVariants("舊佳里中山北路五段").includes("中山北路五段"));
  assert.deepEqual(roadNameVariants("八德路"), ["八德路"]);
  assert.deepEqual(roadNameVariants("霄里路"), ["霄里路"]);
});

test("a road named without its section only matches when exactly one section crosses", () => {
  const crosses = [{ name: "中華路一段", latitude: 25, longitude: 121 }, { name: "中平路", latitude: 25.01, longitude: 121 }];
  assert.equal(findCrossRoad(crosses, "中華路")?.name, "中華路一段");
  assert.equal(findCrossRoad([...crosses, { name: "中華路二段", latitude: 25.02, longitude: 121 }], "中華路"), null);
  assert.equal(findCrossRoad(crosses, "中華路10巷"), null);
});

test("road-only addresses query the lane first, then the main road", () => {
  assert.deepEqual(declaredRoadQueries("八德路500巷"), ["八德路500巷", "八德路"]);
  assert.deepEqual(declaredRoadQueries("松柏路78號旁"), ["松柏路"]);
  assert.deepEqual(declaredRoadQueries("同福段605地號"), []);
});

test("road extent uses the centre of official intersections and reports a rounded error radius", () => {
  const extent = roadExtent([
    { name: "A", latitude: 25.0000, longitude: 121.0000 },
    { name: "B", latitude: 25.0020, longitude: 121.0000 },
  ]);
  assert.equal(extent.latitude, 25.001);
  assert.equal(extent.radiusMeters, 150); // 111 公尺進位到 50 公尺
  assert.equal(roadExtent([{ name: "A", latitude: 25, longitude: 121 }]), null);
  assert.equal(roadExtent([{ latitude: 25, longitude: 121 }, { latitude: 25, longitude: 121 }]), null, "同一點的兩個路口不代表整條路");
});

test("every road-estimated location states its error radius and stays within the limit", () => {
  const roadLocated = Object.values(amenities.projects).filter((project) => project.location.method === "nlsc-road-extent");
  assert.ok(roadLocated.length > 500, `道路概略位置只有 ${roadLocated.length} 案`);
  for (const project of roadLocated) {
    const radius = project.location.officialReference.radiusMeters;
    assert.ok(radius <= ROAD_EXTENT_MAX_RADIUS_METERS);
    assert.equal(project.location.label, `道路概略位置（約 ${radius} 公尺內）`);
    assert.equal(project.location.confidence, "low");
    assert.notEqual(project.scoreReliability, "verified");
  }
});

test("projects without a confirmed location never show an amenity score", () => {
  for (const project of Object.values(amenities.projects)) {
    if (project.location.confidence === "estimated") assert.equal(project.score, null);
    else assert.ok(insideAmenityBounds(project.location));
  }
});

test("amenity scoring is only enabled where facility data was fetched for the whole region", () => {
  assert.ok(regions.every((region) => region.amenityEnabled));
  assert.equal(amenities.methodology.poiBounds, `${amenityBounds.south},${amenityBounds.west},${amenityBounds.north},${amenityBounds.east}`);
  for (const [category, count] of Object.entries(amenities.poiCountsByCategory)) assert.ok(count > 0, `${category} 沒有設施資料`);
});

// 2026-11 使用者要求查證好市多：曾把「好市多觀音物流中心」當成最近分店，且只用直線距離挑分店。
test("costco stores exclude warehouses and are chosen by measured peak driving time", async () => {
  const { classifyPoi, isCostcoStore } = await import("../scripts/enrich-amenities.mjs");
  assert.equal(classifyPoi({ name: "好市多觀音物流中心", building: "warehouse" }), null);
  assert.equal(classifyPoi({ name: "好市多", shop: "wholesale" }), "costco");
  assert.equal(isCostcoStore("Costco Logistics Depot", { building: "yes" }), false);

  const stores = amenities.pois.filter((poi) => poi.category === "costco");
  assert.equal(stores.length, 8, "雙北桃竹範圍內應有 8 家好市多賣場");
  assert.ok(stores.every((poi) => !/物流|倉儲|倉庫/u.test(poi.name)));

  const scored = Object.values(amenities.projects).filter((project) => project.score !== null && project.nearest.costco);
  assert.ok(scored.length > 1000);
  for (const project of scored) {
    assert.equal(project.nearest.costco.chosenBy, "peak-driving");
    assert.ok(project.nearest.costco.alternativesChecked >= 2);
  }
  // 人工實測（Valhalla 平日 8 時）：京懋明日和到南崁店 20 分、中和店 28 分、中壢店 31 分。
  assert.equal(amenities.projects["new-taipei-87b8ebf622"].nearest.costco.id, "way-183547237");
});

// 2026-12-31：這些寫法以前拆不出兩條路，或把地段、「內叉路」當成路名
test("other ways of writing a crossing still give the two real roads", () => {
  const roads = (address) => extractIntersectionRoads(cleanDeclaredAddress(address));
  assert.deepEqual(roads("福山路二段及山大路交差路口"), ["福山路二段", "山大路"]);
  assert.deepEqual(roads("文發路文智路交接口"), ["文發路", "文智路"]);
  assert.deepEqual(roads("新北大道一段 忠孝路三段口"), ["新北大道一段", "忠孝路三段"]);
  assert.deepEqual(roads("客運一段園航路及園六街交叉口"), ["園航路", "園六街"]);
  assert.equal(roads("三民路二段435巷內叉路口附近"), null);
  assert.equal(cleanDeclaredAddress("民族路雙連三段12號"), "民族路雙連三段12號", "路名裡的段要留著");
});

test("two sections meeting at the same junction are one crossing", () => {
  const at = (name, latitude) => ({ name, latitude, longitude: 121 });
  assert.ok(findCrossRoad([at("中華路二段", 25), at("中華路三段", 25.0003)], "中華路"));
  assert.equal(findCrossRoad([at("中華路二段", 25), at("中華路三段", 25.01)], "中華路"), null);
});
