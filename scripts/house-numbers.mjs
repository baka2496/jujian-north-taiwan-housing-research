import { createReadStream } from "node:fs";
import { normalizeRoadName } from "./nlsc-intersections.mjs";

/** 官方門牌檔的座標是 TWD97 二度分帶（EPSG:3826），轉成地圖用的經緯度。 */
export function twd97ToWgs84(x, y) {
  const a = 6_378_137;
  const f = 1 / 298.257222101;
  const k0 = 0.9999;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const mu = y / k0 / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256));
  const p = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu)
    + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu);
  const c = ep2 * Math.cos(p) ** 2;
  const t = Math.tan(p) ** 2;
  const n = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const r = a * (1 - e2) / (1 - e2 * Math.sin(p) ** 2) ** 1.5;
  const d = (x - 250_000) / (n * k0);
  const latitude = p - (n * Math.tan(p) / r) * (d ** 2 / 2 - (5 + 3 * t + 10 * c - 4 * c ** 2 - 9 * ep2) * d ** 4 / 24
    + (61 + 90 * t + 298 * c + 45 * t ** 2 - 252 * ep2 - 3 * c ** 2) * d ** 6 / 720);
  const longitude = (d - (1 + 2 * t + c) * d ** 3 / 6
    + (5 - 2 * c + 28 * t - 3 * c ** 2 + 8 * ep2 + 24 * t ** 2) * d ** 5 / 120) / Math.cos(p);
  return { latitude: latitude * 180 / Math.PI, longitude: 121 + longitude * 180 / Math.PI };
}

const plain = (value = "") => value.normalize("NFKC").replace(/\s/gu, "").replaceAll("台", "臺").replaceAll("舘", "館");
// 段名不一定只有數字，官方路名也有「光明六路東一段」「民族路雙連三段」「文化路石橋段」；後面接地號的是地段，不是路。
const sectionPart = "(?:[^路街道巷弄號段與及和跟至近、，,0-9]{0,4}[一二三四五六七八九十0-9]{0,2}段(?![0-9、-]+(?:地號|等|號等)))?";
const roadPart = `\\p{Script=Han}[\\p{Script=Han}0-9]*?(?:大道|路|街)${sectionPart}`;
const lanePart = "(?:([0-9]+(?:[之-][0-9]+)?)巷)?(?:([0-9]+(?:[之-][0-9]+)?)弄)?";
const numberedAddress = new RegExp(`(${roadPart})${lanePart}([0-9]+)(?:[之-]([0-9]+))?(?:[、,，及~至-][0-9之-]+)*號`, "u");
const laneAddress = new RegExp(`(${roadPart})${lanePart}`, "u");

/** 去掉門牌檔與申報地址不一致的寫法：里、鄰，以及「基隆路2段」與「基隆路二段」。 */
function streetName(value) {
  return normalizeRoadName(value.replace(/^.*?[0-9]+鄰/u, "").replace(/^[\p{Script=Han}?□]{1,3}里(?=\p{Script=Han}{2,}[路街道])/u, ""));
}

/** 申報地址拆成路、巷、弄、號；地號、路口與沒有路名的地址回傳 null。 */
export function parseDeclaredHouse(address = "") {
  const value = plain(address).replace(/^.*?[0-9]+鄰/u, "").replace(/^[\p{Script=Han}?□]{1,3}里(?=\p{Script=Han}{2,}[路街道])/u, "");
  const numbered = value.match(numberedAddress);
  const matched = numbered || value.match(laneAddress);
  if (!matched) return null;
  // 「新五路二段上芳洲路69號」寫了兩條路，門牌屬於最靠近號碼的那一條。
  const roads = numbered ? matched[1].split(/(?<=(?:路|街|大道)(?:[一二三四五六七八九十0-9]+段)?)(?=\p{Script=Han}{2,}(?:路|街|大道))/u) : [matched[1]];
  const house = {
    road: streetName(roads.at(-1)),
    lane: (matched[2] || "").replace("-", "之"),
    alley: (matched[3] || "").replace("-", "之"),
    number: numbered ? Number(numbered[4]) : null,
    sub: numbered?.[5] ? Number(numbered[5]) : null,
  };
  return house.number === null && !house.lane ? { ...house, number: null } : house;
}

export const streetKey = ({ road, lane = "", alley = "" }) => `${road}|${lane}|${alley}`;

/** 門牌檔的「１３號五樓」「１７５之２號」「３３I-之６」都取出門牌號與之號。 */
export function parseHouseNumber(value = "") {
  const matched = plain(value).match(/^([0-9]+)(?:I-)?(?:之([0-9]+))?/u);
  return matched ? { number: Number(matched[1]), sub: matched[2] ? Number(matched[2]) : null } : null;
}

// 門牌檔有四百多萬列，但路名與巷弄只有幾萬種；整理過的寫法記起來，讀檔才不會慢。
function remember(convert) {
  const known = new Map();
  return (value) => {
    if (!known.has(value)) known.set(value, convert(value));
    return known.get(value);
  };
}
const roadCell = remember((value) => plain(normalizeRoadName(value)));
const laneCell = remember((value) => plain(value).replace(/巷$/u, ""));
const alleyCell = remember((value) => plain(value).replace(/弄$/u, ""));

/** 門牌檔一列轉成 { town, road, lane, alley, number, sub, x, y }；新竹市的檔案把地址寫在同一欄。 */
export function parseAddressRow(line) {
  const cells = line.split(",").map((cell) => cell.trim().replace(/^"|"$/gu, "").trim());
  if (cells.length !== 11 && cells.length !== 7) return null;
  const x = Number(cells.at(-2));
  const y = Number(cells.at(-1));
  if (!(x > 200_000 && x < 400_000 && y > 2_600_000 && y < 2_900_000)) return null;
  if (cells.length === 7) {
    const house = parseDeclaredHouse(cells[4]);
    return house?.number ? { town: cells[1], ...house, x, y } : null;
  }
  const house = parseHouseNumber(cells[8]);
  if (!house || !cells[4]) return null;
  return {
    town: cells[1],
    road: roadCell(cells[4]),
    lane: laneCell(cells[6]),
    alley: alleyCell(cells[7]),
    ...house, x, y,
  };
}

/** 逐列讀門牌檔（最大約 200 MB），只留下 keep 要的列，避免整個檔案放進記憶體。 */
export async function readAddressFile(filePath, { encoding = "utf-8", keep }) {
  const decoder = new TextDecoder(encoding);
  const rows = [];
  let rest = "";
  const accept = (line) => {
    const row = parseAddressRow(line);
    if (row && keep(row)) rows.push(row);
  };
  for await (const chunk of createReadStream(filePath, { highWaterMark: 1 << 20 })) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = lines.pop();
    lines.forEach(accept);
  }
  if (rest) accept(rest);
  return rows;
}

/** 經緯度轉回 TWD97：用反算逐步逼近，誤差遠小於 1 公尺，只用來把官方路口放進同一套格子。 */
export function wgs84ToTwd97(latitude, longitude) {
  const eastMeters = Math.cos(latitude * Math.PI / 180) * 111_320;
  let x = 250_000 + (longitude - 121) * eastMeters;
  let y = latitude * 110_600;
  for (let round = 0; round < 8; round += 1) {
    const guess = twd97ToWgs84(x, y);
    x += (longitude - guess.longitude) * eastMeters;
    y += (latitude - guess.latitude) * 110_700;
  }
  return { x, y };
}

const withoutSection = (road) => road.replace(/[一二三四五六七八九十]+段$/u, "");
export const roadFamily = (town, road) => `${town}|${withoutSection(road)}`;

export function buildHouseIndex(rows) {
  const families = new Map();
  for (const row of rows) {
    const key = roadFamily(row.town, row.road);
    if (!families.has(key)) families.set(key, []);
    families.get(key).push(row);
  }
  return families;
}

/** 這條路的門牌；申報地址省略「段」時會拿到全部各段，由呼叫端決定能不能用。 */
function rowsOnRoad(index, towns, road) {
  const family = towns.flatMap((town) => index.get(roadFamily(town, road)) || []);
  const exact = family.filter((row) => row.road === road);
  return exact.length || withoutSection(road) !== road ? exact : family;
}

function middle(rows) {
  const xs = rows.map((row) => row.x);
  const ys = rows.map((row) => row.y);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  return { x, y, extent: rows.reduce((far, row) => Math.max(far, Math.hypot(row.x - x, row.y - y)), 0) };
}

const roundUp = (meters) => Math.ceil(meters / 50) * 50;
export const HOUSE_RADIUS_METERS = 150;
export const NEIGHBOUR_RADIUS_METERS = 200;
export const MAX_RADIUS_METERS = 500;
const MAX_NEIGHBOUR_GAP = 10;
const MAX_SAME_NUMBER_SPREAD_METERS = 100;

/**
 * 用申報門牌找位置：先找同一號，沒有（老屋已拆或新編門牌）就用同一側差 10 號以內最近的門牌。
 * 同號卻散在各處（例如兩個區有同名的路）時不猜。
 */
export function locateHouse(index, towns, house) {
  if (!house?.number) return null;
  const street = rowsOnRoad(index, towns, house.road).filter((row) => row.lane === house.lane && row.alley === house.alley);
  if (new Set(street.map((row) => row.road)).size > 1) return null;
  const sameNumber = street.filter((row) => row.number === house.number);
  const sameSub = sameNumber.filter((row) => row.sub === house.sub);
  const nearest = street
    .filter((row) => row.number % 2 === house.number % 2 && Math.abs(row.number - house.number) <= MAX_NEIGHBOUR_GAP)
    .reduce((best, row) => (best === null || Math.abs(row.number - house.number) < Math.abs(best - house.number) ? row.number : best), null);
  const chosen = sameSub.length ? sameSub : sameNumber.length ? sameNumber : street.filter((row) => row.number === nearest);
  if (!chosen.length) return null;
  const { x, y, extent } = middle(chosen);
  if (extent > MAX_SAME_NUMBER_SPREAD_METERS) return null;
  return {
    kind: sameNumber.length ? "house" : "neighbour",
    x, y, road: house.road, matchedNumber: chosen[0].number,
    radiusMeters: sameNumber.length ? HOUSE_RADIUS_METERS : NEIGHBOUR_RADIUS_METERS,
  };
}

/** 整條巷子或整條短路的門牌範圍；超過 500 公尺就無法判斷在哪一段。 */
export function locateStreet(index, towns, house) {
  if (!house) return null;
  const road = rowsOnRoad(index, towns, house.road);
  const lane = house.lane ? road.filter((row) => row.lane === house.lane) : [];
  const alley = house.alley ? lane.filter((row) => row.alley === house.alley) : [];
  const chosen = alley.length ? alley : lane.length ? lane : road.filter((row) => !row.lane);
  if (chosen.length < 3) return null;
  const { x, y, extent } = middle(chosen);
  const radiusMeters = roundUp(extent + 100);
  if (radiusMeters > MAX_RADIUS_METERS) return null;
  return { kind: "street", x, y, road: `${house.road}${chosen === road ? "" : lane.length ? `${house.lane}巷` : ""}`, radiusMeters };
}

/** 申報基地的地段名稱，例如「草湳坡段草湳坡小段12地號」取「草湳坡段草湳坡小段」。 */
export function declaredSection(buildingLand = "") {
  return plain(buildingLand).match(/^(.*?段(?:[^段0-9]{1,6}小段)?)(?=[0-9])/u)?.[1] || null;
}

/** 官方有時寫「草湳坡段草湳坡小段」、申報只寫其中一層，兩種寫法都算同一地段。 */
export function sameSection(official, declared) {
  const name = plain(official);
  if (!name || !declared) return false;
  // 只接受「某某段」後面接小段的差別，避免「永福段」配到「新永福段」。
  return name === declared || name.endsWith(`段${declared}`) || declared.endsWith(`段${name}`);
}

const CELL_METERS = 100;
export const cellKey = ({ x, y }) => `${Math.round(x / CELL_METERS)},${Math.round(y / CELL_METERS)}`;

/** 沿路每 100 公尺取一個門牌或官方路口，用來查它在哪個地段。 */
export function roadCells(index, towns, road, crossings = []) {
  const cells = new Map();
  for (const point of [...rowsOnRoad(index, towns, road).filter((row) => !row.lane), ...crossings]) {
    const key = cellKey(point);
    if (!cells.has(key)) cells.set(key, { x: point.x, y: point.y });
  }
  return cells;
}

/**
 * 長路只看落在申報地段裡的那一截。只剩一個點時常常是路的邊角，不採用。
 * 門牌不會剛好蓋滿整個基地，所以範圍再放寬，最少標 300 公尺。
 */
export function locateRoadInSection(cells, sectionOf, section, road) {
  if (!section) return null;
  const inside = [...cells].filter(([key]) => sameSection(sectionOf(key), section)).map(([, point]) => point);
  if (inside.length < 2) return null;
  const { x, y, extent } = middle(inside);
  const radiusMeters = Math.max(300, roundUp(extent + 100));
  if (radiusMeters > MAX_RADIUS_METERS) return null;
  return { kind: "section", x, y, road, section, radiusMeters };
}

/** 原本的範圍已經跟門牌一樣小，門牌也在裡面：換過去不會更準，保留原位置就不用重算路線。 */
export function alreadyAsPrecise(found, location) {
  const radius = location.officialReference?.radiusMeters;
  if (location.method !== "nlsc-road-extent" || !(radius <= found.radiusMeters)) return false;
  const center = wgs84ToTwd97(location.latitude, location.longitude);
  return Math.hypot(found.x - center.x, found.y - center.y) <= radius;
}

/** 既有的道路概略範圍有沒有蓋住這條路的門牌；官方路口資料不完整時會把長路誤認成短路。 */
export function extentCoversHouses(index, towns, location) {
  // 只能拿同一條路或同一條巷子來比；門牌檔沒有這條巷子時無法核對，保留原位置。
  const used = parseDeclaredHouse(location.officialReference.road);
  if (!used) return true;
  const rows = rowsOnRoad(index, towns, used.road).filter((row) => row.lane === used.lane && (!used.alley || row.alley === used.alley));
  if (rows.length < 5) return true;
  const center = wgs84ToTwd97(location.latitude, location.longitude);
  const far = rows.map((row) => Math.hypot(row.x - center.x, row.y - center.y)).sort((a, b) => a - b);
  return far[Math.floor(far.length * 0.95)] <= location.officialReference.radiusMeters + 100;
}
