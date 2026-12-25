import { isMarketSale, isResettlementSale, isResidentialSale, latestTransactions, parkingAmounts, saleFacts, summarizeAmounts, MIN_PARKING_SAMPLES } from "./transaction-records.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { regions } from "./regions.mjs";
import { parseCsv, normalizeName, rocToIso, todayTaipei } from "./data-utils.mjs";
import { downloadOfficialSales, FIRST_SEASON, officialSaleRows } from "./official-sales.mjs";
import { saleRecords, saveSales } from "./sale-records.mjs";

// 用內政部「預售屋」季度檔（110S1 起）＋過去各期＋本期資料，替每個建案配對成交。
// 舊版只用本期快照（約 10 天），導致九成建案沒有價格。
const root = new URL("../", import.meta.url);
const output = new URL("data/processed/projects.json", root);
const dataset = JSON.parse(await readFile(output, "utf8"));
const snapshot = process.argv.includes("--snapshot");
const download = process.argv.includes("--download") || process.argv.includes("--download-history");
const officialBase = "https://plvr.land.moi.gov.tw";
const SOURCE_LABEL = "內政部預售屋實價登錄（歷史季度＋本期）";

const missing = download ? (await downloadOfficialSales()).missing : [];

const officialIdentities = new Map();
const sources = new Map();
const seasonsSeen = new Set();
const releasesSeen = new Set();
for (const region of regions) {
  if (sources.has(region.city)) continue;
  const buildDirectory = snapshot ? "data/source/lvr_buildcasecsv/" : "data/source/current-buildcases/";
  const builds = parseCsv(await readFile(new URL(buildDirectory + region.file, root), "utf8"));
  for (const row of builds) {
    const key = `${region.city}:${row.鄉鎮市區}:${normalizeName(row.建案名稱)}`;
    if (!officialIdentities.has(key)) officialIdentities.set(key, new Set());
    officialIdentities.get(key).add(row.編號 || row.建造執照 || row.坐落基地);
  }
  const letter = region.file[0];
  const { rows, files, seasons, releases } = await officialSaleRows(letter, { snapshot });
  if (!files) throw new Error(`${region.city} 沒有任何預售屋成交檔，請先用 --download 下載`);
  for (const season of seasons) seasonsSeen.add(season);
  for (const release of releases) releasesSeen.add(release);
  const byKey = new Map();
  const parkingByDistrict = new Map();
  const parkingInCity = [];
  const commercialKeys = new Set();
  const specialKeys = new Map();
  let excluded = 0;
  for (const row of latestTransactions(rows)) {
    const key = `${row.鄉鎮市區}|${normalizeName(row.建案名稱)}`;
    if (!isMarketSale(row)) { excluded += 1; specialKeys.set(key, specialKeys.get(key) || isResettlementSale(row)); continue; }
    if (!row.建案名稱) continue;
    if (!isResidentialSale(row)) { commercialKeys.add(key); continue; }
    for (const amount of parkingAmounts([row])) {
      parkingInCity.push(amount);
      if (!parkingByDistrict.has(row.鄉鎮市區)) parkingByDistrict.set(row.鄉鎮市區, []);
      parkingByDistrict.get(row.鄉鎮市區).push(amount);
    }
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  }
  const areaParking = { city: summarizeAmounts(parkingInCity), districts: new Map([...parkingByDistrict].map(([name, amounts]) => [name, summarizeAmounts(amounts)])) };
  sources.set(region.city, { byKey, areaParking, commercialKeys, specialKeys, files, excluded, url: `${officialBase}/DownloadOpenData` });
}

const seasonList = [...seasonsSeen].sort();
const releaseList = [...releasesSeen].sort();

const identityOf = (project) => `${project.city}|${project.district}|${normalizeName(project.name)}`;
const identityCounts = new Map();
for (const project of dataset.projects) identityCounts.set(identityOf(project), (identityCounts.get(identityOf(project)) || 0) + 1);

// 車位行情：本案至少 3 筆就用本案，否則用同行政區，再不夠才用全縣市；basis 會寫在畫面上，不混為一談。
const MIN_AREA_PARKING_SAMPLES = 30;
function projectParking(project) {
  const { byKey, areaParking } = sources.get(project.city);
  const unique = identityCounts.get(identityOf(project)) === 1;
  const own = unique ? summarizeAmounts(parkingAmounts(byKey.get(`${project.district}|${normalizeName(project.name)}`) || [])) : null;
  if (own?.count >= MIN_PARKING_SAMPLES) return { ...own, basis: "project" };
  const district = areaParking.districts.get(project.district);
  if (district?.count >= MIN_AREA_PARKING_SAMPLES) return { ...district, basis: "district" };
  return areaParking.city?.count >= MIN_AREA_PARKING_SAMPLES ? { ...areaParking.city, basis: "city" } : null;
}

const round = (value) => Math.round(value * 10) / 10;
let matched = 0;
const sales = new Map();
for (const project of dataset.projects) {
  project.parking = projectParking(project);
  // 林口與 A7 另外核對門牌，由 refresh-project-prices 處理
  if (["林口", "A7"].includes(project.region)) continue;
  const source = sources.get(project.city);
  const ambiguous = identityCounts.get(identityOf(project)) > 1 || (officialIdentities.get(`${project.city}:${project.district}:${normalizeName(project.name)}`)?.size || 0) > 1;
  const rows = ambiguous ? [] : source.byKey.get(`${project.district}|${normalizeName(project.name)}`) || [];
  const key = `${project.district}|${normalizeName(project.name)}`;
  // 有成交但都不是一般住宅的市場價時要講清楚，不能寫成「沒有成交」
  const noMarketLabel = source.commercialKeys.has(key) ? "只有店面或辦公室成交" : source.specialKeys.get(key) ? "只有政府安置住宅成交" : source.specialKeys.has(key) ? "只有親友或地主等特殊成交" : "官方尚無可配對成交";
  Object.assign(project, saleFacts(rows));
  sales.set(project.id, saleRecords(rows));
  const prices = rows.map((row) => Number(row.單價元平方公尺) * 3.305785 / 10000).sort((a, b) => a - b);
  const dates = rows.map((row) => rocToIso(row.交易年月日)).filter(Boolean).sort();
  project.price = prices.length ? {
    median: round((prices[Math.floor((prices.length - 1) / 2)] + prices[Math.floor(prices.length / 2)]) / 2), low: round(prices[0]), high: round(prices.at(-1)), count: prices.length,
    earliestDate: dates[0] || null, latestDate: dates.at(-1) || null, source: SOURCE_LABEL,
  } : null;
  if (prices.length) matched += 1;
  project.priceEvidence = {
    status: prices.length ? "matched" : ambiguous ? "source-no-match" : "official-no-match",
    statusLabel: prices.length ? "官方成交已配對" : ambiguous ? "同名建案待人工歸戶" : noMarketLabel,
    matchMethod: `同縣市＋行政區＋正規化建案名稱唯一配對；${seasonList[0] || FIRST_SEASON} 起歷史季度＋過去各期＋本期，只計住宅，排除官方已標示解約、親友員工、安置住宅與地主等特殊交易`,
    addressCorroborated: null, addressTokens: [], lastCheckedAt: todayTaipei(), sourceUrl: source.url,
  };
}
dataset.priceCoverage.totalProjects = dataset.projects.length;
dataset.priceCoverage.pricedProjects = dataset.projects.filter((project) => project.price).length;
dataset.priceCoverage.historyFrom = seasonList[0] || FIRST_SEASON;
dataset.priceCoverage.historyTo = seasonList.at(-1) || null;
dataset.priceCoverage.releases = releaseList;
dataset.priceCoverage.checkedAt = todayTaipei();
if (download) dataset.priceCoverage.unavailableSeasonFiles = missing;
await writeFile(output, `${JSON.stringify(dataset, null, 2)}\n`);
await saveSales(new URL("data/processed/sales.json", root), sales, dataset.projects);
console.log(`分區價格完成：本次配對 ${matched} 案；全部 ${dataset.priceCoverage.pricedProjects}/${dataset.projects.length} 案有成交樣本（${seasonList[0]}–${seasonList.at(-1)}，過去各期 ${releaseList.length}）`);
for (const [city, source] of sources) console.log(`  ${city}：讀取 ${source.files} 個檔，排除特殊交易 ${source.excluded} 筆`);
