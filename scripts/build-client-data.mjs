import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stableHash } from "./data-utils.mjs";

// 2026-12：原本整份資料（18 MB）都塞進首頁程式，手機要先下載完才能用。
// 這裡把資料拆成兩份：清單需要的欄位（隨首頁載入）＋每個建案的細節（點開才抓）。
// 產出的檔案不進版控，dev／build／typecheck 前會自動重建。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const processed = path.join(root, "data", "processed");
const generatedDirectory = path.join(root, "app", "generated");
const detailDirectory = path.join(root, "public", "data", "detail");
export const SHARD_COUNT = 128;

const read = async (name) => JSON.parse(await readFile(path.join(processed, `${name}.json`), "utf8"));
const [dataset, amenities, quality, report, regionalSupply, commute] = await Promise.all(["projects", "amenities", "quality-evidence", "update-report", "regional-supply", "commute"].map(read));
const categories = Object.keys(amenities.categories);
const walkOnly = (poi) => poi ? { name: poi.name, routes: { walking: poi.routes?.walking ? { durationMinutes: poi.routes.walking.durationMinutes } : null } } : null;
const coordinate = (value) => Math.round(value * 1e6) / 1e6;
const shardOf = (id) => parseInt(stableHash(id, 8), 16) % SHARD_COUNT;

const shards = Array.from({ length: SHARD_COUNT }, () => ({}));
const list = [];
for (const project of dataset.projects) {
  const amenity = amenities.projects[project.id];
  const evidence = quality.projects[project.id];
  if (!amenity || !evidence) throw new Error(`${project.name} 缺少生活機能或品質資料，請先跑 npm run data:check`);
  const { location } = amenity;
  const shard = shardOf(project.id);
  list.push({
    id: project.id, shard, name: project.name, region: project.region, city: project.city, district: project.district,
    builder: project.builder, households: project.households, address: project.address, declaredDate: project.declaredDate,
    firstRegistrationDate: project.firstRegistrationDate, price: project.price,
    priceEvidence: { status: project.priceEvidence.status, statusLabel: project.priceEvidence.statusLabel, sourceUrl: project.priceEvidence.sourceUrl },
    parking: project.parking ?? null, building: project.building ?? null, housePrice: project.housePrice ?? null,
    commute: commute.minutes[project.id] ?? null,
    amenity: {
      score: amenity.score, scoreReliability: amenity.scoreReliability,
      location: {
        latitude: coordinate(location.latitude), longitude: coordinate(location.longitude), confidence: location.confidence, method: location.method, label: location.label,
        ...(location.officialReference?.radiusMeters ? { officialReference: { radiusMeters: location.officialReference.radiusMeters } } : {}),
      },
      // 依 amenity.categories 的順序；載入時再還原成物件
      scores: amenity.score === null ? null : categories.map((category) => amenity.categoryScores[category]),
      nearest: amenity.score === null ? null : { convenience: walkOnly(amenity.nearest.convenience), pxmart: walkOnly(amenity.nearest.pxmart), station: walkOnly(amenity.nearest.station) },
    },
    // 絕大多數建案尚未查核，只有已查核的才帶內容
    quality: evidence.status === "queued" && !evidence.events.length ? null : {
      status: evidence.status, defectEventCount: evidence.defectEventCount, contractEventCount: evidence.contractEventCount,
      events: evidence.events.map(({ id, eventType, outcome }) => ({ id, eventType, outcome })),
    },
    locationReview: evidence.locationReview.status,
  });
  shards[shard][project.id] = {
    zoning: project.zoning, mainUse: project.mainUse, material: project.material, buildingLand: project.buildingLand,
    permitDate: project.permitDate, permitNo: project.permitNo, registryNumber: project.registryNumber,
    priceEvidence: project.priceEvidence,
    amenity: { nearest: amenity.nearest, nearbyCounts: amenity.nearbyCounts, routeScores: amenity.routeScores, densityScores: amenity.densityScores },
    quality: evidence,
  };
}

const index = {
  generatedAt: dataset.generatedAt, sources: dataset.sources, sourceMode: report.pipeline.sourceMode,
  updateReport: { generatedAt: report.generatedAt, summary: report.summary },
  amenity: { generatedAt: amenities.generatedAt, source: amenities.source, methodology: amenities.methodology, categories: amenities.categories },
  quality: { methodology: quality.methodology, sources: quality.sources },
  regionalSupply,
  commute: { hubs: commute.hubs.map((hub) => hub.name), method: commute.method },
  projects: list,
};
// 內容有變網址就變，瀏覽器不會拿到舊的細節檔
index.version = stableHash(JSON.stringify([dataset.generatedAt, shards, amenities.pois]), 12);

await mkdir(generatedDirectory, { recursive: true });
await mkdir(detailDirectory, { recursive: true });
// 用 JSON.parse 字串：瀏覽器解析比一般物件快；型別另外宣告，TypeScript 不必推算 2,000 多筆資料的形狀
const writeModule = (name, value) => Promise.all([
  writeFile(path.join(generatedDirectory, `${name}.js`), `export default JSON.parse(${JSON.stringify(JSON.stringify(value))});\n`),
  writeFile(path.join(generatedDirectory, `${name}.d.ts`), "declare const data: unknown;\nexport default data;\n"),
]);
await writeModule("index", index);
await writeModule("names", Object.fromEntries(dataset.projects.map((project) => [project.id, [project.name, project.city, project.district]])));
await writeFile(path.join(root, "public", "data", "pois.json"), JSON.stringify(amenities.pois));
await Promise.all(shards.map((shard, number) => writeFile(path.join(detailDirectory, `${number}.json`), JSON.stringify(shard))));
console.log(`首頁資料 ${(JSON.stringify(index).length / 1024 / 1024).toFixed(1)} MB（${list.length} 案），細節拆成 ${SHARD_COUNT} 個檔`);
