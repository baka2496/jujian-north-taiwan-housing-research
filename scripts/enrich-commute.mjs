import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { todayTaipei } from "./data-utils.mjs";

// 每個有參考位置的建案，到常見上班地點的開車時間（道路網估算，沒有計入塞車）。
// 用途是「不塞車開車都超過上限」時先收起來；不會用來宣稱通勤一定符合。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const amenitiesPath = path.join(root, "data", "processed", "amenities.json");
const hubsPath = path.join(root, "data", "manual", "commute-hubs.json");
const outputPath = path.join(root, "data", "processed", "commute.json");
const cachePath = path.join(root, "data", "cache", "commute-matrix.json");
const endpoint = "https://valhalla1.openstreetmap.de/sources_to_targets";
const MAX_PAIRS = 90; // 公開服務每次最多 100 組

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const readJson = async (file, fallback) => {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) { if (error?.code === "ENOENT" && fallback !== undefined) return fallback; throw error; }
};
const pointKey = (point) => `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}`;

async function fetchMinutes(sources, targets) {
  const body = JSON.stringify({ sources: sources.map(toLatLon), targets: targets.map(toLatLon), costing: "auto", units: "kilometers", verbose: false });
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": "commute-matrix-script/1.0" }, body, signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`${response.status} ${(await response.text()).slice(0, 160)}`);
      const { sources_to_targets: matrix } = await response.json();
      return matrix.durations.map((row) => row.map((seconds) => Number.isFinite(seconds) ? Math.max(1, Math.round(seconds / 60)) : null));
    } catch (error) { lastError = error; await sleep(2500 * attempt); }
  }
  throw lastError;
}
function toLatLon(point) { return { lat: point.latitude, lon: point.longitude }; }

const { hubs } = await readJson(hubsPath);
const amenities = await readJson(amenitiesPath);
const signature = hubs.map((hub) => `${hub.id}:${pointKey(hub)}`).join("|");
let cache = await readJson(cachePath, { signature, minutes: {} });
if (cache.signature !== signature) cache = { signature, minutes: {} };
// 乾淨環境沒有快取：位置和目的地都沒變的建案，直接沿用上次輸出的分鐘數
const previousOutput = await readJson(outputPath, { hubs: [], minutes: {} });
if (previousOutput.hubs.map((hub) => `${hub.id}:${pointKey(hub)}`).join("|") === signature) for (const [id, minutes] of Object.entries(previousOutput.minutes)) {
  const point = previousOutput.points?.[id];
  if (point) cache.minutes[point] ??= minutes;
}

const located = Object.entries(amenities.projects).filter(([, project]) => project.location.confidence !== "estimated");
const pending = [...new Map(located.map(([, project]) => [pointKey(project.location), project.location])).entries()].filter(([key]) => !cache.minutes[key]);
const batchSize = Math.floor(MAX_PAIRS / hubs.length);
console.log(`有參考位置 ${located.length} 案；待算 ${pending.length} 個位置 × ${hubs.length} 個目的地`);
await mkdir(path.dirname(cachePath), { recursive: true });
for (let index = 0; index < pending.length; index += batchSize) {
  const batch = pending.slice(index, index + batchSize);
  const rows = await fetchMinutes(batch.map(([, location]) => location), hubs);
  batch.forEach(([key], row) => { cache.minutes[key] = rows[row]; });
  if ((index / batchSize) % 20 === 0) { await writeFile(cachePath, JSON.stringify(cache)); console.log(`  ${index + batch.length}/${pending.length}`); }
  await sleep(500);
}
await writeFile(cachePath, JSON.stringify(cache));

const output = {
  generatedAt: todayTaipei(),
  method: "Valhalla 依 OpenStreetMap 道路網估算的開車時間，沒有計入塞車、停車與步行；只用來先排除明顯太遠的建案。",
  source: { name: "Valhalla／OpenStreetMap", url: "https://valhalla.github.io/valhalla/api/matrix/api-reference/" },
  hubs: hubs.map(({ id, name, latitude, longitude, osm }) => ({ id, name, latitude, longitude, osm })),
  points: Object.fromEntries(located.map(([id, project]) => [id, pointKey(project.location)])),
  minutes: Object.fromEntries(located.map(([id, project]) => [id, cache.minutes[pointKey(project.location)]])),
};
await writeFile(outputPath, `${JSON.stringify(output).replaceAll('],"', '],\n"').replaceAll('","', '",\n"')}\n`);
console.log(`通勤車程完成：${Object.keys(output.minutes).length} 案`);
