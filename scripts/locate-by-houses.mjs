import {
  addressTownCodes,
  loadHouseRows,
} from "./house-number-source.mjs";
import {
  buildHouseIndex,
  declaredSection,
  alreadyAsPrecise,
  extentCoversHouses,
  locateBetween,
  locateCrossing,
  locateHouse,
  locateRoadInSection,
  locateStreet,
  parseDeclaredHouse,
  parseDeclaredPlace,
  roadCells,
  roadFamily,
  roadPoints,
  sameSection,
  twd97ToWgs84,
  wgs84ToTwd97,
} from "./house-numbers.mjs";
import { cleanDeclaredAddress, extractIntersectionRoads, roadTokens } from "./nlsc-intersections.mjs";
import { officialSectionName } from "./road-aliases.mjs";

export const houseMethods = {
  house: { method: "official-house-number", label: "門牌概略位置" },
  neighbour: { method: "official-house-number", label: "門牌概略位置" },
  between: { method: "official-house-number", label: "前後門牌推算位置" },
  lane: { method: "official-house-number", label: "巷口推算位置" },
  street: { method: "official-house-street", label: "道路概略位置" },
  section: { method: "official-road-section", label: "道路與地段概略位置" },
  crossing: { method: "official-road-crossing", label: "路口概略位置" },
};
export const houseMethodNames = new Set(Object.values(houseMethods).map((item) => item.method));

export function houseLocation(found, queryAddress, provider = "縣市政府門牌位置資料") {
  const { latitude, longitude } = twd97ToWgs84(found.x, found.y);
  const { method, label } = houseMethods[found.kind];
  return {
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
    confidence: "low",
    method,
    label: `${label}（約 ${found.radiusMeters} 公尺內）`,
    queryAddress,
    officialReference: {
      provider,
      road: found.road,
      ...(found.matchedNumber ? { matchedNumber: found.matchedNumber } : {}),
      ...(found.betweenNumbers ? { betweenNumbers: found.betweenNumbers } : {}),
      ...(found.crossRoad ? { crossRoad: found.crossRoad } : {}),
      ...(found.section ? { section: found.section } : {}),
      radiusMeters: found.radiusMeters,
    },
  };
}

/** 門牌點要和申報地段對得起來：點本身，或周圍 100、150 公尺內屬於同一地段才採用。 */
export async function agreesWithSection(point, section, sectionAt) {
  if (!section || sameSection(await sectionAt(point), section)) return true;
  for (const distance of [100, 150]) {
    for (let turn = 0; turn < 8; turn += 1) {
      const angle = turn * Math.PI / 4;
      const near = { x: point.x + distance * Math.cos(angle), y: point.y + distance * Math.sin(angle) };
      if (sameSection(await sectionAt(near), section)) return true;
    }
  }
  return false;
}

async function inParallel(items, workers, task) {
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await task(item);
    }
  }));
}

/**
 * 官方路口對不到的建案，改用縣市政府的門牌座標。
 * locations 會直接更新；回傳這次無法使用門牌資料的縣市，呼叫端下次要再試。
 */
export async function refineByHouseNumbers({ projects, locations, crossingsFor, sectionName, unlocated, directory }) {
  const cases = projects.map((project) => {
    const address = cleanDeclaredAddress(project.address, project.city, project.district);
    const declared = parseDeclaredHouse(address);
    const house = declared?.number ? declared : parseDeclaredPlace(address) || declared;
    const others = roadTokens(address).map((road) => parseDeclaredHouse(road)?.road).filter(Boolean);
    return {
      project, house,
      towns: addressTownCodes(project.city, project.district, project.address),
      crossing: extractIntersectionRoads(address),
      roads: [...new Set([house?.road, ...others].filter(Boolean))],
      section: officialSectionName(declaredSection(project.buildingLand), project.city, project.district),
    };
  }).filter((item) => item.house && item.towns.length);
  const wantedRoads = new Set(cases.flatMap(({ towns, roads }) => towns.flatMap((town) => roads.map((road) => roadFamily(town, road)))));
  const { rows, failedCities } = await loadHouseRows([...new Set(cases.map(({ project }) => project.city))], wantedRoads, directory);
  const index = buildHouseIndex(rows);
  const counts = { house: 0, neighbour: 0, street: 0, section: 0, between: 0, lane: 0, crossing: 0, kept: 0, rejected: 0, withdrawn: 0 };

  await inParallel(cases.filter(({ project }) => !failedCities.has(project.city)), 6, async ({ project, house, towns, roads, crossing, section }) => {
    const pointsOf = async (road) => (await crossingsFor(project, road)).map((item) => ({ name: item.name, ...wgs84ToTwd97(item.latitude, item.longitude) }));
    const current = locations[project.id];
    let found = locateHouse(index, towns, house);
    const rejected = Boolean(found) && !await agreesWithSection(found, section, sectionName);
    if (rejected) {
      counts.rejected += 1;
      found = null;
    }
    // 原本的道路範圍經門牌核對沒問題，就不要動它。
    if (found ? alreadyAsPrecise(found, current) : current.method === "nlsc-road-extent" && extentCoversHouses(index, towns, current)) {
      counts.kept += 1;
      return;
    }
    // 聚落只認同一號：查不到這一號時，其他幾戶的範圍說明不了它在哪裡。
    if (!found && !rejected && !house.place) found = locateStreet(index, towns, house);
    for (const road of found || !section || house.place ? [] : roads) {
      const crossings = await pointsOf(road);
      const cells = roadCells(index, towns, road, crossings);
      const names = new Map();
      for (const [key, point] of cells) names.set(key, await sectionName(point, key));
      found = locateRoadInSection(cells, (key) => names.get(key), section, road);
      if (found) break;
    }
    // 以下都是推算，一定要有申報地段而且對得上才採用。
    if (!found && !rejected && house.number && section) {
      const guess = locateBetween(index, towns, house, await pointsOf(house.road));
      if (guess && await agreesWithSection(guess, section, sectionName)) found = guess;
    }
    if (!found && crossing && section) {
      const points = [];
      for (const road of crossing) points.push(roadPoints(index, towns, road, await pointsOf(road)));
      const guess = locateCrossing(points[0], points[1], crossing);
      if (guess && await agreesWithSection(guess, section, sectionName)) found = guess;
    }
    if (found) {
      counts[found.kind] += 1;
      locations[project.id] = houseLocation(found, current.queryAddress);
    } else if (current.confidence !== "estimated") {
      counts.withdrawn += 1;
      locations[project.id] = unlocated(project, current.queryAddress);
    }
  });
  console.log(`門牌定位：同號 ${counts.house} 案、鄰近門牌 ${counts.neighbour} 案、整條短路或巷弄 ${counts.street} 案、路名加地段 ${counts.section} 案、前後門牌推算 ${counts.between} 案、巷口推算 ${counts.lane} 案、兩路門牌推算路口 ${counts.crossing} 案；`
    + `原有道路範圍經門牌核對沿用 ${counts.kept} 案；地段對不上不採用 ${counts.rejected} 案；原範圍有誤改回未確認 ${counts.withdrawn} 案`);
  return failedCities;
}
