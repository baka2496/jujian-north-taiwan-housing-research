import { normalizeName } from "./data-utils.mjs";

// 備查和實價登錄是分開申報的，同一個建案常寫成兩個名字（逸偉Ａ＋／逸偉A+、宜雄耀綻／耀綻、□左岸／宜誠□左岸）。
// 只用名稱完全相同來配對，2027-01 發現約 30 個最近還有人簽約的建案因此看起來沒有成交。
// 這裡只處理「完全相同」配不到的名字，而且只有一個建案說得通時才採用。
const MISSING = "□";
/** 比 normalizeName 寬：全形半形、羅馬數字、其餘標點都不計較。只用來比對，不能拿來當識別碼 */
export const looseName = (value = "") => normalizeName(value.normalize("NFKC")).replace(/N0(?=\d)/gu, "NO").replace(/[^\p{L}\p{N}+□]/gu, "");

const roadPattern = /[\p{Script=Han}]{2,}?(?:大道|路|街)/gu;
const sectionPattern = /[\p{Script=Han}]{2,}?段(?:[一二三四五六七八九十\d]+小段)?(?=[\d、\s-]*\d)/gu;
/** 地址裡的路名與地段；幾段、幾巷、幾號不算，兩邊常寫得不一樣詳細 */
export function placeTokens(text = "", city = "", district = "") {
  const clean = text.normalize("NFKC").replaceAll(city || "\0", "").replaceAll(district || "\0", "").replace(/^[\p{Script=Han}]{2}里/u, "");
  const parts = clean.split(/[、,;及與和\s]+/u);
  return new Set(parts.flatMap((part) => [...(part.match(roadPattern) ?? []), ...(part.match(sectionPattern) ?? []).filter((name) => !/路|街|大道/u.test(name))]));
}

const wildcardEqual = (first, second) => {
  const a = [...first], b = [...second];
  if (a.length !== b.length || !(first + second).includes(MISSING)) return false;
  return a.every((letter, index) => letter === b[index] || letter === MISSING || b[index] === MISSING) && a.filter((letter, index) => letter === b[index] && letter !== MISSING).length >= 2;
};
/** 多出來的字是期別、棟別或區別時，是同系列的另一案，不是同一案 */
const phaseOnly = (rest) => /^[A-Z\d一二三四五六七八九十甲乙丙丁東西南北]*[區棟期館]?$/u.test(rest);
const containedIn = (long, short) => {
  const letters = [...short].filter((letter) => letter !== MISSING);
  if (letters.length < 2 || long.length <= short.length) return false;
  const start = long.indexOf(short);
  return start >= 0 && !phaseOnly(long.slice(0, start) + long.slice(start + short.length));
};

/** 備查名稱會附註「原名稱：…」，成交可能用新名或舊名 */
export const projectNames = (project) => [...new Set([project.name, ...(project.formerNames ?? [])])];

/** 這個建案的全部成交列：自己的名字、舊名字，加上 matchSaleNames 找到的寫法 */
export const rowsOf = (project, sales, matches) => [...new Set([...projectNames(project).map(normalizeName), ...(matches.get(project.id) ?? [])])].flatMap((name) => sales.get(name) ?? []);

/**
 * 替配不到的成交名稱找建案。sales 是同一行政區「正規化名稱 → 成交列」；回傳「建案 id → 另外採用的名稱」。
 */
export function matchSaleNames(projects, sales) {
  const claimed = new Set(projects.flatMap((project) => projectNames(project).map(normalizeName)));
  const known = projects.map((project) => ({ id: project.id, households: project.households, names: projectNames(project).map(looseName), places: placeTokens(`${project.address ?? ""}、${project.buildingLand ?? ""}`, project.city, project.district) }));
  const matches = new Map(), taken = new Map();
  for (const [name, rows] of sales) {
    if (!name || claimed.has(name)) continue;
    const loose = looseName(name);
    if (!loose) continue;
    const same = known.filter((project) => project.names.includes(loose));
    let found = same;
    if (!same.length) {
      const places = new Set(rows.flatMap((row) => [...placeTokens(row.土地位置建物門牌, row.縣市, row.鄉鎮市區)]));
      const near = known.filter((project) => [...project.places].some((place) => places.has(place)));
      found = near.filter((project) => project.names.some((other) => wildcardEqual(other, loose)));
      if (!found.length) found = near.filter((project) => project.names.some((other) => containedIn(other, loose) || containedIn(loose, other)));
    }
    if (found.length !== 1) continue;
    const [{ id, households }] = found;
    // 合起來比總戶數還多，就是把別期的成交算進來了
    const before = taken.get(id) ?? projectNames(projects.find((project) => project.id === id)).reduce((sum, other) => sum + (sales.get(normalizeName(other))?.length ?? 0), 0);
    if (!same.length && households > 0 && before + rows.length > households * 1.05) continue;
    taken.set(id, before + rows.length);
    matches.set(id, [...(matches.get(id) ?? []), name]);
  }
  return matches;
}
