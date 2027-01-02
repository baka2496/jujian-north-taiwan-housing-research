import { geocodingProvider } from "./geocoding-provider.mjs";
import { amenityBounds, densityRules, insideAmenityBounds } from "./amenity-rules.mjs";
import {
  cleanDeclaredAddress,
  declaredRoadQueries,
  extractIntersectionRoads,
  findCrossRoad,
  parseCountyItems,
  parseCrossRoads,
  parseSectionName,
  parseTownItems,
  ROAD_EXTENT_MAX_RADIUS_METERS,
  roadExtent,
  roadNameVariants,
  townCodes,
} from "./nlsc-intersections.mjs";
import { declaredSection, parseDeclaredHouse, parseDeclaredPlace, twd97ToWgs84, wgs84ToTwd97 } from "./house-numbers.mjs";
import { addressDatasets } from "./house-number-source.mjs";
import { agreesWithSection, houseLocation, houseMethodNames, refineByHouseNumbers } from "./locate-by-houses.mjs";
import { hasCurrentParcel, PARCEL_METHOD, parcelSource, refineByParcels } from "./locate-by-parcel.mjs";
import { isApproximateRoad, officialSectionName } from "./road-aliases.mjs";
import { regionFor } from "./regions.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectsPath = path.join(root, "data", "processed", "projects.json");
const outputPath = path.join(root, "data", "processed", "amenities.json");
const cacheDirectory = path.join(root, "data", "cache");
const geocodeCachePath = path.join(cacheDirectory, "nominatim-projects.json");
const overpassCachePath = path.join(cacheDirectory, "overpass-pois.json");
const intersectionCachePath = path.join(cacheDirectory, "nlsc-intersections.json");
const sectionCachePath = path.join(cacheDirectory, "nlsc-sections.json");
const houseNumberDirectory = path.join(root, "data", "source", "house-numbers");
const nlscAdminCachePath = path.join(cacheDirectory, "nlsc-admin.json");
const locationOverridesPath = path.join(root, "data", "manual", "location-overrides.json");
const userAgent = "JujianNorthTaiwan/1.0 (+https://jujian-north-taiwan.baka0406.chatgpt.site)";
const geocoder = geocodingProvider();
const generatedAt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date());

const officialIntersectionSpecs = {
  "林口-03-217128": { county: "F", town: "F02", road: "文化二路二段", cross: "吉祥路" },
  "林口-05-6701e3": { county: "F", town: "F02", road: "仁愛路一段", cross: "新生街" },
  "林口-06-d0c30b": { county: "F", town: "F02", road: "文化二路二段", cross: "中華路" },
  "林口-09-69e9f6": { county: "F", town: "F02", road: "文化三路二段", cross: "中山路" },
  "林口-16-187dad": { county: "F", town: "F02", road: "八德路", cross: "三民路" },
  "林口-18-553cd8": { county: "F", town: "F02", road: "竹林一路", cross: "民享路" },
  "林口-20-1aa799": { county: "F", town: "F02", road: "南勢三街", cross: "南勢三街138巷" },
  "a7-02-234762": { county: "H", town: "H07", road: "樂學路", cross: "長慶三街" },
  "a7-04-acfee0": { county: "H", town: "H07", road: "樂學路", cross: "長慶一街" },
  "a7-07-cd952c": { county: "H", town: "H07", road: "樂善二路", cross: "文化二路" },
  "a7-08-0362a4": { county: "H", town: "H07", road: "樂善二路", cross: "牛角坡路" },
  "a7-09-9e9aa8": { county: "H", town: "H07", road: "長慶一街", cross: "長慶二街" },
  "a7-10-e86850": { county: "H", town: "H07", road: "文桃路", cross: "牛角坡路" },
  "a7-17-803131": { county: "H", town: "H07", road: "樂善二路", cross: "文化二路" },
  "a7-18-78daaa": { county: "H", town: "H07", road: "樂善一路", cross: "牛角坡路" },
  "a7-19-f52012": { county: "H", town: "H07", road: "文化二路", cross: "樂善二路" },
};

const categories = {
  convenience: { label: "便利商店", symbol: "商" },
  pxmart: { label: "全聯", symbol: "全" },
  costco: { label: "好市多", symbol: "好" },
  station: { label: "捷運／車站", symbol: "站" },
  school: { label: "學校", symbol: "學" },
  medical: { label: "醫療", symbol: "醫" },
  market: { label: "市場／超市", symbol: "市" },
  park: { label: "公園", symbol: "園" },
  pharmacy: { label: "藥局", symbol: "藥" },
  parking: { label: "停車場", symbol: "停" },
};

const scoreRules = [
  { category: "convenience", label: "便利商店", maxScore: 20, bands: [[300, 20], [500, 15], [800, 8]] },
  { category: "pxmart", label: "全聯", maxScore: 20, bands: [[800, 20], [1500, 12], [2500, 6]] },
  { category: "costco", label: "好市多", maxScore: 15, bands: [[5000, 15], [10000, 10], [15000, 5]] },
  { category: "station", label: "捷運／車站", maxScore: 25, bands: [[800, 25], [1200, 18], [2000, 10]] },
  { category: "school", label: "學校", maxScore: 10, bands: [[800, 10], [1500, 6]] },
  { category: "medical", label: "醫療", maxScore: 10, bands: [[1200, 10], [2500, 6]] },
];

const retryableLocationMethods = new Set(["region-center", "catalogue-fallback"]);

function usableGeocodeResult(result) {
  return Number.isFinite(Number(result?.lat)) && Number.isFinite(Number(result?.lon));
}

async function readJson(filePath, fallback) {
  try {
    const raw = await readFile(filePath, "utf8");
    return raw.trim() ? JSON.parse(raw) : fallback;
  } catch (error) {
    if (error?.code === "ENOENT") return fallback;
    throw error;
  }
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export function shouldRefreshGeocode(previousLocation, queryAddress, cachedResult, cacheHasEntry = false) {
  const addressChanged = Boolean(previousLocation) && previousLocation.queryAddress !== queryAddress;
  if (addressChanged) return true;
  if (cacheHasEntry && usableGeocodeResult(cachedResult)) return false;
  if (!previousLocation || previousLocation.queryAddress !== queryAddress) return true;
  return retryableLocationMethods.has(previousLocation.method);
}

export function splitAmenityWork(projects, resolveProjectRegion = regionFor) {
  const locationProjects = [];
  const scoredProjects = [];
  for (const project of projects) {
    const region = resolveProjectRegion(project);
    if (!region) throw new Error(`未設定分區：${project.region}`);
    locationProjects.push(project);
    if (region.amenityEnabled) scoredProjects.push(project);
  }
  return { locationProjects, scoredProjects };
}

function emptyCategoryValues(value) {
  return Object.fromEntries(Object.keys(categories).map((category) => [category, value]));
}

export function unavailableAmenityProject(location) {
  return {
    location,
    score: null,
    rawScore: 0,
    distanceScore: null,
    grade: null,
    scoreReliability: "unavailable",
    nearest: emptyCategoryValues(null),
    categoryScores: emptyCategoryValues(0),
    routeScores: emptyCategoryValues(0),
    densityScores: emptyCategoryValues(0),
    nearbyCounts: emptyCategoryValues(0),
    scoreFormulaVersion: 2,
  };
}

function fallbackPoint(project) {
  const seed = [...project.id].reduce((total, character) => total + character.charCodeAt(0), 0);
  const latitudeJitter = ((seed % 9) - 4) * 0.00007;
  const longitudeJitter = (((seed * 7) % 9) - 4) * 0.00007;
  if (project.region === "林口") {
    const x = (project.mapX - 25) / 19;
    const y = (project.mapY - 33) / 34;
    return { latitude: 25.0885 - y * 0.0205 + latitudeJitter, longitude: 121.364 + x * 0.023 + longitudeJitter };
  }
  if (project.region === "A7") {
    const x = (project.mapX - 57) / 15;
    const y = (project.mapY - 42) / 30;
    return { latitude: 25.057 - y * 0.018 + latitudeJitter, longitude: 121.381 + x * 0.017 + longitudeJitter };
  }
  const region = regionFor(project);
  if (!region) throw new Error(`未設定分區：${project.region}`);
  return { latitude: region.center[0], longitude: region.center[1] };
}

function fallbackLocation(project, queryAddress) {
  const point = fallbackPoint(project);
  if (project.region !== "林口" && project.region !== "A7") {
    return {
      ...point,
      confidence: "estimated",
      method: "region-center",
      label: "分區示意中心，非建案位置",
      queryAddress,
    };
  }
  return {
    ...point,
    confidence: "estimated",
    method: "catalogue-fallback",
    label: "區域估算位置",
    queryAddress,
  };
}

function cleanAddress(address) {
  return address
    .replace(/(\d+)號旁/gu, "$1號")
    .replace(/對面工地|對面|附近|旁|等$/gu, "")
    .replace(/、/gu, "與")
    .replace(/跟/gu, "與")
    .replace(/交岔路口|交叉路口|交叉口|路口/gu, "與")
    .replace(/與+/gu, "與")
    .replace(/與$/u, "")
    .trim();
}

function geocodeQueries(project) {
  const cleaned = cleanAddress(project.address);
  const roadParts = cleaned.split("與").map((part) => part.trim()).filter(Boolean);
  return [...new Set([
    `${project.city}${project.district}${cleaned}`,
    roadParts.length > 1 ? `${project.city}${project.district}${roadParts[0]}` : null,
  ].filter(Boolean))];
}

function geocodeMatches(project, result) {
  if (!result) return false;
  const roadTokens = project.address.match(/[\p{Script=Han}\d]+(?:路(?:[一二三四五六七八九十]+段)?|街(?:\d+巷)?)/gu) || [];
  if (!roadTokens.length) return true;
  const displayName = result.display_name || "";
  return roadTokens.some((token) => displayName.includes(token));
}

function locationConfidence(project, result) {
  if (!result) {
    return { confidence: "estimated", method: "catalogue-fallback", label: "區域估算位置" };
  }
  const address = project.address;
  const resultType = `${result.category || ""} ${result.type || ""}`;
  if (/\d+號/u.test(address) && /house|building|residential/u.test(resultType)) {
    return { confidence: "high", method: "nominatim-address", label: "門牌定位" };
  }
  if (/交叉|路口|與/u.test(address)) {
    return { confidence: "medium", method: "nominatim-intersection", label: "路口附近" };
  }
  return { confidence: "low", method: "nominatim-road", label: "道路中心附近" };
}

async function geocodeProjects(projects, previousProjects) {
  const cache = await readJson(geocodeCachePath, {});
  const refreshedProjectIds = new Set();
  let changed = false;

  for (const [index, project] of projects.entries()) {
    const queryAddress = `${project.city}${project.district}${project.address}`;
    const previousLocation = previousProjects[project.id]?.location;
    const cacheHasEntry = Object.hasOwn(cache, project.id);
    const refreshGeocode = shouldRefreshGeocode(previousLocation, queryAddress, cache[project.id], cacheHasEntry);
    if (refreshGeocode) {
      if (!geocoder) {
        if (previousLocation && previousLocation.queryAddress !== queryAddress && cacheHasEntry) {
          cache[project.id] = null;
          changed = true;
        }
        continue;
      }
      let matchedResult = null;
      for (const query of geocodeQueries(project)) {
        const params = new URLSearchParams({
          q: query,
          format: "jsonv2",
          limit: "1",
          countrycodes: "tw",
          addressdetails: "1",
          "accept-language": "zh-TW,zh-Hant",
        });
        const response = await fetch(`${geocoder.url}?${params}`, {
          headers: { "User-Agent": userAgent, Referer: "https://jujian-north-taiwan.baka0406.chatgpt.site" },
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) throw new Error(`Nominatim ${response.status} for ${project.id}`);
        const results = await response.json();
        if (geocodeMatches(project, results[0])) {
          matchedResult = results[0];
          break;
        }
        await sleep(geocoder.intervalMs);
      }
      cache[project.id] = matchedResult;
      refreshedProjectIds.add(project.id);
      changed = true;
      console.log(`[${index + 1}/${projects.length}] 定位 ${project.name}: ${matchedResult?.display_name || "無結果"}`);
      await writeFile(geocodeCachePath, `${JSON.stringify(cache, null, 2)}\n`, "utf8");
      await sleep(geocoder.intervalMs);
    }
  }

  if (changed) await writeFile(geocodeCachePath, `${JSON.stringify(cache, null, 2)}\n`, "utf8");

  return Object.fromEntries(projects.map((project) => {
    const queryAddress = `${project.city}${project.district}${project.address}`;
    const previousLocation = previousProjects[project.id]?.location;
    const sameAddress = previousLocation?.queryAddress === queryAddress;
    const result = refreshedProjectIds.has(project.id) || !previousLocation || sameAddress ? cache[project.id] : null;
    if (usableGeocodeResult(result)) {
      return [project.id, {
        latitude: Number(result.lat),
        longitude: Number(result.lon),
        ...locationConfidence(project, result),
        queryAddress,
      }];
    }
    if (sameAddress) return [project.id, previousLocation];
    return [project.id, fallbackLocation(project, queryAddress)];
  }));
}

async function fetchNlscText(url, label) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      if (attempt < 3) await sleep(attempt * 750);
    }
  }
  throw new Error(`NLSC ${label} 查詢失敗：${lastError?.message || "未知錯誤"}`);
}

async function loadNlscAdminCodes(projects) {
  const cached = await readJson(nlscAdminCachePath, { counties: {}, towns: {} });
  let changed = false;
  if (!Object.keys(cached.counties || {}).length) {
    cached.counties = parseCountyItems(await fetchNlscText("https://api.nlsc.gov.tw/other/ListCounty", "縣市代碼"));
    changed = true;
  }
  const cities = [...new Set(projects.map((project) => project.city))];
  for (const city of cities) {
    const county = cached.counties[city];
    if (!county || Object.keys(cached.towns?.[city] || {}).length) continue;
    cached.towns ||= {};
    cached.towns[city] = parseTownItems(await fetchNlscText(`https://api.nlsc.gov.tw/other/ListTown/${county}`, `${city}行政區代碼`));
    changed = true;
  }
  if (changed) {
    cached.updatedAt = generatedAt;
    await writeFile(nlscAdminCachePath, `${JSON.stringify(cached, null, 2)}\n`, "utf8");
  }
  return cached;
}

// 自動更新每次都在乾淨環境執行，沒有下載快取；只處理新建案與地址有改的建案，不重查一千多條路。
export function needsOfficialLookup(location, newOnly) {
  if (!newOnly) return true;
  return retryableLocationMethods.has(location?.method) && location.officialLookup !== "no-match";
}

/** --retry-unlocated：定位規則改進時，把寫了門牌或路口卻查不到的建案再查一次；已有位置的不動。 */
export function needsRetry(project, location) {
  if (!retryableLocationMethods.has(location?.method)) return false;
  const address = cleanDeclaredAddress(project.address, project.city, project.district);
  return Boolean(parseDeclaredHouse(address)?.number || parseDeclaredPlace(address) || extractIntersectionRoads(address));
}

function canUseHouseNumbers(location) {
  // 國土測繪中心的路口已經比整條路的門牌範圍精確
  if (location?.officialReference?.provider === "NLSC" && location.officialReference.crossRoad) return false;
  return retryableLocationMethods.has(location?.method) || location?.method === "nlsc-road-extent" || houseMethodNames.has(location?.method);
}

/** 查某一點屬於哪個地段；沿路查詢時同一個 100 公尺格子只查一次。 */
async function sectionLookup() {
  const cache = await readJson(sectionCachePath, {});
  const running = new Map();
  const save = () => writeFile(sectionCachePath, `${JSON.stringify(cache)}\n`, "utf8");
  const lookup = async (point, key = null) => {
    const { latitude, longitude } = twd97ToWgs84(point.x, point.y);
    const place = `${longitude.toFixed(5)}/${latitude.toFixed(5)}`;
    const cacheKey = key || place;
    if (Object.hasOwn(cache, cacheKey)) return cache[cacheKey];
    if (!running.has(cacheKey)) {
      running.set(cacheKey, fetchNlscText(`https://api.nlsc.gov.tw/other/TownVillagePointQuery/${place}/4326`, "地段").then(async (xml) => {
        cache[cacheKey] = parseSectionName(xml);
        return cache[cacheKey];
      }));
    }
    return running.get(cacheKey);
  };
  return { lookup, save };
}

function canUseOfficialIntersection(location) {
  return ["region-center", "catalogue-fallback", "nominatim-road", "nlsc-road-extent"].includes(location?.method) || houseMethodNames.has(location?.method);
}

async function refineOfficialIntersections(locations, allProjects, newOnly, retryUnlocated) {
  const projects = allProjects.filter((project) => (retryUnlocated
    ? needsRetry(project, locations[project.id])
    : needsOfficialLookup(locations[project.id], newOnly)));
  if (!projects.length) return locations;
  const cache = await readJson(intersectionCachePath, {});
  const admin = await loadNlscAdminCodes(projects);
  const automaticSpecs = Object.fromEntries(projects.flatMap((project) => {
    if (officialIntersectionSpecs[project.id] || !canUseOfficialIntersection(locations[project.id])) return [];
    const roads = extractIntersectionRoads(cleanDeclaredAddress(project.address, project.city, project.district));
    const county = admin.counties?.[project.city];
    const towns = townCodes(project.city, project.district, project.address, admin.towns?.[project.city]?.[project.district]);
    return roads && county && towns.length ? [[project.id, { county, towns, road: roads[0], cross: roads[1] }]] : [];
  }));
  const specs = newOnly ? automaticSpecs : { ...automaticSpecs, ...officialIntersectionSpecs };
  let matchedCount = 0;
  let fetchedCount = 0;
  const intervalMs = Math.max(100, Number(process.env.JUJIAN_NLSC_INTERVAL_MS || 200));

  async function crossRoadsInTown(spec) {
    const cacheKey = `${spec.county}/${spec.town}/${spec.road}`;
    if (!Object.hasOwn(cache, cacheKey)) {
      const url = `https://api.nlsc.gov.tw/idc/ListRoadCross/${spec.county}/${spec.town}/${encodeURIComponent(spec.road)}`;
      cache[cacheKey] = parseCrossRoads(await fetchNlscText(url, `${spec.road}路口`));
      fetchedCount += 1;
      await writeFile(intersectionCachePath, `${JSON.stringify(cache, null, 2)}\n`, "utf8");
      await sleep(intervalMs);
    }
    return cache[cacheKey];
  }

  // 依序嘗試官方可能的寫法；同一條路跨區時合併各區的路口。
  async function crossRoadsFor({ county, town, towns = [town], road }) {
    for (const name of roadNameVariants(road)) {
      const found = [];
      for (const code of towns) found.push(...await crossRoadsInTown({ county, town: code, road: name }));
      if (found.length) return found;
    }
    return [];
  }

  const sections = await sectionLookup();
  const projectById = new Map(projects.map((project) => [project.id, project]));
  // 新補的路口和道路範圍要和申報地段對得上；以前採用的不回頭重驗。
  const inDeclaredSection = async (projectId, match) => {
    const { buildingLand, city, district } = projectById.get(projectId);
    const section = officialSectionName(declaredSection(buildingLand), city, district);
    return agreesWithSection(wgs84ToTwd97(match.latitude, match.longitude), section, sections.lookup);
  };

  for (const [projectId, spec] of Object.entries(specs)) {
    let match = findCrossRoad(await crossRoadsFor(spec), spec.cross);
    let matchedRoad = spec.road;
    let matchedCross = spec.cross;
    if (!match && !officialIntersectionSpecs[projectId]) {
      match = findCrossRoad(await crossRoadsFor({ ...spec, road: spec.cross }), spec.road);
      matchedRoad = spec.cross;
      matchedCross = spec.road;
    }
    if (!match) {
      console.warn(`官方路口尚未匹配：${spec.road} × ${spec.cross}`);
      continue;
    }
    if (newOnly && !await inDeclaredSection(projectId, match)) {
      console.warn(`官方路口和申報地段對不上，不採用：${spec.road} × ${spec.cross}`);
      continue;
    }
    matchedCount += 1;
    const { address, city, district } = projectById.get(projectId);
    if ([matchedRoad, matchedCross].some((road) => !address.includes(road) && isApproximateRoad(road, city, district))) {
      const point = wgs84ToTwd97(match.latitude, match.longitude);
      locations[projectId] = houseLocation({ kind: "crossing", ...point, road: matchedRoad, crossRoad: matchedCross, radiusMeters: 300 }, locations[projectId].queryAddress, "NLSC");
      continue;
    }
    locations[projectId] = {
      latitude: match.latitude,
      longitude: match.longitude,
      confidence: "high",
      method: "nlsc-official-intersection",
      label: "官方路口定位",
      queryAddress: locations[projectId].queryAddress,
      officialReference: { provider: "NLSC", road: matchedRoad, crossRoad: matchedCross },
    };
  }
  console.log(`NLSC 官方路口：${matchedCount}/${Object.keys(specs).length} 案匹配，本次新增 ${fetchedCount} 筆道路快取`);

  // 沒有路口的地址（只有路名、巷弄或門牌）：用官方資料中該路所有路口的中心當概略位置。
  // 已用 207 個官方路口建案驗證：誤差全部落在標示範圍內，中位數約 120 公尺。長路（超過 500 公尺）不採用。
  let roadMatched = 0;
  let roadTooLong = 0;
  for (const project of projects) {
    if (!retryableLocationMethods.has(locations[project.id]?.method)) continue;
    const county = admin.counties?.[project.city];
    const towns = townCodes(project.city, project.district, project.address, admin.towns?.[project.city]?.[project.district]);
    if (!county || !towns.length) continue;
    for (const road of declaredRoadQueries(cleanDeclaredAddress(project.address, project.city, project.district))) {
      const extent = roadExtent(await crossRoadsFor({ county, towns, road }));
      if (!extent) continue;
      if (extent.radiusMeters > ROAD_EXTENT_MAX_RADIUS_METERS) {
        roadTooLong += 1;
        break;
      }
      if (newOnly && !await inDeclaredSection(project.id, extent)) continue;
      locations[project.id] = {
        latitude: extent.latitude,
        longitude: extent.longitude,
        confidence: "low",
        method: "nlsc-road-extent",
        label: `道路概略位置（約 ${extent.radiusMeters} 公尺內）`,
        queryAddress: locations[project.id].queryAddress,
        officialReference: { provider: "NLSC", road, crossCount: extent.crossCount, radiusMeters: extent.radiusMeters },
      };
      roadMatched += 1;
      break;
    }
  }
  console.log(`NLSC 道路概略位置：新增 ${roadMatched} 案；${roadTooLong} 案道路太長無法判斷位置，改用門牌與地段判斷`);

  let roadQueue = Promise.resolve();
  const failedCities = await refineByHouseNumbers({
    projects: projects.filter((project) => canUseHouseNumbers(locations[project.id])),
    locations,
    sectionName: sections.lookup,
    // 多個建案同時處理，但道路查詢要排隊：維持查詢間隔，也避免同時寫同一個快取檔。
    crossingsFor: (project, road) => {
      const county = admin.counties?.[project.city];
      const towns = townCodes(project.city, project.district, project.address, admin.towns?.[project.city]?.[project.district]);
      if (!county || !towns.length) return [];
      const result = roadQueue.then(() => crossRoadsFor({ county, towns, road }));
      roadQueue = result.catch(() => {});
      return result;
    },
    unlocated: fallbackLocation,
    directory: houseNumberDirectory,
  }).finally(sections.save);
  // 記下查過但查不到，下次自動更新不用重查；重跑完整定位時仍會再試。門牌檔這次下載失敗的縣市不算查過。
  for (const project of projects) {
    if (!retryableLocationMethods.has(locations[project.id]?.method)) continue;
    const location = { ...locations[project.id], officialLookup: "no-match" };
    if (failedCities.has(project.city)) delete location.officialLookup;
    locations[project.id] = location;
  }
  return locations;
}

/** 基地地號換了，舊地號的位置就不能再用。 */
function dropOutdatedParcels(locations, projects) {
  return Object.fromEntries(projects.map((project) => {
    const location = locations[project.id];
    const outdated = location.method === PARCEL_METHOD && !hasCurrentParcel(project, location);
    return [project.id, outdated ? fallbackLocation(project, location.queryAddress) : location];
  }));
}

async function applyParcels(locations, projects) {
  const sections = await sectionLookup();
  const fetchJson = async (url) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const response = await fetch(url, { headers: { "User-Agent": "parcel-lookup-script/1.0" }, signal: AbortSignal.timeout(60_000) });
        if (!response.ok) throw new Error(`${response.status}`);
        return await response.json();
      } catch (error) {
        if (attempt === 3) throw error;
        await sleep(attempt * 1500);
      }
    }
  };
  const available = await refineByParcels({ projects, locations, sectionName: sections.lookup, fetchJson }).finally(sections.save);
  // 地號服務連不上時不算查過，下次再試
  if (!available) for (const { id } of projects) delete locations[id].officialLookup;
  return locations;
}

/** --parcels：只用地號補準還在賣的建案，其他定位不重查；--parcels=all 全部建案。 */
async function parcelTargets(dataset, projects) {
  if (process.argv.includes("--parcels=all")) return projects;
  const { sellingStatus } = await import("../app/selling.ts");
  return projects.filter((project) => ["active", "new"].includes(sellingStatus(project, dataset.generatedAt.slice(0, 10))?.level));
}

async function applyManualOverrides(locations) {
  const overrides = await readJson(locationOverridesPath, { projects: {} });
  for (const [projectId, override] of Object.entries(overrides.projects || {})) {
    if (!locations[projectId]) {
      console.warn(`人工定位找不到建案：${projectId}`);
      continue;
    }
    const latitude = Number(override.latitude);
    const longitude = Number(override.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new Error(`人工定位座標無效：${projectId}`);
    }
    locations[projectId] = {
      ...locations[projectId],
      latitude,
      longitude,
      confidence: "high",
      method: "manual-verified",
      label: override.label || "人工核對定位",
      note: override.note || null,
    };
  }
  return locations;
}

const overpassBounds = `${amenityBounds.south},${amenityBounds.west},${amenityBounds.north},${amenityBounds.east}`;
const overpassQueries = {
  convenience: `nwr["shop"="convenience"](${overpassBounds});`,
  supermarket: `nwr["shop"="supermarket"](${overpassBounds});`,
  station: `node["railway"~"^(station|halt)$"](${overpassBounds});`,
  school: `nwr["amenity"="school"](${overpassBounds});`,
  medical: `nwr["amenity"~"^(hospital|clinic)$"](${overpassBounds});`,
  market: `nwr["amenity"="marketplace"](${overpassBounds});`,
  park: `nwr["leisure"="park"](${overpassBounds});`,
  pharmacy: `nwr["amenity"="pharmacy"](${overpassBounds});`,
  parking: `nwr["amenity"="parking"]["access"!~"^(private|customers|no)$"](${overpassBounds});`,
  costco: `nwr["name"~"好市多|Costco",i](${overpassBounds});`,
};
const keptTags = ["name", "name:zh", "brand", "operator", "shop", "amenity", "railway", "leisure", "building", "station", "disused", "abandoned",
  "addr:full", "addr:city", "addr:district", "addr:street", "addr:housenumber"];

function slimElement(element) {
  const tags = Object.fromEntries(keptTags.filter((key) => element.tags?.[key]).map((key) => [key, element.tags[key]]));
  return {
    type: element.type,
    id: element.id,
    lat: element.lat ?? element.center?.lat,
    lon: element.lon ?? element.center?.lon,
    tags,
  };
}

async function loadOverpass() {
  const cached = await readJson(overpassCachePath, { elementsByQuery: {} });
  // 舊快取只涵蓋林口／A7；範圍不同就整批重抓，避免新分區沿用舊範圍。
  if (cached.bounds !== overpassBounds) {
    cached.bounds = overpassBounds;
    cached.elementsByQuery = {};
  }
  const endpoints = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
  ];
  for (const [name, statement] of Object.entries(overpassQueries)) {
    if (cached.elementsByQuery[name]?.length) continue;
    const query = `[out:json][timeout:180];${statement}out center tags;`;
    let lastError;
    for (const endpoint of endpoints) {
      for (let attempt = 1; attempt <= 2 && !cached.elementsByQuery[name]?.length; attempt += 1) {
        try {
          const response = await fetch(endpoint, {
            method: "POST",
            body: new URLSearchParams({ data: query }),
            headers: { "User-Agent": userAgent },
            signal: AbortSignal.timeout(240_000),
          });
          if (!response.ok) throw new Error(`${response.status}`);
          const data = await response.json();
          if (!data.elements?.length) throw new Error("沒有回傳任何設施");
          cached.elementsByQuery[name] = data.elements.map(slimElement);
          console.log(`設施 ${name}: ${cached.elementsByQuery[name].length}`);
          await writeFile(overpassCachePath, `${JSON.stringify(cached)}\n`, "utf8");
          lastError = null;
        } catch (error) {
          lastError = error;
          console.warn(`Overpass ${name} 暫時失敗（${endpoint}，第 ${attempt} 次）：${error.message}`);
          await sleep(15_000 * attempt);
        }
      }
      if (cached.elementsByQuery[name]?.length) break;
    }
    // 設施資料不完整時分數會失真，寧可讓整次更新失敗並回復舊資料。
    if (lastError) throw new Error(`Overpass ${name} 無法取得：${lastError.message}`);
    await sleep(2000);
  }
  return { elements: Object.values(cached.elementsByQuery).flat() };
}

export function isCostcoStore(identity, tags = {}) {
  if (/物流|倉儲|倉庫|配送|辦公|總部|logistics|depot|warehouses*office|distribution/iu.test(identity)) return false;
  return Boolean(tags.shop || tags.building);
}

export function classifyPoi(tags = {}) {
  if (tags.disused || tags.abandoned) return null;
  const identity = [tags.name, tags["name:zh"], tags.brand, tags.operator].filter(Boolean).join(" ");
  if (tags.amenity === "parking") return "parking";
  // 物流中心、倉庫、辦公室不是買得到東西的賣場（2026-11 曾把「好市多觀音物流中心」當成最近分店）。
  if (/好市多|costco/iu.test(identity)) return isCostcoStore(identity, tags) ? "costco" : null;
  if (/全聯|px\s*mart|pxmart/iu.test(identity)) return "pxmart";
  if (tags.shop === "convenience") return "convenience";
  if (tags.railway === "station" || tags.railway === "halt") return "station";
  if (tags.amenity === "school") return "school";
  if (tags.amenity === "hospital" || tags.amenity === "clinic") return "medical";
  if (tags.amenity === "marketplace" || tags.shop === "supermarket") return "market";
  if (tags.leisure === "park") return "park";
  if (tags.amenity === "pharmacy") return "pharmacy";
  return null;
}

function poiAddress(tags = {}) {
  if (tags["addr:full"]) return tags["addr:full"];
  return [tags["addr:city"], tags["addr:district"], tags["addr:street"], tags["addr:housenumber"]]
    .filter(Boolean)
    .join("");
}

function normalizePois(overpass) {
  const pois = [];
  const seen = new Set();
  for (const element of overpass.elements || []) {
    const category = classifyPoi(element.tags);
    const latitude = Number(element.lat ?? element.center?.lat);
    const longitude = Number(element.lon ?? element.center?.lon);
    if (!category || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    const id = `${element.type}-${element.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    pois.push({
      id,
      name: element.tags?.name || element.tags?.["name:zh"] || categories[category].label,
      category,
      latitude,
      longitude,
      address: poiAddress(element.tags) || null,
    });
  }
  const supplementalPois = [
    { id: "node-4456093778", name: "A9 林口站", category: "station", latitude: 25.0657846, longitude: 121.3614372, address: "新北市林口區八德路" },
    { id: "node-4653352241", name: "A8 長庚醫院站", category: "station", latitude: 25.0604744, longitude: 121.3707965, address: "桃園市龜山區" },
    { id: "node-4653352242", name: "A7 體育大學站", category: "station", latitude: 25.0413317, longitude: 121.3854083, address: "桃園市龜山區" },
    { id: "way-183547237", name: "好市多 桃園南崁店", category: "costco", latitude: 25.0542781, longitude: 121.2819513, address: "桃園市蘆竹區南崁" },
    { id: "way-183001662", name: "林口國中", category: "school", latitude: 25.0770334, longitude: 121.3771228, address: "新北市林口區民治路25號" },
    { id: "way-182688791", name: "麗林國小", category: "school", latitude: 25.0683973, longitude: 121.3685137, address: "新北市林口區公園路46號" },
    { id: "node-9741206307", name: "樂善國小", category: "school", latitude: 25.0519917, longitude: 121.3843066, address: "桃園市龜山區樂學三路" },
    { id: "way-1310794583", name: "文青國中小", category: "school", latitude: 25.0449991, longitude: 121.3910210, address: "桃園市龜山區樂善二路778號" },
  ];
  // OpenStreetMap 多半只寫「好市多」，看不出是哪一家；分店名依地址人工核對（2026-11-18）。
  const costcoBranches = {
    "way-217686003": "好市多 新竹店",
    "way-253497020": "好市多 中和店",
    "way-264407782": "好市多 汐止店",
    "way-367111543": "好市多 中壢店",
    "way-431645594": "好市多 新莊店",
    "way-546761340": "好市多 北投店",
    "way-183547237": "好市多 桃園南崁店",
    "way-173002028": "好市多 內湖店",
  };
  for (const poi of pois) if (costcoBranches[poi.id]) poi.name = costcoBranches[poi.id];
  for (const poi of supplementalPois) {
    // 同一個地圖點已由 Overpass 取得時，保留人工核對過的站名（例：「A8 長庚醫院站」而非「長庚醫院」）。
    if (seen.has(poi.id)) {
      const existing = pois.find((item) => item.id === poi.id);
      existing.name = poi.name;
      existing.address ||= poi.address;
      continue;
    }
    seen.add(poi.id);
    pois.push(poi);
  }
  return pois.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name, "zh-Hant"));
}

function haversineMeters(from, to) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const earthRadius = 6_371_000;
  const deltaLatitude = radians(to.latitude - from.latitude);
  const deltaLongitude = radians(to.longitude - from.longitude);
  const fromLatitude = radians(from.latitude);
  const toLatitude = radians(to.latitude);
  const value = Math.sin(deltaLatitude / 2) ** 2
    + Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(deltaLongitude / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function nearestPoi(projectLocation, pois, category) {
  const candidates = pois
    .filter((poi) => poi.category === category)
    .map((poi) => ({ poi, distanceMeters: Math.round(haversineMeters(projectLocation, poi)) }))
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
  if (!candidates.length) return null;
  const { poi, distanceMeters } = candidates[0];
  return { ...poi, distanceMeters, walkMinutes: Math.max(1, Math.ceil(distanceMeters / 80)) };
}

function categoryScore(distanceMeters, rule) {
  if (!Number.isFinite(distanceMeters)) return 0;
  return rule.bands.find(([limit]) => distanceMeters <= limit)?.[1] || 0;
}

function gradeFor(score) {
  if (score >= 80) return "非常便利";
  if (score >= 65) return "便利";
  if (score >= 45) return "基本足夠";
  return "機能較少";
}

// 位置和最近設施都沒變時沿用上次的路線時間，更新才不用把全部建案重算一次。
export function carryOverRoutes(previous, location, nearest, costcoStoresUnchanged) {
  const same = previous?.location && previous.location.latitude === location.latitude && previous.location.longitude === location.longitude;
  if (!same || location.confidence === "estimated") return nearest;
  return Object.fromEntries(Object.entries(nearest).map(([category, poi]) => {
    const before = previous.nearest?.[category];
    if (!poi || !before?.routes?.walking) return [category, poi];
    if (category === "costco") return [category, costcoStoresUnchanged && before.chosenBy === "peak-driving" ? before : poi];
    const unchanged = before.id === poi.id && before.latitude === poi.latitude && before.longitude === poi.longitude;
    return [category, unchanged ? { ...poi, routes: before.routes } : poi];
  }));
}

/** 已評估過、位置沒變的建案，直接沿用；分數由 enrich-route-times 依既有路線重新加總。 */
export function reusableAmenity(previous, location) {
  if (!previous || previous.scoreReliability === "unavailable" || location.confidence === "estimated") return null;
  if (previous.location.latitude !== location.latitude || previous.location.longitude !== location.longitude) return null;
  if (!Object.values(previous.nearest).every((poi) => !poi || (poi.routes?.walking && poi.routes?.driving && poi.routes?.peakDriving))) return null;
  return { ...previous, location, score: previous.distanceScore, rawScore: previous.distanceScore, grade: gradeFor(previous.distanceScore) };
}

async function main() {
  const newOnly = process.argv.includes("--new-only");
  // 定位規則改進時用：全部重新定位，但位置沒變的建案沿用設施與路線，不用重算三千多案。
  const relocate = process.argv.includes("--relocate");
  const retryUnlocated = process.argv.includes("--retry-unlocated");
  await mkdir(cacheDirectory, { recursive: true });
  const projectDataset = await readJson(projectsPath, null);
  const previousDataset = await readJson(outputPath, { projects: {} });
  const { locationProjects, scoredProjects } = splitAmenityWork(projectDataset.projects);
  const parcelsOnly = process.argv.some((arg) => arg.startsWith("--parcels"));
  const lookupNew = newOnly && !relocate;
  const geocoded = dropOutdatedParcels(await geocodeProjects(locationProjects, previousDataset.projects || {}), locationProjects);
  const targets = parcelsOnly
    ? await parcelTargets(projectDataset, locationProjects)
    : locationProjects.filter((project) => (retryUnlocated ? needsRetry(project, geocoded[project.id]) : needsOfficialLookup(geocoded[project.id], lookupNew)));
  const refined = parcelsOnly ? geocoded : await refineOfficialIntersections(geocoded, locationProjects, lookupNew, retryUnlocated);
  const locations = await applyManualOverrides(await applyParcels(refined, targets));
  const outside = locationProjects.filter((project) => locations[project.id].confidence !== "estimated" && !insideAmenityBounds(locations[project.id]));
  if (outside.length) throw new Error(`建案位置超出設施查詢範圍：${outside.map((project) => project.name).join("、")}`);
  const reused = new Map(newOnly ? scoredProjects.flatMap((project) => {
    const previous = reusableAmenity(previousDataset.projects?.[project.id], locations[project.id]);
    return previous ? [[project.id, previous]] : [];
  }) : []);
  const toEvaluate = scoredProjects.filter((project) => !reused.has(project.id) && !(newOnly && locations[project.id].confidence === "estimated"));
  const refreshPois = !newOnly || toEvaluate.length > 0;
  const pois = refreshPois ? normalizePois(await loadOverpass()) : previousDataset.pois;
  const poisByCategory = Object.groupBy(pois, (poi) => poi.category);
  const evaluatedIds = new Set(toEvaluate.map((project) => project.id));
  const projects = Object.fromEntries(locationProjects
    .filter((project) => !evaluatedIds.has(project.id))
    .map((project) => [project.id, reused.get(project.id) || unavailableAmenityProject(locations[project.id])]));
  const mapPoiIds = new Set();
  const costcoKey = (items) => (items || []).filter((poi) => poi.category === "costco").map((poi) => `${poi.id}:${poi.latitude}:${poi.longitude}`).sort().join("|");
  const costcoStoresUnchanged = costcoKey(previousDataset.pois) === costcoKey(pois);

  for (const { nearest } of reused.values()) Object.values(nearest).forEach((poi) => poi && mapPoiIds.add(poi.id));
  for (const project of toEvaluate) {
    const location = locations[project.id];
    const measured = Object.fromEntries(Object.keys(categories).map((category) => [category, nearestPoi(location, poisByCategory[category] || [], category)]));
    const nearest = carryOverRoutes(previousDataset.projects?.[project.id], location, measured, costcoStoresUnchanged);
    // 附近數量用完整設施清單計算；網頁只帶各建案最近的設施，避免檔案過大。
    const nearbyCounts = Object.fromEntries(Object.keys(categories).map((category) => [
      category,
      (poisByCategory[category] || []).filter((poi) => haversineMeters(location, poi) <= densityRules[category].radiusMeters).length,
    ]));
    if (location.confidence !== "estimated") Object.values(nearest).forEach((poi) => poi && mapPoiIds.add(poi.id));
    // 好市多分店很少，全部保留，路線步驟才能比較每一家的實際車程。
    (poisByCategory.costco || []).forEach((poi) => mapPoiIds.add(poi.id));
    const rawScore = scoreRules.reduce((total, rule) => total + categoryScore(nearest[rule.category]?.distanceMeters, rule), 0);
    const scoreReliability = location.confidence === "estimated"
      ? "unavailable"
      : location.confidence === "low"
        ? "approximate"
        : "verified";
    projects[project.id] = {
      location,
      score: scoreReliability === "unavailable" ? null : rawScore,
      rawScore,
      grade: scoreReliability === "unavailable" ? null : gradeFor(rawScore),
      scoreReliability,
      nearest,
      nearbyCounts,
    };
  }
  // 沿用的建案可能指到這次圖資已改掉的設施，地圖要繼續找得到它
  const knownPoiIds = new Set(pois.map((poi) => poi.id));
  const mapPois = [...pois, ...(reused.size ? (previousDataset.pois || []).filter((poi) => !knownPoiIds.has(poi.id)) : [])].filter((poi) => mapPoiIds.has(poi.id));

  const payload = {
    generatedAt,
    source: {
      name: "OpenStreetMap contributors",
      url: "https://www.openstreetmap.org/copyright",
      license: "ODbL",
      service: "Overpass API",
    },
    methodology: {
      distance: "兩點間直線距離",
      walkingMetersPerMinute: 80,
      disclaimer: "距離與步行時間為直線距離換算，未考慮實際道路、坡度、圍牆、紅綠燈與出入口，不可當作導航時間。",
      locationDisclaimer: "建案位置先讀官方申報街道；兩條道路可由國土測繪中心資料完全匹配時，顯示官方路口參考點。寫了門牌時，用縣市政府的門牌座標，並核對申報地段；只有路名時，用整條短路，或長路落在申報地段的那一截，並標明誤差範圍（最多 500 公尺）。基地地號查得到時優先用地號：取自 2015 年前的內政部地籍圖，並核對該點現在仍屬於申報地段、和路口或門牌位置相符才採用。都對不到就維持未確認。這些點都不代表精確基地界址。",
      locationSources: [
        { name: "內政部預售屋建案備查資料", url: "https://data.gov.tw/dataset/176351", role: "申報街道與基地" },
        { name: "國土測繪中心路口 API", url: "https://data.gov.tw/dataset/167920", role: "路口坐標與道路範圍" },
        parcelSource,
        ...Object.entries(addressDatasets).map(([city, { id }]) => ({ name: `${city}政府門牌位置資料`, url: `https://data.gov.tw/dataset/${id}`, role: "門牌座標" })),
      ],
      scoreDisclaimer: "基地地號與官方路口位置的分數標為可信；門牌與道路概略位置的分數標為估算；位置未確認的建案不顯示分數。",
      poiBounds: overpassBounds,
      scoreRules,
      ...(previousDataset.methodology?.routing ? { routing: previousDataset.methodology.routing } : {}),
    },
    categories,
    poiCount: refreshPois ? pois.length : previousDataset.poiCount,
    poiCountsByCategory: refreshPois ? Object.fromEntries(Object.keys(categories).map((category) => [category, (poisByCategory[category] || []).length])) : previousDataset.poiCountsByCategory,
    mapPoiCount: mapPois.length,
    pois: mapPois,
    projects,
  };

  await writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  const counts = Object.keys(categories).map((category) => `${categories[category].label} ${(poisByCategory[category] || []).length}`).join("、");
  console.log(`完成：定位 ${locationProjects.length} 個建案，機能評估 ${toEvaluate.length} 個建案（沿用 ${reused.size} 個），${pois.length} 個設施（${counts}），地圖保留 ${mapPois.length} 個`);
  console.log(`輸出：${outputPath}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
