import { SALE_SCOPE, isMarketSale, isResidentialSale, specialSaleLabel, latestTransactions, parkingAmounts, saleFacts, summarizeAmounts, MIN_PARKING_SAMPLES } from "./transaction-records.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { regions } from "./regions.mjs";
import { parseCsv, normalizeName, rocToIso, todayTaipei } from "./data-utils.mjs";
import { downloadOfficialSales, FIRST_SEASON, officialSaleRows } from "./official-sales.mjs";
import { matchSaleNames, projectNames, rowsOf } from "./sale-names.mjs";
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
  const excludedByKey = new Map();
  const exclude = (key, row) => excludedByKey.set(key, [...(excludedByKey.get(key) ?? []), row]);
  let excluded = 0;
  for (const row of latestTransactions(rows)) {
    const key = `${row.鄉鎮市區}|${normalizeName(row.建案名稱)}`;
    if (!isMarketSale(row)) { excluded += 1; exclude(key, row); continue; }
    if (!row.建案名稱) continue;
    if (!isResidentialSale(row)) { exclude(key, row); continue; }
    for (const amount of parkingAmounts([row])) {
      parkingInCity.push(amount);
      if (!parkingByDistrict.has(row.鄉鎮市區)) parkingByDistrict.set(row.鄉鎮市區, []);
      parkingByDistrict.get(row.鄉鎮市區).push(amount);
    }
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  }
  const areaParking = { city: summarizeAmounts(parkingInCity), districts: new Map([...parkingByDistrict].map(([name, amounts]) => [name, summarizeAmounts(amounts)])) };
  sources.set(region.city, { byKey, areaParking, excludedByKey, files, excluded, url: `${officialBase}/DownloadOpenData` });
}

// 名稱寫法不同的成交：一個行政區一次，全部建案一起看，才知道是不是只有一案說得通
const aliases = new Map();
for (const [city, { byKey, excludedByKey }] of sources) {
  const byDistrict = Map.groupBy([...new Set([...byKey.keys(), ...excludedByKey.keys()])], (key) => key.split("|")[0]);
  for (const [district, keys] of byDistrict) {
    const names = new Map(keys.map((key) => [key.split("|")[1], [...(byKey.get(key) ?? []), ...(excludedByKey.get(key) ?? [])].map((row) => ({ ...row, 縣市: city }))]));
    for (const [id, found] of matchSaleNames(dataset.projects.filter((project) => project.city === city && project.district === district), names)) aliases.set(id, found);
  }
}
/** rowsOf 用行政區內的名稱查；這裡的索引多了行政區 */
const within = (index, district) => ({ get: (name) => index.get(`${district}|${name}`) });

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
  const own = unique ? summarizeAmounts(parkingAmounts(rowsOf(project, within(byKey, project.district), aliases))) : null;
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
  const ambiguous = identityCounts.get(identityOf(project)) > 1 || projectNames(project).some((name) => (officialIdentities.get(`${project.city}:${project.district}:${normalizeName(name)}`)?.size || 0) > 1);
  const rows = ambiguous ? [] : rowsOf(project, within(source.byKey, project.district), aliases);
  const noMarketLabel = specialSaleLabel(rowsOf(project, within(source.excludedByKey, project.district), aliases)) ?? "官方尚無可配對成交";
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
    matchMethod: `同縣市＋行政區＋建案名稱唯一配對，寫法不同時另外核對路名；${seasonList[0] || FIRST_SEASON} 起歷史季度＋過去各期＋本期，${SALE_SCOPE}`,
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
