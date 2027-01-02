import { declaredSection, sameSection, wgs84ToTwd97 } from "./house-numbers.mjs";
import { officialSectionName } from "./road-aliases.mjs";

/**
 * 用申報的基地地號找位置。
 * 官方的地籍圖網站不准大量擷取，這裡用 twland 公開的「地號 GeoJSON API」：資料取自內政部地籍圖，
 * 但停在 2015 年前，之後重劃或重測的地段查不到。所以一定要再用國土測繪中心的點位 API 核對
 * 「這個點現在仍屬於申報的地段」，並和路口、門牌找到的位置互相核對，才採用。
 */
export const parcelSource = { name: "地號 GeoJSON API（2015 年前的內政部地籍圖）", url: "https://twland.ronny.tw/", role: "基地地號坐標" };
export const PARCEL_METHOD = "cadastral-parcel";
const BATCH = 25;
/** 基地本身不會這麼大；超過就不能用中心點代表 */
const MAX_PARCEL_RADIUS_METERS = 200;
const AGREEMENT_MARGIN_METERS = 200;
const CROSSING_RADIUS_METERS = 50;

const plain = (value = "") => value.normalize("NFKC").replace(/\s/gu, "").replaceAll("台", "臺");
/** 2015 年還沒改制的名稱：「龍潭鄉」就是現在的龍潭區 */
const townStem = (name) => plain(name).replace(/[區市鄉鎮]$/u, "");

/** 「麗林段69-2地號」→ { section, number: "69-2" }；寫了好幾筆時取第一筆。 */
export function declaredParcel({ buildingLand = "", city, district }) {
  const value = plain(buildingLand);
  const section = declaredSection(value);
  const matched = section && value.slice(section.length).match(/^0*([1-9][0-9]*)(?:-0*([0-9]+))?/u);
  if (!matched) return null;
  const number = `${matched[1]}${Number(matched[2]) ? `-${matched[2]}` : ""}`;
  return { city, section: plain(officialSectionName(section, city, district)), number };
}
export const parcelKey = ({ city, section, number }) => `${city},${section},${number}`;

function featureParcel({ properties, geometry }) {
  const digits = String(properties["地號"]).padStart(8, "0");
  const sub = Number(digits.slice(-4));
  const points = geometry.coordinates.flat(geometry.type === "MultiPolygon" ? 2 : 1);
  const middle = (axis) => { const values = points.map((point) => point[axis]); return (Math.min(...values) + Math.max(...values)) / 2; };
  const center = wgs84ToTwd97(middle(1), middle(0));
  const extent = points.reduce((far, [longitude, latitude]) => {
    const point = wgs84ToTwd97(latitude, longitude);
    return Math.max(far, Math.hypot(point.x - center.x, point.y - center.y));
  }, 0);
  return {
    key: parcelKey({ city: plain(properties["縣市"]), section: plain(properties["地段"]), number: `${Number(digits.slice(0, -4))}${sub ? `-${sub}` : ""}` }),
    town: properties["鄉鎮"], sectionCode: properties.id, latitude: middle(1), longitude: middle(0), extent,
  };
}

/** 一次查 25 筆、依序查；同名地段在不同行政區時會回傳好幾筆。 */
export async function fetchParcels(keys, fetchJson) {
  const found = new Map();
  for (let index = 0; index < keys.length; index += BATCH) {
    const query = keys.slice(index, index + BATCH).map((key) => `lands[]=${encodeURIComponent(key)}`).join("&");
    const { features } = await fetchJson(`https://twland.ronny.tw/index/search?${query}`);
    for (const parcel of features.map(featureParcel)) found.set(parcel.key, [...(found.get(parcel.key) || []), parcel]);
  }
  return found;
}

/** 同區只有一筆、大小合理才算找到；新竹市的官方檔案不分區，只能看是不是唯一。 */
export function pickParcel(candidates = [], city, district) {
  const here = city === district ? candidates : candidates.filter((item) => townStem(item.town) === townStem(district));
  return here.length === 1 && here[0].extent <= MAX_PARCEL_RADIUS_METERS ? here[0] : null;
}

/** 和路口、門牌找到的位置差太多時，無法判斷哪個才對，就不採用。沒標範圍的舊道路定位本來就不可靠，不拿來否決。 */
export function agreesWithLocation(parcel, location) {
  const radius = location.officialReference?.radiusMeters ?? (location.confidence === "high" ? CROSSING_RADIUS_METERS : null);
  if (location.confidence === "estimated" || radius === null) return true;
  const a = wgs84ToTwd97(parcel.latitude, parcel.longitude);
  const b = wgs84ToTwd97(location.latitude, location.longitude);
  return Math.hypot(a.x - b.x, a.y - b.y) <= radius + AGREEMENT_MARGIN_METERS;
}

export function parcelLocation(parcel, { section, number }, queryAddress) {
  return {
    latitude: Number(parcel.latitude.toFixed(6)),
    longitude: Number(parcel.longitude.toFixed(6)),
    confidence: "high",
    method: PARCEL_METHOD,
    label: "基地地號定位",
    queryAddress,
    officialReference: { provider: parcelSource.name, section, parcelNumber: number, sectionCode: parcel.sectionCode },
  };
}

export function hasCurrentParcel(project, location) {
  const declared = declaredParcel(project);
  const { section, parcelNumber } = location?.officialReference || {};
  return location?.method === PARCEL_METHOD && declared?.section === section && declared?.number === parcelNumber;
}

/** locations 會直接更新；回傳 false 代表地號服務連不上，這次沒有查。 */
export async function refineByParcels({ projects, locations, sectionName, fetchJson }) {
  const cases = projects.filter((project) => !hasCurrentParcel(project, locations[project.id]))
    .map((project) => ({ project, declared: declaredParcel(project) })).filter((item) => item.declared);
  if (!cases.length) return true;
  let parcels;
  try {
    parcels = await fetchParcels([...new Set(cases.map(({ declared }) => parcelKey(declared)))], fetchJson);
  } catch (error) {
    console.warn(`地號服務無法使用，這次先略過：${error.message}`);
    return false;
  }
  const counts = { used: 0, missing: 0, moved: 0, conflict: 0 };
  const queue = [...cases];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const { project, declared } = item;
      const current = locations[project.id];
      const parcel = pickParcel(parcels.get(parcelKey(declared)), project.city, project.district);
      if (!parcel) counts.missing += 1;
      else if (!sameSection(plain(await sectionName(wgs84ToTwd97(parcel.latitude, parcel.longitude)) || ""), declared.section)) counts.moved += 1;
      else if (!agreesWithLocation(parcel, current)) {
        counts.conflict += 1;
        console.warn(`地號和原本的位置對不上，維持原狀：${project.city}${project.district} ${project.name} ${project.address} ${project.buildingLand}`);
      } else {
        counts.used += 1;
        locations[project.id] = parcelLocation(parcel, declared, current.queryAddress);
      }
    }
  }));
  console.log(`地號定位：採用 ${counts.used} 案；查不到 ${counts.missing} 案；地段已變更 ${counts.moved} 案；和原位置對不上 ${counts.conflict} 案`);
  return true;
}
