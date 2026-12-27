import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchBytes, todayTaipei } from "./data-utils.mjs";
import { rentRoad } from "./rent-records.mjs";
import { insideDistrict } from "./district-shapes.mjs";

// 正在招租的官方房源：臺北市包租代管（逐戶）＋住都中心社會住宅（逐處）。
// 兩個來源各自獨立：其中一個連不上就保留上次的內容和日期，不影響另一個，也不擋下整批更新。
const output = new URL("../data/processed/rent-listings.json", import.meta.url);
const taipei = "https://leasing-and-management.udd.gov.taipei";
const portal = "https://www.socialhousing.tw";
const cityNames = new Map([["台北市", "臺北市"], ["臺北市", "臺北市"], ["新北市", "新北市"], ["桃園市", "桃園市"], ["新竹市", "新竹市"], ["新竹縣", "新竹縣"]]);

// 臺北市的主機偶爾會中斷連線，隔幾秒再試
async function readApi(url) {
  for (let attempt = 1; ; attempt += 1) {
    try { return JSON.parse((await fetchBytes(url)).toString("utf8")); }
    catch (error) {
      if (attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}

/**
 * 地圖上的概略位置：取到小數第三位（約 100 公尺），不標出是哪一戶。
 * 官網座標偶爾是錯的（2026-12：文山區興隆路的房子標在 1.8 公里外的大安區），不在該行政區內就不用。
 */
function roughLocation(row) {
  const [latitude, longitude] = [row.lat, row.lng].map(Number);
  return insideDistrict("臺北市", row.districtName, latitude, longitude)
    ? { latitude: Number(latitude.toFixed(3)), longitude: Number(longitude.toFixed(3)) }
    : { latitude: null, longitude: null };
}

/**
 * 只留招租中（houseStatus 0）的房子；門牌只留到路段。
 * 照片：臺北市「政府網站資料開放宣告」涵蓋網站上所有資料與素材，只排除「特別聲明須另取得同意」的；
 * 2026-12-27 看過租屋網各頁，沒有對照片另外聲明。只存編號，畫面直接讀官網縮好的尺寸並註明出處。
 */
const photoIds = (names) => (names ?? []).map((name) => /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jpe?g$/i.exec(name)?.[1]).filter(Boolean);
export function taipeiHomes(rows) {
  if (!Array.isArray(rows) || !rows.length || !rows.every((row) => Number.isInteger(row.houseStatus) && row.id && row.districtName)) throw new Error("臺北市包租代管的資料格式變了");
  return rows.filter((row) => row.houseStatus === 0 && !row.dateOfDeleted).map((row) => ({
    id: row.id, city: "臺北市", district: row.districtName, road: rentRoad(row.address, row.districtName),
    layout: row.houseStyle, building: row.houseType, area: Number(row.numberOfPlain) || null, rent: Number(row.rent),
    postedAt: String(row.dateOfCreated).slice(0, 10), url: `${taipei}/house/${row.id}`, photos: photoIds(row.photos), ...roughLocation(row),
  })).sort((a, b) => b.postedAt.localeCompare(a.postedAt) || b.id - a.id);
}

export function openBuildings(payload) {
  const rows = payload?.Data;
  if (!Array.isArray(rows) || !rows.length || !rows.every((row) => row.NO_BUILD && row.NM_BUILD && row.CD_STATUS)) throw new Error("住都中心社會住宅清單的資料格式變了");
  // 同一處社宅會出現在好幾個生活圈
  const unique = new Map(rows.map((row) => [row.NO_BUILD, row]));
  return [...unique.values()].filter((row) => row.CD_STATUS === "RENT" && cityNames.has(row.NM_CITY)).map((row) => ({
    no: row.NO_BUILD, city: cityNames.get(row.NM_CITY), district: row.NM_TOWN, name: row.NM_BUILD.trim(),
    rooms: (row.HFORM ?? []).map((form) => ({ name: form.NM_HFORM, units: Number(form.QT_HOUSE) || null })),
  })).sort((a, b) => a.no.localeCompare(b.no));
}

const sources = {
  homes: { name: "臺北市社會住宅包租代管服務網", url: `${taipei}/`, license: "政府網站資料開放宣告", load: async () => taipeiHomes(await readApi(`${taipei}/api/house`)) },
  buildings: { name: "住都中心安居好室入口網", url: `${portal}/portal/FindGoodHouseBuilding`, license: "只引用公告事實並附連結", load: async () => openBuildings(await readApi(`${portal}/Portalsvc/api/Building/Normal/List`)) },
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const previous = JSON.parse(await readFile(output, "utf8").catch(() => "{}"));
  const result = {};
  await Promise.all(Object.entries(sources).map(async ([key, { load, ...source }]) => {
    try { result[key] = { fetchedAt: todayTaipei(), source, items: await load() }; }
    catch (error) {
      if (!previous[key]) throw error;
      console.warn(`⚠ ${source.name} 這次沒有抓到（${error.cause?.code ?? error.message}），沿用 ${previous[key].fetchedAt} 的內容`);
      result[key] = previous[key];
    }
  }));
  await writeFile(output, `${JSON.stringify({ homes: result.homes, buildings: result.buildings }, null, 1)}\n`);
  console.log(`官方房源：臺北市包租代管招租中 ${result.homes.items.length} 戶（${result.homes.fetchedAt}）、招租中的社會住宅 ${result.buildings.items.length} 處（${result.buildings.fetchedAt}）`);
}
