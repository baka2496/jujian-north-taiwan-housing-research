import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchBytes, todayTaipei } from "./data-utils.mjs";
import { rentRoad } from "./rent-records.mjs";
import { insideDistrict } from "./district-shapes.mjs";
import { FEATURES } from "./home-features.mjs";

// 正在招租的官方房源：臺北市包租代管（逐戶）＋住都中心社會住宅（逐處）。
// 兩個來源各自獨立：其中一個連不上就保留上次的內容和日期，不影響另一個，也不擋下整批更新。
const output = new URL("../data/processed/rent-listings.json", import.meta.url);
const taipei = "https://leasing-and-management.udd.gov.taipei";
const portal = "https://www.socialhousing.tw";
const cityNames = new Map([["台北市", "臺北市"], ["臺北市", "臺北市"], ["新北市", "新北市"], ["桃園市", "桃園市"], ["新竹市", "新竹市"], ["新竹縣", "新竹縣"]]);

// 臺北市的主機偶爾會中斷連線，隔幾秒再試
async function retry(run) {
  for (let attempt = 1; ; attempt += 1) {
    try { return await run(); }
    catch (error) {
      if (attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}

const readText = (url, parse = (text) => text) => retry(async () => parse((await fetchBytes(url)).toString("utf8")));
const readApi = (url) => readText(url, JSON.parse);
/** 只問檔案多大，不下載；照片已經拿掉的回傳 null */
const fileSize = (url) => retry(async () => {
  const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(30_000) });
  if (response.status === 404) return null;
  const bytes = Number(response.headers.get("content-length"));
  if (!response.ok || !bytes) throw new Error(`${response.status}：讀不到檔案大小`);
  return bytes;
});

/**
 * 每一戶的頁面才有業者電話、物件編號、樓層、屋齡和設備；有了電話就能直接約看房，不用再跳去官網。
 * 設備只收官網標示「有」的。沒標的不等於沒有（2026-12：忠孝東路那戶照片裡有冷氣，官網沒標），畫面不能寫成「沒有」。
 */
export function homeDetail(html) {
  const page = html.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));
  const facts = new Map([...page.matchAll(/<div class="col-6 text-body-secondary">\s*([^<]+?)\s*<\/div>\s*<div class="col-6">\s*([^<]*?)\s*<\/div>/g)].map(([, name, value]) => [name, value]));
  const count = (name) => /^\d/.test(facts.get(name) ?? "") ? parseFloat(facts.get(name)) : null;
  const [, agency, caseNo, rest] = page.match(/<div class="mb-2 fs-4">\s*([^<]+?)\s*<\/div>\s*<div class="mb-2 text-body-secondary">\s*物件編號：\s*([^<]*?)\s*<\/div>([\s\S]{0,600})/) ?? [];
  const phone = rest?.match(/>\s*(0\d{1,3}-\d{5,8}(?:#\d+)?)\s*</)?.[1];
  // 一格一個圖示：同一格的樣式才是它自己的「有」或「沒有標」
  const icons = page.split('<div class="col text-center').slice(1).map((cell) => ({ off: /^[^"]*house-info-icon-disabled/.test(cell), name: cell.replace(/^[^>]*>/, "").match(/text-nowrap[^>]*>\s*([^<]+?)\s*</)?.[1] }));
  if (!agency || !phone || !count("臥室數") || icons.length !== FEATURES.length || icons.some(({ name }, index) => name !== FEATURES[index])) throw new Error("臺北市包租代管每一戶的頁面格式變了");
  return {
    agency, phone, caseNo: caseNo || null, bedrooms: count("臥室數"), halls: count("廳數"), baths: count("衛浴數"),
    floor: count("樓層數"), floors: count("總樓層數"), age: count("屋齡"), area: count("面積"), features: icons.filter(({ off }) => !off).map(({ name }) => name),
  };
}

/** 逐戶補上細節；某一戶讀不到就沿用上次的，沒有上次的就留空，畫面會改放官網連結 */
export async function withDetails(homes, before = [], read = readText) {
  const known = new Map(before.map((home) => [home.id, home.detail]));
  const waiting = homes.map((home, index) => ({ home, index })), result = [], failures = [];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const { home, index } = next;
      let detail = known.get(home.id) ?? null;
      try {
        const { area, ...found } = homeDetail(await read(home.url));
        if (home.area !== null && area !== home.area) throw new Error("坪數和清單不同");
        detail = found;
      } catch (error) { failures.push(`${home.id}（${error.cause?.code ?? error.message}）`); }
      result[index] = { ...home, detail };
    }
  }));
  if (failures.length) console.warn(`⚠ ${failures.length} 戶的電話和設備這次沒有讀到，沿用上次的：${failures.join("、")}`);
  return result;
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

/** 社會住宅每種房型的照片和格局圖。只記檔名：住都中心寫「版權所有」，所以不存照片，畫面直接讀官網的檔案並註明出處。 */
export function roomPictures(payload) {
  const rooms = payload?.Data?.ROOMS;
  const pictures = Array.isArray(rooms) ? rooms.flatMap((room) => [...(room.IMGS ?? []).map(({ FILE_PATH }) => [FILE_PATH, {}]), [room.LAYOUT_PATH, { plan: true }]].flatMap(([file, kind]) => {
    const name = /^Room\\(\d+)\\([\w.-]+\.(?:jpe?g|png))$/i.exec(file ?? "");
    return name && room.NM_ROOM ? [{ room: room.NM_ROOM, file: `${name[1]}/${name[2]}`, ...kind }] : [];
  })) : [];
  if (!pictures.some(({ plan }) => !plan)) throw new Error("住都中心房型照片的資料格式變了");
  return pictures;
}

/** wanted：正在受理、要顯示照片的那幾棟。也記下檔案大小：官網有很多 4～16 MB 的相機原圖，不能直接放上來。讀不到就沿用上次的 */
export async function withPictures(buildings, before = [], wanted, read = readApi, size = fileSize) {
  const known = new Map(before.map((building) => [building.no, building.pictures]));
  return Promise.all(buildings.map(async (building) => {
    if (!wanted.has(building.no)) return building;
    try {
      const pictures = [];
      for (const picture of roomPictures(await read(`${portal}/Portalsvc/api/Building/Normal/${building.no}/Detail`))) {
        const bytes = await size(`${portal}/portal/Room/${picture.file}`);
        if (bytes) pictures.push({ ...picture, kb: Math.ceil(bytes / 1024) });
      }
      return { ...building, pictures };
    } catch (error) {
      console.warn(`⚠ ${building.name}的照片這次沒有讀到（${error.cause?.code ?? error.message}），沿用上次的`);
      return known.get(building.no) ? { ...building, pictures: known.get(building.no) } : building;
    }
  }));
}

const photoBuildings = async () => new Set(JSON.parse(await readFile(new URL("../data/manual/social-housing-openings.json", import.meta.url), "utf8")).openings.flatMap((opening) => opening.photoBuilding ?? []));

const sources = {
  homes: { name: "臺北市社會住宅包租代管服務網", url: `${taipei}/`, license: "政府網站資料開放宣告", load: async (before) => withDetails(taipeiHomes(await readApi(`${taipei}/api/house`)), before) },
  buildings: { name: "住都中心安居好室入口網", url: `${portal}/portal/FindGoodHouseBuilding`, license: "版權所有；只引用公告事實，照片直接讀官網的檔案、不另存", load: async (before) => withPictures(openBuildings(await readApi(`${portal}/Portalsvc/api/Building/Normal/List`)), before, await photoBuildings()) },
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const previous = JSON.parse(await readFile(output, "utf8").catch(() => "{}"));
  const result = {};
  await Promise.all(Object.entries(sources).map(async ([key, { load, ...source }]) => {
    try { result[key] = { fetchedAt: todayTaipei(), source, items: await load(previous[key]?.items) }; }
    catch (error) {
      if (!previous[key]) throw error;
      console.warn(`⚠ ${source.name} 這次沒有抓到（${error.cause?.code ?? error.message}），沿用 ${previous[key].fetchedAt} 的內容`);
      result[key] = previous[key];
    }
  }));
  await writeFile(output, `${JSON.stringify({ homes: result.homes, buildings: result.buildings }, null, 1)}\n`);
  console.log(`官方房源：臺北市包租代管招租中 ${result.homes.items.length} 戶（${result.homes.fetchedAt}）、招租中的社會住宅 ${result.buildings.items.length} 處（${result.buildings.fetchedAt}）`);
}
