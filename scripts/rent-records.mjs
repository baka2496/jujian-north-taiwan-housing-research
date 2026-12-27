import { floorNumber } from "./sale-records.mjs";
import { rocToIso } from "./data-utils.mjs";
import { LAYOUTS, BUILDINGS, groupKey, SAME_BUILDING_LIMIT } from "../app/rent-market.ts";

// 把官方租賃列分成「一般租屋」和「社宅代管」，只留新簽的住宅租約。
// 2026-12：近一年的住宅租約有七成是社會住宅、三成是續租，不分開的話租金會被拉低；
// 含車位的一般租屋（約四成）又比不含的貴很多，混在一起會把社宅便宜的金額講得太誇張。
const PING = 3.305785;
const SPECIAL = /親友|員工|共有人|特殊關係/u;
const SOCIAL_NOTE = /社會住宅|包租代管計畫/u;

const layoutOf = (row) => {
  if (["獨立套房", "分租套房", "分租雅房"].includes(row.出租型態)) return row.出租型態;
  if (row.出租型態 !== "整棟(戶)出租") return null;
  const rooms = Number(row["建物現況格局-房"]);
  return rooms >= 4 ? "4 房以上" : rooms >= 1 ? `${rooms} 房` : null;
};
const buildingOf = (type) => /有電梯/u.test(type) ? "電梯大樓" : /公寓/u.test(type) ? "公寓" : /透天/u.test(type) ? "透天厝" : null;

/** 回傳 { kind, reason }：kind 是 market／social；不採用時 kind 為 null，並寫出原因。 */
export function classifyRent(row) {
  const reject = (reason) => ({ kind: null, reason });
  if (!/租賃房屋/u.test(row.交易標的) || !/住/u.test(row.主要用途) || /店面|辦公|倉庫|廠/u.test(row.建物型態)) return reject("不是住宅");
  if (SPECIAL.test(row.備註)) return reject("親友、員工等特殊關係");
  if (/續租/u.test(row.備註)) return reject("續租");
  const service = row.租賃住宅服務 ?? "";
  if (/社會住宅代管/u.test(service)) return { kind: "social" };
  // 包租轉租有「房東租給業者」和「業者租給房客」兩種約，官方沒有標是哪一種
  if (/社會住宅/u.test(service) || SOCIAL_NOTE.test(row.備註)) return reject("社宅包租轉租");
  if (/一般包租/u.test(service)) return reject("房東租給業者");
  return { kind: "market" };
}

/** 只留到路段；官方檔有完整門牌與樓層，但那是別人現在住的地方，網站不需要。 */
export function rentRoad(address, district) {
  // 官方地址有時會把縣市、行政區重複寫兩次
  const area = district.normalize("NFKC").replaceAll("臺", "台");
  let text = String(address ?? "").normalize("NFKC").replaceAll("臺", "台").replace(/\s+/gu, "");
  for (let before = null; before !== text;) { before = text; text = text.replace(/^(?:台北市|新北市|桃園市|新竹市|新竹縣)/u, ""); if (text.startsWith(area)) text = text.slice(area.length); }
  return text.match(/^(?:[^\d]{1,5}[里村])?(?:\d+鄰)?([^\d]{1,8}?(?:大道|路|街)(?:[一二三四五六七八九十\d]+段)?)/u)?.[1] ?? null;
}

/** 同一棟的識別：門牌到「號」為止，只在計算時使用，不會寫進網站資料 */
const doorOf = (address) => String(address ?? "").normalize("NFKC").replaceAll("臺", "台").replace(/\s+/gu, "").match(/^.*?號/u)?.[0] ?? null;

/** 同一棟、同樣條件的租約只算最近幾筆（SAME_BUILDING_LIMIT）；其餘的留在逐筆紀錄裡，加上記號、不計入行情。 */
function limitSameBuilding(items) {
  const buildings = Map.groupBy(items.filter((item) => item.door), ({ door, record: [, layout, building, parking] }) => `${door}|${groupKey(layout, building, parking)}`);
  for (const list of buildings.values()) {
    list.sort((a, b) => b.record[0].localeCompare(a.record[0]) || a.record[4] - b.record[4] || JSON.stringify(a.record).localeCompare(JSON.stringify(b.record)));
    for (const { record } of list.slice(SAME_BUILDING_LIMIT)) record[8] += NOT_COUNTED;
  }
  return items.map(({ district, record }) => ({ district, record }));
}
const NOT_COUNTED = 4;
export const isCounted = (record) => record[8] < NOT_COUNTED;

export function rentRecord(row) {
  const layout = LAYOUTS.indexOf(layoutOf(row));
  const building = BUILDINGS.indexOf(buildingOf(row.建物型態));
  const rent = Number(row.總額元);
  const date = rocToIso(row.租賃年月日);
  if (layout < 0 || building < 0 || !(rent > 0) || !date) return null;
  // 官方的總面積把車位也算進去（2 房含車位多出約 9 坪），要扣掉；有車位但沒登記車位面積的，不知道該扣多少，就留空
  const parking = /車位/u.test(row.交易標的);
  const parkingArea = Number(row.車位面積平方公尺) || 0;
  const area = parking && !parkingArea ? 0 : (Number(row.建物總面積平方公尺) - parkingArea) / PING;
  const flags = (row.有無附傢俱 === "有" ? 1 : 0) + (/總額[^，；;。]{0,4}含管理費/u.test(row.備註) ? 2 : 0);
  return [date, layout, building, parking ? 1 : 0, rent, area > 0 ? Math.round(area * 10) / 10 : null, floorNumber(row.租賃層次), rentRoad(row.土地位置建物門牌, row.鄉鎮市區), flags];
}

/**
 * 整理成網站要用的紀錄。同一戶、同一天、同租金、同面積的整戶租約只算一次：
 * 多人合租時官方會每個房客各登一列。分租的房間地址本來就一樣，沒有註明多人承租就各算一筆。
 */
export function rentRecords(rows, { from, to }) {
  const seen = new Set();
  const market = [];
  const social = [];
  const excluded = {};
  const skip = (reason) => { excluded[reason] = (excluded[reason] ?? 0) + 1; };
  for (const row of rows) {
    const date = rocToIso(row.租賃年月日);
    if (!date || date < from || date > to) continue;
    const { kind, reason } = classifyRent(row);
    if (!kind) { skip(reason); continue; }
    const record = rentRecord(row);
    if (!record) { skip("格局、型態或租金沒有登錄清楚"); continue; }
    const shared = /^分租/u.test(row.出租型態) && !/多人共同承租/u.test(row.備註);
    const key = [row.土地位置建物門牌, row.租賃年月日, row.總額元, row.建物總面積平方公尺].join("|");
    if (!shared && seen.has(key)) { skip("同一份租約重複登錄"); continue; }
    seen.add(key);
    (kind === "market" ? market : social).push({ district: row.鄉鎮市區, record, door: doorOf(row.土地位置建物門牌) });
  }
  return { market: limitSameBuilding(market), social: limitSameBuilding(social), excluded };
}
