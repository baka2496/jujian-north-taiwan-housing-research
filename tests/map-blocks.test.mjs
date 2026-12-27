import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { medianValue } from "../app/catalogue.ts";
import { buildAreas, labelSpot, levelAt, placeAreaLabels, PRICE_STEPS, priceColor } from "../app/map-areas.ts";
import { blockRings, borderDistance, insideRings, ringArea } from "../app/map-blocks.ts";
import { worldPixel } from "../app/map-geo.ts";

// 2026-12 使用者：「整個地圖的 UIUX 還是有點亂，有沒有辦法幫我畫成區塊，一個區塊一個房價，這樣比較直觀」
const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const json = async (path) => JSON.parse(await read(path));
const [source, client, dataset, amenities] = await Promise.all(["data/map-blocks.json", "public/data/map-blocks.json", "data/processed/projects.json", "data/processed/amenities.json"].map(json));
const { default: index } = await import("../app/generated/index.js");
const ringsOf = blockRings(client);
const rings = { city: client.city.map(ringsOf), district: client.district.map(ringsOf), block: client.block.map(ringsOf) };
const areaOf = (list) => list.reduce((sum, ring) => sum - ringArea(ring), 0);
const located = (id) => !["region-center", "catalogue-fallback"].includes(amenities.projects[id].location.method);
const areas = buildAreas(client, index.projects);

test("every district with projects is on the map, and blocks fill it with no gap or overlap", () => {
  const districts = new Set(client.district.map((item) => `${item.city}::${item.district}`));
  for (const project of dataset.projects) assert.ok(districts.has(`${project.city}::${project.district}`), `${project.city}${project.district} 不在地圖上`);
  const total = (level, match) => client[level].reduce((sum, item, i) => (match(item) ? sum + areaOf(rings[level][i]) : sum), 0);
  for (const [i, item] of client.district.entries()) {
    const own = areaOf(rings.district[i]), parts = total("block", (block) => block.city === item.city && block.district === item.district);
    assert.ok(Math.abs(parts - own) / own < .005, `${item.city}${item.district} 區塊面積加總不等於行政區`);
  }
  for (const [i, item] of client.city.entries()) {
    const own = areaOf(rings.city[i]), parts = total("district", (district) => district.city === item.city);
    assert.ok(Math.abs(parts - own) / own < .005, `${item.city} 行政區面積加總不等於縣市`);
  }
});

test("drawn shapes match the official area, so no block has a hole or a cut corner", () => {
  // 2026-12 自己抓到：中壢中間破了一塊，因為所有層級一起破，只比「加總相等」看不出來
  for (const level of ["district", "block"]) source[level].forEach((item, i) => {
    const drawn = areaOf(rings[level][i]) / client.scale ** 2 * 111.32 * Math.cos((24.95 * Math.PI) / 180) * 110.6;
    assert.ok(Math.abs(drawn - item.km2) <= Math.max(.06, item.km2 * .02), `${item.district}${item.name ?? ""} 官方 ${item.km2}、畫出 ${drawn.toFixed(2)} 平方公里`);
  });
});

test("each located project sits in a block of its own district", () => {
  let inside = 0, count = 0;
  for (const project of index.projects) {
    if (!located(project.id)) { assert.equal(project.block, null, `${project.name} 沒有定位，不能指定區塊`); continue; }
    const block = client.block[project.block];
    assert.equal(`${block.city}::${block.district}`, `${project.city}::${project.district}`, project.name);
    const { latitude, longitude } = project.amenity.location, x = longitude * client.scale, y = latitude * client.scale;
    count += 1;
    if (insideRings(rings.block[project.block], x, y)) inside += 1;
    // 定位點落在行政區界外的，離所屬區塊不能超過 1 公里
    else assert.ok(borderDistance(rings.block[project.block], x, y) > -1000, `${project.name} 離區塊太遠`);
  }
  assert.ok(count > 1400);
  assert.ok(inside / count > .98, `只有 ${inside}／${count} 案在自己的區塊內`);
});

test("blocks are not finer than our location accuracy supports", () => {
  const perDistrict = Map.groupBy(source.block, (block) => `${block.city}::${block.town}`);
  const priced = source.block.map((_, i) => index.projects.filter((project) => project.block === i && project.price).length);
  for (const [i, block] of source.block.entries()) {
    if (perDistrict.get(`${block.city}::${block.town}`).length === 1) continue; // 整個行政區只有一塊，不能再合併
    const km2 = areaOf(rings.block[i]) / client.scale ** 2 * 100.93 * 110.6;
    assert.ok(km2 > .9, `${block.district}${block.name} 只有 ${km2.toFixed(2)} 平方公里`);
    assert.ok(priced[i] >= 2, `${block.district}${block.name} 只有 ${priced[i]} 個有成交價的建案，請重跑 npm run data:blocks`);
  }
});

test("a block price is the median of the projects in it, from the original records", () => {
  const priceOf = new Map(dataset.projects.map((project) => [project.id, project.price?.median ?? null]));
  const check = (area, members) => {
    const prices = members.map((project) => priceOf.get(project.id)).filter((price) => price !== null);
    assert.equal(area.count, prices.length, area.title);
    assert.equal(area.median, medianValue(prices), area.title);
  };
  for (const area of areas.city) check(area, dataset.projects.filter((p) => p.city === area.city));
  for (const area of areas.district) check(area, dataset.projects.filter((p) => p.city === area.city && p.district === area.district));
  areas.block.forEach((area, i) => {
    const whole = areas.block.filter((other) => other.city === area.city && other.district === area.district).length === 1;
    check(area, index.projects.filter((p) => (whole ? p.city === area.city && p.district === area.district : p.block === i)));
  });
  // 沒有任何成交資料的區塊不能出現價格
  for (const area of [...areas.city, ...areas.district, ...areas.block]) assert.equal(area.median === null, area.count === 0);
  assert.ok(areas.block.filter((area) => area.median !== null).length > 150);
});

test("each block's label point is inside that block", () => {
  for (const level of ["city", "district", "block"]) client[level].forEach((item, i) => assert.ok(insideRings(rings[level][i], ...item.label), `${item.city}${item.district ?? ""}${item.name ?? ""}`));
});

// 2026-12 使用者：「一直一帶是在幹嘛」——地圖上只寫里名，合併了幾個里寫在滑過說明
test("block names on the map are short, without a repeated suffix", () => {
  for (const area of areas.block) { assert.doesNotMatch(area.name, /一帶|等 \d+/, area.name); assert.ok(area.name.length <= 5, area.name); }
  const merged = client.block.findIndex((block) => block.district === "中壢區" && block.villageCount > 1);
  assert.match(areas.block[merged].title, /^桃園市中壢區・.+里等 \d+ 個里$/);
});

test("zoom goes city → district → block → project", () => {
  const all = { oneCity: false, oneDistrict: false };
  assert.deepEqual([8, 9, 10, 12, 13, 14, 15, 16, 19].map((zoom) => levelAt(zoom, all)), ["city", "city", "district", "district", "block", "block", "block", "project", "project"]);
  assert.equal(levelAt(9, { oneCity: true, oneDistrict: false }), "district");
  assert.equal(levelAt(12, { oneCity: true, oneDistrict: true }), "block");
});

const labelsAt = (level, center, zoom, size) => {
  const c = worldPixel(...center, zoom), origin = { x: c.x - size.width / 2, y: c.y - size.height / 2 };
  return areas[level].flatMap((area) => { const spot = labelSpot(area, origin, zoom, size); return spot && area.count ? [{ key: area.key, ...spot, weight: area.count, nameWidth: 70, priceWidth: 64 }] : []; });
};
const views = [["city", [24.96, 121.28], 8, { width: 375, height: 600 }], ["district", [24.96, 121.28], 10, { width: 1176, height: 730 }], ["district", [25.03, 121.45], 11, { width: 375, height: 600 }], ["block", [24.96, 121.22], 13, { width: 1176, height: 730 }], ["block", [25.03, 121.48], 14, { width: 1176, height: 730 }], ["block", [24.96, 121.22], 15, { width: 375, height: 600 }]];

test("block labels never overlap, and a price without a name stays inside its own block", () => {
  for (const [level, center, zoom, size] of views) {
    const labels = labelsAt(level, center, zoom, size), placed = placeAreaLabels(labels);
    placed.forEach((a, i) => placed.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || Math.abs(a.y - b.y) >= (a.height + b.height) / 2, `${level} ${zoom}：${a.key} 和 ${b.key} 重疊`)));
    for (const item of placed) if (item.mode === "price") { const own = labels.find((label) => label.key === item.key); assert.ok(Math.hypot(item.x - own.x, item.y - own.y) <= own.radius * .8 + 1e-9, item.key); }
  }
  // 圖例和按鈕蓋住的地方不放標籤
  const legend = { x: 128, y: 540, width: 256, height: 80 }, phone = placeAreaLabels(labelsAt(...views[5]), [legend]);
  assert.ok(phone.length && phone.every((item) => Math.abs(item.x - legend.x) >= (item.width + legend.width) / 2 || Math.abs(item.y - legend.y) >= (item.height + legend.height) / 2));
  // 手機全景：五個縣市都要有名稱與房價
  assert.equal(placeAreaLabels(labelsAt(...views[0])).filter((item) => item.mode === "full").length, 5);
  // 電腦拉近到區塊：看得到的區塊至少九成有房價
  for (const view of views.slice(3)) { const labels = labelsAt(...view); assert.ok(placeAreaLabels(labels).length >= labels.length * .9, `${view[1]} z${view[2]} 只標了 ${placeAreaLabels(labels).length}／${labels.length}`); }
});

test("prices also keep clear of project tags, buttons and the legend", async () => {
  const map = await read("app/InteractiveMap.tsx");
  assert.ok(map.indexOf("groupMapLabels(points") < map.indexOf("placeAreaLabels(labels, blocked)"), "要先放建案標籤，房價才知道要避開哪裡");
  const shared = await read("app/use-map-engine.ts");
  assert.match(map, /occupiedBoxes\(containerRef\.current!, containerRef\.current!\.closest\("\.map-stage"\), engine, pins\)/);
  assert.match(shared, /\.concat\(pins\.map\(/);
  // 手機上滑鼠說明會蓋住建案標籤，所以不顯示；點開區塊後房價改寫在清單標題下
  assert.match(await read("app/globals.css"), /@media\(max-width:760px\) \{[^@]*\.map-area-info \{ display:none; \}/);
  assert.match(map, /onClusterSelect\?\.\(inside\.map\(\(p\) => p\.id\), area\.name, areaText\(area\)\)/);
  assert.match(await read("app/MapExplorer.tsx"), /歷史成交 \$\{cluster\.summary\}/);
  for (const part of [".map-price-legend", ".map-tools-control > summary", ".leaflet-control-attribution", ".gm-style-cc"]) assert.ok(shared.includes(part), part);
  assert.match(await read("app/globals.css"), /\.map-explorer-body\.results-expanded \.map-price-legend \{ display:none; \}/);
});

test("a block bigger than the screen still shows its price in the visible part", () => {
  const area = areas.district.find((item) => item.district === "中壢區"), size = { width: 800, height: 600 }, zoom = 15;
  const c = worldPixel(25.005, 121.205, zoom), origin = { x: c.x - 400, y: c.y - 300 };
  const spot = labelSpot(area, origin, zoom, size);
  assert.ok(spot && spot.x >= 30 && spot.x <= 770 && spot.y >= 30 && spot.y <= 570);
  assert.ok(insideRings(area.world, (origin.x + spot.x) / 2 ** zoom, (origin.y + spot.y) / 2 ** zoom), "標籤要在自己的區塊內");
  const far = worldPixel(25.2, 121.7, zoom);
  assert.equal(labelSpot(area, { x: far.x, y: far.y }, zoom, size), null);
});

test("darker always means more expensive, and the legend uses the same steps", async () => {
  const light = PRICE_STEPS.map(({ color }) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)); return .2126 * r + .7152 * g + .0722 * b; });
  light.slice(1).forEach((value, i) => assert.ok(value < light[i] - 15));
  assert.equal(priceColor(29.9), PRICE_STEPS[0].color);
  assert.equal(priceColor(30), PRICE_STEPS[1].color);
  assert.equal(priceColor(217), PRICE_STEPS.at(-1).color);
  assert.match(await read("app/MapExplorer.tsx"), /PRICE_STEPS\.map/);
});

test("both map engines draw blocks, and switching area keeps the same map", async () => {
  for (const file of ["app/map-engine-google.ts", "app/map-engine-leaflet.ts"]) {
    assert.match(await read(file), /setAreas/);
    assert.match(await read(file), /event\.key === "Enter"/); // 只用鍵盤也能打開區塊
  }
  const home = await read("app/Home.tsx");
  // 以前 key 含篩選條件：每換一個地區、每打一個字就重新建立一張 Google 地圖，會閃，也會多扣額度
  assert.match(home, /<MapExplorer key=\{builderMapFocus\?\.sequence \?\? 0\} /);
  assert.match(await read("app/MapExplorer.tsx"), /if \(currentScope !== scopeKey\)/);
});

test("shop and restaurant icons stay off the main map, but the base map keeps its colour", async () => {
  const google = await read("app/map-engine-google.ts");
  assert.match(google, /featureType: "poi", elementType: "labels", stylers: \[\{ visibility: "off" \}\]/);
  assert.doesNotMatch(google, /saturation|grayscale/); // 2026-11 使用者：「黑白的看得很不清楚」
});
