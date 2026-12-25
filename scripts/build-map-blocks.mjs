import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readDbf, readShpPolygons, readZip } from "./boundary-source.mjs";
import { insideRings, poleOfInaccessibility, ringArea, simplifyLine } from "../app/map-blocks.ts";

// 2026-12 使用者：「幫我畫成區塊，一個區塊一個房價，這樣比較直觀」
// 把官方村里界合併成地圖區塊，輸出 data/map-blocks.json。
//
// 為什麼不直接用「里」：一半以上的建案只有門牌或道路參考位置（誤差 100～500 公尺），市區一個里常常只有 300 公尺寬，
// 直接對到里會放錯格。所以把相鄰的里合併，直到每塊至少 1 平方公里、至少 3 個有成交價的建案；不跨行政區。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDirectory = path.join(root, "data", "source", "village-boundaries");
const sourceFile = path.join(sourceDirectory, "villages.zip");
export const SOURCE = {
  name: "內政部國土測繪中心村里界圖（TWD97 經緯度）", page: "https://data.gov.tw/dataset/7438",
  file: "https://www.tgos.tw/tgos/VirtualDir/Product/a04697c8-64db-450a-a105-3eb471c45abd/村里界_TWD97經緯度.zip",
};
const CITIES = ["臺北市", "新北市", "桃園市", "新竹縣", "新竹市"];
const MIN_AREA_KM2 = 1, MIN_PROJECTS = 3;
// 合併邊界時用約 0.1 公尺的精度：曾經先縮到 1 公尺再合併，極短的邊會疊在一起，中壢就破了一個洞
const SCALE = 1e6;
const OUTPUT_SCALE = 1e5; // 輸出約 1 公尺，檔案較小
const TOLERANCE = 230; // 邊界簡化的容許誤差，約 25 公尺（遠小於建案定位誤差）
const KM_X = 111.32 * Math.cos((24.95 * Math.PI) / 180), KM_Y = 110.6;
const SMALLEST_ISLAND_KM2 = 0.05;

const readProcessed = async (name) => JSON.parse(await readFile(path.join(root, "data", "processed", `${name}.json`), "utf8"));
const km2 = (ring, scale = SCALE) => Math.abs(ringArea(ring)) / scale ** 2 * KM_X * KM_Y;
const signedKm2 = (village) => village.rings.reduce((sum, ring) => sum - ringArea(ring), 0) / SCALE ** 2 * KM_X * KM_Y;
const median = (values) => { const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1; return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; };
// 實價登錄的新竹市資料沒有分東區／北區／香山區，行政區一律寫「新竹市」
const districtOf = (village) => village.city === "新竹市" ? "新竹市" : village.town;

async function loadVillages() {
  const archive = await readFile(sourceFile).catch(async () => {
    console.log(`下載 ${SOURCE.name}…`);
    const response = await fetch(SOURCE.file);
    if (!response.ok) throw new Error(`村里界圖下載失敗：HTTP ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    await mkdir(sourceDirectory, { recursive: true });
    await writeFile(sourceFile, buffer);
    return buffer;
  });
  const files = readZip(archive);
  const base = Object.keys(files).find((name) => /^VILLAGE_NLSC_\d+\.shp$/.test(name))?.slice(0, -4);
  if (!base) throw new Error("ZIP 內找不到村里界圖");
  const rows = readDbf(files[`${base}.dbf`]), shapes = readShpPolygons(files[`${base}.shp`]);
  const minguo = base.match(/(\d{3})(\d{2})(\d{2})$/);
  const villages = rows.map((row, index) => ({ code: row.VILLCODE, city: row.COUNTYNAME, town: row.TOWNNAME, name: row.VILLNAME, shape: shapes[index] }))
    .filter((village) => CITIES.includes(village.city))
    .map(({ shape, ...village }) => ({ ...village, rings: shape.map((ring) => ring.map(([x, y]) => [Math.round(x * SCALE), Math.round(y * SCALE)]).filter((point, index, all) => !index || point[0] !== all[index - 1][0] || point[1] !== all[index - 1][1])).filter((ring) => ring.length > 3) }));
  return { villages, version: minguo ? `${Number(minguo[1]) + 1911}-${minguo[2]}-${minguo[3]}` : base };
}

/** 有向邊 → 所屬的里；相鄰的里共用同一條邊、方向相反 */
function edgeOwners(villages) {
  const owners = new Map();
  villages.forEach((village, index) => village.rings.forEach((ring) => {
    for (let i = 1; i < ring.length; i += 1) {
      const key = `${ring[i - 1]}|${ring[i]}`;
      if (owners.has(key)) throw new Error(`界線重疊：${village.town}${village.name}`);
      owners.set(key, index);
    }
  }));
  return owners;
}
const reverse = (key) => { const [a, b] = key.split("|"); return `${b}|${a}`; };
const lengthKm = (key) => { const [a, b] = key.split("|").map((point) => point.split(",").map(Number)); return Math.hypot((a[0] - b[0]) / SCALE * KM_X, (a[1] - b[1]) / SCALE * KM_Y); };

function mergeVillages(villages, owners, pricesByVillage) {
  const groups = new Map(villages.map((village, index) => [index, { members: [index], area: signedKm2(village), prices: pricesByVillage[index], perimeter: 0, neighbours: new Map() }]));
  for (const [key, owner] of owners) {
    const other = owners.get(reverse(key)), length = lengthKm(key), group = groups.get(owner);
    if (other === owner) continue;
    group.perimeter += length;
    if (other !== undefined && villages[other].city === villages[owner].city && villages[other].town === villages[owner].town) group.neighbours.set(other, (group.neighbours.get(other) ?? 0) + length);
  }
  const short = (group) => group.prices.length < MIN_PROJECTS || group.area < MIN_AREA_KM2;
  const closed = new Set();
  for (;;) {
    // 從最小、最缺資料的開始併，區塊大小才會平均
    let pick = null;
    for (const [id, group] of groups) if (!closed.has(id) && short(group) && (!pick || group.area < groups.get(pick).area)) pick = id;
    if (pick === null) break;
    const group = groups.get(pick);
    let best = null, bestScore = -1;
    for (const [id, shared] of group.neighbours) {
      const other = groups.get(id);
      // 接觸面越長越好（形狀完整）、價格越接近越好、對方越小越好
      const priceGap = group.prices.length && other.prices.length ? Math.abs(Math.log(median(group.prices) / median(other.prices))) : 0;
      const score = shared / Math.min(group.perimeter, other.perimeter) * Math.exp(-2 * priceGap) / Math.sqrt(1 + other.area + (short(other) ? 0 : 1));
      if (score > bestScore) { best = id; bestScore = score; }
    }
    if (best === null) { closed.add(pick); continue; }
    const other = groups.get(best), shared = group.neighbours.get(best);
    other.members.push(...group.members);
    other.area += group.area;
    other.prices = [...other.prices, ...group.prices];
    other.perimeter += group.perimeter - 2 * shared;
    other.neighbours.delete(pick);
    for (const [id, length] of group.neighbours) if (id !== best) {
      other.neighbours.set(id, (other.neighbours.get(id) ?? 0) + length);
      const next = groups.get(id);
      next.neighbours.set(best, (next.neighbours.get(best) ?? 0) + length);
      next.neighbours.delete(pick);
    }
    groups.delete(pick);
  }
  return [...groups.values()];
}

/** 邊界切成線段（弧），每條只存一次：相鄰區塊共用，簡化後也不會出現縫隙或重疊 */
function buildArcs(villages, owners, blockOf) {
  const edges = new Map(), next = new Map(), degree = new Map();
  for (const [key, owner] of owners) {
    const other = owners.get(reverse(key));
    if (other !== undefined && blockOf[other] === blockOf[owner]) continue;
    const [a, b] = key.split("|");
    edges.set(key, blockOf[owner]);
    next.set(a, [...(next.get(a) ?? []), b]);
    for (const [from, to] of [[a, b], [b, a]]) degree.set(from, (degree.get(from) ?? new Set()).add(to));
  }
  const arcs = [], arcOf = new Map(), ringsOf = new Map(), used = new Set();
  const isJunction = (point) => degree.get(point).size !== 2;
  for (const [key, block] of edges) {
    if (used.has(key)) continue;
    // 沿著同一個區塊的邊走一圈
    const ring = [];
    let [from, to] = key.split("|");
    const start = from;
    for (;;) {
      used.add(`${from}|${to}`);
      ring.push(from);
      if (to === start) break;
      const step = next.get(to).find((candidate) => edges.get(`${to}|${candidate}`) === block && !used.has(`${to}|${candidate}`));
      if (step === undefined) throw new Error("區塊邊界沒有接成一圈");
      [from, to] = [to, step];
    }
    if (ring.length < 3) continue;
    // 從交會點開始，才能和鄰居切在同一個位置
    let first = ring.findIndex(isJunction);
    if (first < 0) first = ring.reduce((best, point, index) => (point < ring[best] ? index : best), 0); // 整圈只有一個鄰居（或離島）
    const loop = [...ring.slice(first), ...ring.slice(0, first), ring[first]];
    const refs = [];
    let current = [loop[0]];
    for (let index = 1; index < loop.length; index += 1) {
      current.push(loop[index]);
      if (index < loop.length - 1 && !isJunction(loop[index])) continue;
      const forward = current.join(";"), backward = [...current].reverse().join(";");
      if (arcOf.has(backward)) refs.push(~arcOf.get(backward));
      else {
        if (!arcOf.has(forward)) { arcOf.set(forward, arcs.length); arcs.push(current.map((point) => point.split(",").map(Number))); }
        refs.push(arcOf.get(forward));
      }
      current = [loop[index]];
    }
    ringsOf.set(block, [...(ringsOf.get(block) ?? []), { refs, area: km2(ring.map((point) => point.split(",").map(Number)).concat([ring[0].split(",").map(Number)])) }]);
  }
  const shrink = (arc) => simplifyLine(arc, TOLERANCE, KM_Y / KM_X).map((point) => point.map((value) => Math.round(value / SCALE * OUTPUT_SCALE)));
  return { arcs: arcs.map(shrink), ringsOf };
}

const { villages, version } = await loadVillages();
const [{ projects }, amenities] = await Promise.all([readProcessed("projects"), readProcessed("amenities")]);
const boxes = villages.map(({ rings }) => { const xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1]); return [xs, ys].map((list) => [list.reduce((a, b) => Math.min(a, b)), list.reduce((a, b) => Math.max(a, b))]); });
const pricesByVillage = villages.map(() => []), countByVillage = villages.map(() => 0);
for (const project of projects) {
  const { location } = amenities.projects[project.id];
  if (["region-center", "catalogue-fallback"].includes(location.method)) continue;
  const x = location.longitude * SCALE, y = location.latitude * SCALE;
  const index = villages.findIndex((village, i) => x >= boxes[i][0][0] && x <= boxes[i][0][1] && y >= boxes[i][1][0] && y <= boxes[i][1][1] && insideRings(village.rings, x, y));
  if (index < 0 || villages[index].city !== project.city || districtOf(villages[index]) !== project.district) continue;
  countByVillage[index] += 1;
  if (project.price) pricesByVillage[index].push(project.price.median);
}

const owners = edgeOwners(villages);
const groups = mergeVillages(villages, owners, pricesByVillage).sort((a, b) => (villages[a.members[0]].code < villages[b.members[0]].code ? -1 : 1));
const blockOf = [];
groups.forEach((group, index) => group.members.forEach((member) => { blockOf[member] = index; }));

const levels = {
  block: groups.map((group) => {
    // 用建案最多的里命名；沒有建案時用面積最大的里
    const members = [...group.members].filter((index) => villages[index].name).sort((a, b) => countByVillage[b] - countByVillage[a] || Math.abs(ringArea(villages[b].rings[0])) - Math.abs(ringArea(villages[a].rings[0])));
    const { city, town } = villages[group.members[0]];
    return { city, district: districtOf({ city, town }), town, name: villages[members[0]].name, villages: members.map((index) => villages[index].name) };
  }),
};
const unique = (list) => [...new Set(list)];
levels.district = unique(levels.block.map((block) => `${block.city}::${block.district}`)).map((key) => { const [city, district] = key.split("::"); return { city, district }; });
levels.city = CITIES.map((city) => ({ city }));
// 官方界線算出的面積，測試用來確認畫出來的形狀沒有破洞
const officialKm2 = (match) => Math.round(villages.reduce((sum, village) => (match(village) ? sum + signedKm2(village) : sum), 0) * 100) / 100;
for (const item of levels.district) item.km2 = officialKm2((village) => village.city === item.city && districtOf(village) === item.district);
levels.block.forEach((block, index) => { block.km2 = Math.round(groups[index].area * 100) / 100; });

// 三個層級共用同一份弧：先用區塊切弧，行政區與縣市只是挑出其中的外圍弧
const { arcs, ringsOf } = buildArcs(villages, owners, blockOf);
const materialize = (refs) => refs.flatMap((ref, index) => { const arc = ref < 0 ? [...arcs[~ref]].reverse() : arcs[ref]; return index ? arc.slice(1) : arc; });
const drop = (rings) => { const kept = rings.filter((ring) => ring.area >= SMALLEST_ISLAND_KM2 && materialize(ring.refs).length > 3); return (kept.length ? kept : rings.slice(0, 1)).sort((a, b) => b.area - a.area).map((ring) => ring.refs); };
const describe = (refsList) => {
  const rings = refsList.map(materialize);
  const { x, y, radius } = poleOfInaccessibility(rings, KM_X / KM_Y);
  return { rings: refsList, label: [Math.round(x), Math.round(y)], radius: Math.round(radius) };
};
/** 把多個區塊的弧合併：同一條弧正反各出現一次代表是內部邊界，去掉後重新接成環 */
function dissolve(blockIndexes) {
  const refs = blockIndexes.flatMap((index) => (ringsOf.get(index) ?? []).flatMap((ring) => ring.refs)), present = new Set(refs);
  const outer = refs.filter((ref) => !present.has(~ref));
  const endpoints = (ref) => { const arc = ref < 0 ? [...arcs[~ref]].reverse() : arcs[ref]; return [String(arc[0]), String(arc.at(-1))]; };
  const startingAt = new Map();
  for (const ref of outer) startingAt.set(endpoints(ref)[0], [...(startingAt.get(endpoints(ref)[0]) ?? []), ref]);
  const used = new Set(), rings = [];
  for (const ref of outer) {
    if (used.has(ref)) continue;
    const ring = [], start = endpoints(ref)[0];
    for (let current = ref; current !== undefined;) {
      used.add(current);
      ring.push(current);
      const end = endpoints(current)[1];
      if (end === start) break;
      current = startingAt.get(end)?.find((candidate) => !used.has(candidate));
      if (current === undefined) throw new Error("行政區邊界沒有接成一圈");
    }
    rings.push({ refs: ring, area: km2(materialize(ring), OUTPUT_SCALE) });
  }
  return rings;
}
levels.block.forEach((block, index) => Object.assign(block, describe(drop(ringsOf.get(index)))));
levels.district.forEach((item) => Object.assign(item, describe(drop(dissolve(levels.block.flatMap((block, index) => (block.city === item.city && block.district === item.district ? [index] : [])))))));
levels.city.forEach((item) => Object.assign(item, describe(drop(dissolve(levels.block.flatMap((block, index) => (block.city === item.city ? [index] : [])))))));

// 只留用得到的弧，座標改存和前一點的差距（檔案小一半）
const usedArcs = unique(Object.values(levels).flat().flatMap((item) => item.rings.flat()).map((ref) => (ref < 0 ? ~ref : ref))).sort((a, b) => a - b);
const renumber = new Map(usedArcs.map((arc, index) => [arc, index]));
for (const item of Object.values(levels).flat()) item.rings = item.rings.map((ring) => ring.map((ref) => (ref < 0 ? ~renumber.get(~ref) : renumber.get(ref))));
const output = {
  source: { name: SOURCE.name, url: SOURCE.page, boundaryVersion: version },
  method: `相鄰的里合併到每塊至少 ${MIN_AREA_KM2} 平方公里、至少 ${MIN_PROJECTS} 個有成交價的建案，不跨行政區；邊界簡化約 ${TOLERANCE} 公尺`,
  scale: OUTPUT_SCALE,
  arcs: usedArcs.map((arc) => arcs[arc].flatMap((point, index) => (index ? [point[0] - arcs[arc][index - 1][0], point[1] - arcs[arc][index - 1][1]] : point))),
  ...levels,
};
const text = `{\n${Object.entries(output).map(([key, value]) => `${JSON.stringify(key)}: ${Array.isArray(value) ? `[\n${value.map((item) => JSON.stringify(item)).join(",\n")}\n]` : JSON.stringify(value)}`).join(",\n")}\n}\n`;
await writeFile(path.join(root, "data", "map-blocks.json"), text);
const counts = groups.map((group) => group.prices.length).sort((a, b) => a - b), areas = groups.map((group) => group.area).sort((a, b) => a - b);
console.log(`${villages.length} 個里 → ${groups.length} 個區塊、${levels.district.length} 個行政區；邊界 ${usedArcs.length} 條 ${usedArcs.reduce((sum, arc) => sum + arcs[arc].length, 0)} 點，${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`);
console.log(`每塊有價建案：不足 ${MIN_PROJECTS} 案的 ${counts.filter((count) => count < MIN_PROJECTS).length} 塊、中位 ${counts[counts.length >> 1]}、最多 ${counts.at(-1)}；面積中位 ${areas[areas.length >> 1].toFixed(1)}、最大 ${areas.at(-1).toFixed(0)} 平方公里`);
