export function medianValue(values: number[]) {
  if (!values.length) return null;
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : Math.round((ordered[middle - 1] + ordered[middle]) * 5) / 10;
}
export type Geography = { city: string; district: string; region: string };
export function paginateProjects<T>(projects: T[], requestedPage: number, pageSize = 50) {
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new Error("無效的每頁筆數");
  const pageCount = Math.max(1, Math.ceil(projects.length / pageSize));
  const page = Math.min(pageCount, Math.max(1, Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1));
  return { page, pageCount, items: projects.slice((page - 1) * pageSize, page * pageSize) };
}
export function matchesGeography(project: Geography, filters: Geography) {
  return (filters.city === "全部" || project.city === filters.city) &&
    (filters.region === "全部" || project.region === filters.region) &&
    (filters.district === "全部" || project.district === filters.district);
}
/** Keep an active subregion when drilling into one of its city's districts. */
export function regionAfterMapNavigation(region: string, city: string, district: string, regions: ReadonlyArray<{ label: string; city: string }>) {
  return district !== "全部" && regions.some((item) => item.label === region && item.city === city) ? region : "全部";
}
/** 官方檔案遇到罕用字會缺字，建案名稱以「□」標示。 */
export const MISSING_CHARACTER = "□";
export function hasMissingCharacter(name: string) {
  return name.includes(MISSING_CHARACTER);
}
/**
 * 搜尋文字，不分大小寫。名稱有缺字時，□ 可以對上任何一個字，讓人用完整名稱也找得到；
 * 只對上部分名稱時至少要有兩個字真的相同，避免搜尋「新店」跑出「站前新□」。
 */
export function matchesSearch(name: string, otherFields: string[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle || [name, ...otherFields].join(" ").toLowerCase().includes(needle)) return true;
  if (!hasMissingCharacter(name)) return false;
  const letters = [...name.toLowerCase()];
  const wanted = [...needle];
  const required = wanted.length === letters.length ? 1 : 2;
  return letters.some((_, start) => start + wanted.length <= letters.length
    && wanted.every((letter, index) => letters[start + index] === letter || letters[start + index] === MISSING_CHARACTER)
    && wanted.filter((letter, index) => letters[start + index] === letter).length >= required);
}
export function toggleComparison(ids: string[], id: string, maximum = 3): string[] {
  if (ids.includes(id)) return ids.filter((current) => current !== id);
  return ids.length < maximum ? [...ids, id] : ids;
}
export function comparableProjects<T extends Geography & { price: { median: number } | null }>(projects: T[], project: Geography): T[] {
  return projects.filter((item) => item.city === project.city && item.district === project.district && item.region === project.region && item.price !== null);
}

/** 官方有成交，但只有店面、安置住宅或親友等特殊交易；不能說成「沒有成交」 */
export const onlySpecialSales = (project: { price?: unknown; priceEvidence?: { statusLabel: string } }) => !project.price && Boolean(project.priceEvidence?.statusLabel.startsWith("只有"));

export function priceSampleLabel(price: { count: number; earliestDate?: string | null; latestDate: string | null } | null) {
  if (!price) return "尚無可核對的成交樣本";
  const range = price.earliestDate && price.latestDate
    ? `${price.earliestDate} ～ ${price.latestDate}`
    : price.latestDate ? `最早日期待補；最新 ${price.latestDate}` : "交易期間待補";
  return `${price.count} 筆 · ${range}${price.count < 10 ? " · 少量樣本" : ""}`;
}

export const INDIVIDUAL_BUILDER = "個人起造";
/** 官方建商欄位常夾帶起造人、代理人或負責人姓名；只留公司或機關名稱，個人起造的案子不顯示姓名。 */
export function displayBuilder(builder: string) {
  const text = (builder || "").replace(/[（(][^（()）]*(?:董事長|負責|代表|代理|[:：])[^（()）]*[）)]/gu, "").trim();
  const company = text.match(/^.*公司/u)?.[0].trim();
  if (company) return /[（(][^）)]*$/u.test(company) ? `${company}）` : company;
  const name = text.split(/[:：]|\s+(?:起造人|代理人|負責)/u)[0].trim().replace(/(局|處|府|中心)(?:局長|處長|市長|主任|執行長).*$/u, "$1");
  if (!name || name === "未提供") return "未提供";
  return /公$|有限公|\(股\)|（股）|建設|開發|營造|建築|興業|實業|銀行|法人|基金會|中心|更新會|合作社|企業社|工程|政府|[局處會寺宮]$|中心等|大學/u.test(name) ? name : INDIVIDUAL_BUILDER;
}
/** 同一家建商的其他建案；「個人起造」與「未提供」不是同一個人，不可互相歸戶。 */
export function sameBuilder(first: string, second: string) {
  return first === second && first !== INDIVIDUAL_BUILDER && first !== "未提供";
}

export const MIN_LISTING_HOUSEHOLDS = 10;
/** 少於 10 戶、或用地號當名稱的備查資料，多半不是一般買方會找的社區，預設先收起。 */
export function isMinorListing(project: { name: string; households: number }) {
  return (project.households > 0 && project.households < MIN_LISTING_HOUSEHOLDS) || /地號/u.test(project.name);
}

/** 卡片上把缺的資料收成一行，不再每一格都寫「待補」。 */
export function missingDataLabels(project: { price: unknown; priceEvidence?: { statusLabel: string }; amenity: { score: number | null }; quality: { status: string } }) {
  const missing: string[] = [];
  if (!project.price) missing.push(onlySpecialSales(project) ? "市場行情" : "成交價");
  if (project.amenity.score === null) missing.push("生活機能");
  if (project.quality.status !== "reviewed") missing.push("品質查核");
  return missing;
}
